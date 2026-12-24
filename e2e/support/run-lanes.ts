import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import { parseArgs } from "node:util";
import { FIXTURES_OF_RECORD, RECORD_DIRECTORY_VARIABLE } from "./file-record";

const LANES = 3;
const MOCHA_ARGS = [
  "--no-config",
  "--no-package",
  "--node-option",
  "import=tsx",
  "--timeout",
  "90000",
  "--exit",
  "--forbid-only",
  "--forbid-pending",
  "--fail-zero",
  "--file",
  "e2e/support/root-hooks.ts",
];
const FILE_NAMESPACES = [
  "--user",
  "--map-root-user",
  "--net",
  "--pid",
  "--fork",
  "--kill-child",
  "--mount-proc",
];
const FILE_INIT = [
  "ip link set lo up",
  '&& unshare --map-user="$0" --map-group="$1" -- "${@:2}"',
  "; exit $?",
].join(" ");
const ENDS_WITH_RUNNER = ["--pdeathsig", "KILL"];
interface FileResult {
  file: string;
  lane: number;
  seconds: number;
  outcome: string;
  failed: boolean;
}
async function readyLine(server: ChildProcess, name: string): Promise<string> {
  let errors = "";
  server.stderr?.on("data", (chunk: Buffer) => {
    errors += chunk.toString();
  });
  const lines = server.stdio[3] as Readable;
  let written = "";
  return await new Promise<string>((resolve, reject) => {
    lines.on("data", (chunk: Buffer) => {
      written += chunk.toString();
      if (written.includes("\n")) {
        resolve(written.trim());
      }
    });
    server.once("error", reject);
    server.once("exit", (code, signal) => {
      const ended = signal === null ? `exit ${code}` : signal;
      reject(new Error(`${name} ended before it accepted connections (${ended}): ${errors}`));
    });
  });
}
async function stopServer(server: ChildProcess): Promise<void> {
  if (server.exitCode !== null || server.signalCode !== null) {
    return;
  }
  const exited = once(server, "exit");
  server.kill("SIGTERM");
  await exited;
}
interface Display {
  name: string;
  server: ChildProcess;
}
async function startDisplay(): Promise<Display> {
  const server = spawn(
    "setpriv",
    [
      ...ENDS_WITH_RUNNER,
      "Xvfb",
      "-displayfd",
      "3",
      "-screen",
      "0",
      "1920x1080x24",
      "-nolisten",
      "tcp",
    ],
    { stdio: ["ignore", "ignore", "pipe", "pipe"] },
  );
  return { name: `:${await readyLine(server, "Xvfb")}`, server };
}
interface SessionBus {
  address: string;
  server: ChildProcess;
}
async function startSessionBus(): Promise<SessionBus> {
  const server = spawn(
    "setpriv",
    [
      ...ENDS_WITH_RUNNER,
      "dbus-daemon",
      `--config-file=${path.join(process.cwd(), "scripts", "e2e-session-bus.conf")}`,
      "--nofork",
      "--print-address=3",
    ],
    { stdio: ["ignore", "ignore", "pipe", "pipe"] },
  );
  return { address: await readyLine(server, "dbus-daemon"), server };
}
const running = new Set<ChildProcess>();
const sourceFingerprint = execFileSync(
  path.join(process.cwd(), "scripts", "desktop", "zettlr-pandoc-source-fingerprint"),
  [process.cwd()],
  { encoding: "utf8" },
).trim();
async function runFile(
  file: string,
  lane: number,
  display: Display,
  bus: SessionBus,
  fileLimitSeconds: number,
  logDirectory: string,
  testName: string | undefined,
): Promise<FileResult> {
  const mocha = path.join(process.cwd(), "node_modules", ".bin", "mocha");
  const startedAt = Date.now();
  const { uid, gid } = userInfo();
  const init = ["bash", "-c", FILE_INIT, String(uid), String(gid)];
  const selection =
    testName === undefined
      ? []
      : ["--grep", `^${testName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`];
  const unshare = [
    "unshare",
    ...FILE_NAMESPACES,
    "--",
    ...init,
    mocha,
    ...MOCHA_ARGS,
    ...selection,
    file,
  ];
  const log = path.join(mkdtempSync(path.join(logDirectory, "file-")), "output.log");
  writeFileSync(
    log,
    `File: ${file}\nCase: ${testName === undefined ? "<file>" : testName}\nSource: ${sourceFingerprint}\nProcess bound: ${fileLimitSeconds}s\n\n`,
  );
  console.log(`Full log: ${log}`);
  const child = spawn("setpriv", [...ENDS_WITH_RUNNER, ...unshare], {
    env: {
      ...process.env,
      DISPLAY: display.name,
      DBUS_SESSION_BUS_ADDRESS: bus.address,
      E2E_LANE: String(lane),
      E2E_SOURCE_FINGERPRINT: sourceFingerprint,
      [RECORD_DIRECTORY_VARIABLE]: path.dirname(log),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  running.add(child);
  let passedLimit = false;
  const limit = setTimeout(() => {
    passedLimit = true;
    child.kill("SIGKILL");
  }, fileLimitSeconds * 1000);
  child.stdout?.on("data", (chunk: Buffer) => appendFileSync(log, chunk));
  child.stderr?.on("data", (chunk: Buffer) => appendFileSync(log, chunk));
  const [code, signal] = (await once(child, "close")) as [number | null, NodeJS.Signals | null];
  clearTimeout(limit);
  running.delete(child);
  const seconds = (Date.now() - startedAt) / 1000;
  const ended = signal === null ? `exit ${code}` : signal;
  const outcome = passedLimit ? `no end in ${fileLimitSeconds} s` : ended;
  appendFileSync(log, `\nElapsed seconds: ${seconds.toFixed(2)}\nResult: ${outcome}\n`);
  if (passedLimit) {
    appendFileSync(log, keepFixturesOfEndedFile(path.dirname(log)));
  }
  if (code !== 0) {
    appendFileSync(log, `Record of the failed file: ${keepRecordOfFailedFile(file, log)}\n`);
  }
  process.stdout.write(
    `\n== ${file} (lane ${lane}, ${seconds.toFixed(1)} s, ${outcome})\n${readFileSync(log, "utf8")}`,
  );
  return { file, lane, seconds, outcome, failed: code !== 0 };
}

/**
 * Keeps the fixtures of a file that the runner ended at its time limit, in
 * the record of the file, and gives the lines for its log. The hooks of
 * such a file do not run, so no hook kept the fixture and no hook took a
 * screenshot; the fixture has the document, the workspace, the
 * configuration and the log files of the app.
 */
function keepFixturesOfEndedFile(record: string): string {
  const named = path.join(record, FIXTURES_OF_RECORD);
  const fixtures = existsSync(named)
    ? readFileSync(named, "utf8")
        .split("\n")
        .filter((line) => line !== "" && existsSync(line))
    : [];
  const lines = ["No screenshot: the runner ended the file before a hook of it could take one."];
  if (fixtures.length === 0) {
    lines.push("No fixture: the file had none when the runner ended it.");
  }
  fixtures.forEach((fixture, index) => {
    const kept = `fixture-${index + 1}`;
    cpSync(fixture, path.join(record, kept), { recursive: true, verbatimSymlinks: true });
    rmSync(fixture, { recursive: true, force: true });
    lines.push(`Fixture kept: ${kept} (was ${fixture})`);
  });
  return `${lines.join("\n")}\n`;
}

/**
 * Copies the record of a failed file to the place of the artifacts of a
 * run, `zettlr-<name>-runner-e2e-latest` in the directory for temporary
 * files: the hosted workflow uploads the directories of that form
 * (`check.yml`). Gives the directory.
 */
function keepRecordOfFailedFile(file: string, log: string): string {
  const name = path.basename(file).replace(/\.spec\.[cm]?[jt]s$/, "");
  const kept = path.join(tmpdir(), `zettlr-${name}-runner-e2e-latest`);
  rmSync(kept, { recursive: true, force: true });
  cpSync(path.dirname(log), kept, { recursive: true, verbatimSymlinks: true });
  return kept;
}
async function runLane(
  lane: number,
  results: FileResult[],
  bus: SessionBus,
  fileLimitSeconds: number,
  logDirectory: string,
  testName: string | undefined,
): Promise<void> {
  const display = await startDisplay();
  try {
    for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
      results.push(
        await runFile(file, lane, display, bus, fileLimitSeconds, logDirectory, testName),
      );
    }
  } finally {
    await stopServer(display.server);
  }
}
function printTable(results: FileResult[], wallSeconds: number): void {
  const rows = [...results].sort((a, b) => b.seconds - a.seconds);
  const width = Math.max(4, ...rows.map((row) => row.file.length));
  console.log(`\n  ${"File".padEnd(width)}  Seconds  Result`);
  for (const row of rows) {
    console.log(
      `  ${row.file.padEnd(width)}  ${row.seconds.toFixed(1).padStart(7)}  ${row.outcome}`,
    );
  }
  const failed = rows.filter((row) => row.failed);
  console.log(
    `\n  ${rows.length} files in ${Math.min(LANES, rows.length)} lanes, ${wallSeconds.toFixed(1)} s; ${failed.length} failed`,
  );
  for (const row of failed) {
    console.log(`  failed: ${row.file} (${row.outcome})`);
  }
}
function filesOfShard(files: string[], shard: string): string[] {
  const parts = /^(\d+)\/(\d+)$/.exec(shard);
  if (parts === null) {
    throw new Error(`run-lanes: give the shard as <index>/<count>, not ${shard}`);
  }
  const index = Number(parts[1]);
  const count = Number(parts[2]);
  if (count < 1 || index < 1 || index > count) {
    throw new Error(`run-lanes: the shard ${shard} is not one of 1/${count} to ${count}/${count}`);
  }
  return [...files].sort().filter((_, position) => position % count === index - 1);
}
const queue: string[] = [];
let stoppedBy: NodeJS.Signals | undefined;
async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    options: {
      "file-limit-seconds": { type: "string" },
      shard: { type: "string" },
      case: { type: "string" },
      focused: { type: "boolean" },
    },
    allowPositionals: true,
  });
  const fileLimitSeconds = Number(values["file-limit-seconds"]);
  if (!(fileLimitSeconds > 0)) {
    throw new Error("run-lanes: give the time limit of a file (--file-limit-seconds <seconds>)");
  }
  if (positionals.length === 0) {
    throw new Error("run-lanes: name at least one spec file");
  }
  if (values.focused || values.case !== undefined) {
    if (positionals.length !== 1 || values.shard !== undefined || values.case === "") {
      throw new Error(
        "run-lanes: focused execution requires one literal file and at most one nonempty exact case",
      );
    }
    if (!statSync(positionals[0]).isFile()) {
      throw new Error("run-lanes: focused execution requires a literal test file");
    }
  }
  const files = values.shard === undefined ? positionals : filesOfShard(positionals, values.shard);
  const logs = path.resolve(
    execFileSync("git", ["rev-parse", "--git-path", "ai-review-ci/e2e"], {
      encoding: "utf8",
    }).trim(),
  );
  mkdirSync(logs, { recursive: true });
  const logDirectory = mkdtempSync(path.join(logs, "run-"));
  queue.push(...files);
  const results: FileResult[] = [];
  const startedAt = Date.now();
  const lanes = Math.min(LANES, files.length);
  const bus = await startSessionBus();
  try {
    await Promise.all(
      Array.from({ length: lanes }, (_, index) =>
        runLane(index + 1, results, bus, fileLimitSeconds, logDirectory, values.case),
      ),
    );
  } finally {
    await stopServer(bus.server);
  }
  printTable(results, (Date.now() - startedAt) / 1000);
  if (stoppedBy !== undefined) {
    return 128 + (stoppedBy === "SIGINT" ? 2 : 15);
  }
  return results.some((result) => result.failed) ? 1 : 0;
}
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    stoppedBy = signal;
    queue.length = 0;
    for (const child of running) {
      child.kill("SIGKILL");
    }
  });
}
void main().then((code) => {
  process.exitCode = code;
});
