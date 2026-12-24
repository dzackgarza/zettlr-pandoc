import { strict as assert } from "node:assert";
import { type SpawnSyncReturns, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createFixture } from "../e2e/support/electron-app";
import { filesOfShard } from "../e2e/support/shard";

const REPOSITORY = path.resolve(__dirname, "..");
const RUNNER = path.join(REPOSITORY, "e2e", "support", "run-lanes.ts");
const PORT_SPEC_SOURCE = `
const assert = require("node:assert").strict;
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const directory = process.env.RUN_LANES_PROOF_DIRECTORY;
const answers = () => fs.readdirSync(directory).filter((name) => /\\.(bound|refused)$/.test(name));

it("binds 127.0.0.1:27412 while the file of another lane holds it", async function () {
  const server = net.createServer();
  const lane = process.env.E2E_LANE;
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(27412, "127.0.0.1", resolve);
    });
  } catch (error) {
    fs.writeFileSync(path.join(directory, lane + ".refused"), "");
    throw error;
  }
  fs.writeFileSync(path.join(directory, lane + ".bound"), "");
  const deadline = Date.now() + 20000;
  while (answers().length < 2 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await new Promise((resolve) => server.close(resolve));
  assert.deepEqual(answers().sort(), ["1.bound", "2.bound"]);
});
`;
const LEFT_PROCESS_SOURCE = [
  'const net = require("node:net");',
  "const server = net.createServer();",
  'server.listen(process.argv.at(-1), () => console.log("listening"));',
  "setTimeout(() => process.exit(0), 40000);",
].join("\n");
const LEFT_PROCESS_SPEC_SOURCE = `
const { spawn } = require("node:child_process");
const path = require("node:path");

it("starts a process and does not stop it", function (done) {
  const socketPath = path.join(process.env.RUN_LANES_PROOF_DIRECTORY, "left.sock");
  const left = spawn(process.execPath, ["-e", ${JSON.stringify(LEFT_PROCESS_SOURCE)}, socketPath], {
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  left.stdout.once("data", () => done());
});
`;
const ENDLESS_LISTENING_SPEC_SOURCE = `
const net = require("node:net");
const path = require("node:path");

it("accepts connections and does not end", function (done) {
  this.timeout(0);
  net.createServer().listen(path.join(process.env.RUN_LANES_PROOF_DIRECTORY, "file.sock"));
});
`;
const SESSION_BUS_SPEC_SOURCE = `
const assert = require("node:assert").strict;
const { execFileSync } = require("node:child_process");

it("has a session bus of the run, and the bus starts no service", function () {
  assert.notEqual(
    process.env.DBUS_SESSION_BUS_ADDRESS,
    process.env.RUN_LANES_PROOF_OUTER_BUS,
    "the bus of the file is not the bus of the environment of the run",
  );
  const reply = execFileSync(
    "dbus-send",
    [
      "--session",
      "--print-reply",
      "--dest=org.freedesktop.DBus",
      "/org/freedesktop/DBus",
      "org.freedesktop.DBus.ListActivatableNames",
    ],
    { encoding: "utf8" },
  );
  const names = [...reply.matchAll(/string "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(names, ["org.freedesktop.DBus"], "the bus starts no service but itself");
});
`;
const ENDED_FILE_DOCUMENT = "The text of the file that did not end.\n";
const ENDLESS_WITH_FIXTURE_SPEC_SOURCE = `
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "zettlr-does-not-end-e2e-"));
fs.writeFileSync(path.join(fixture, "document.md"), ${JSON.stringify(ENDED_FILE_DOCUMENT)});
fs.appendFileSync(path.join(process.env.E2E_RECORD_DIRECTORY, "fixtures.txt"), fixture + "\\n");

it("does not end", function (done) {
  this.timeout(0);
  setInterval(() => {}, 1000);
});
`;
const FAILED_HOOK_SCREENSHOT = "the screenshot of the window of the probe";
const FAILED_HOOK_SPEC_SOURCE = `
const path = require("node:path");
const { shutdown, watchRendererEvents } = require(
  path.join(process.cwd(), "e2e", "support", "electron-app.ts"),
);

// A window that stands for one of an app: the hook has no app to start.
const window = {
  url: () => "probe://the-window-of-the-failed-hook",
  screenshot: async () => Buffer.from(${JSON.stringify(FAILED_HOOK_SCREENSHOT)}),
};
watchRendererEvents([], () => [window]);

describe("a file whose hook fails", function () {
  before(function () {
    throw new Error("the hook failed");
  });
  after(async function () {
    await shutdown(undefined, undefined);
  });
  it("does not run", function () {});
});
`;
const PASSING_SPEC_SOURCE = `
it("passes", function () {});
`;
const WINDOW_ERROR = "pageerror: Error: An object could not be cloned.";
const WINDOW_ERROR_SPEC_SOURCE = `
const path = require("node:path");
const { watchRendererEvents } = require(path.join(process.cwd(), "e2e", "support", "electron-app.ts"));

const events = [];
watchRendererEvents(events, () => []);

it("passes while a window reports an error", function () {
  events.push(${JSON.stringify(WINDOW_ERROR)});
});
`;
const PROVOKED_WINDOW_ERROR_SPEC_SOURCE = `
const path = require("node:path");
const { provokesRendererEvents, watchRendererEvents } = require(
  path.join(process.cwd(), "e2e", "support", "electron-app.ts"),
);

const events = [];
watchRendererEvents(events, () => []);
provokesRendererEvents(/An object could not be cloned/);

it("passes while a window reports the error that the test provokes", function () {
  events.push(${JSON.stringify(WINDOW_ERROR)});
});
`;
const SKIPPED_SPEC_SOURCE = `
it("passes", function () {});
it.skip("is skipped", function () {});
`;
const FAILED_SPEC_SOURCE = `
const path = require("node:path");
const { watchRendererEvents } = require(path.join(process.cwd(), "e2e", "support", "electron-app.ts"));

watchRendererEvents([], () => []);

it("fails without artifacts of its own", function () {
  throw new Error("the test failed");
});
`;
const EXCLUSIVE_SPEC_SOURCE = `
it.only("passes", function () {});
it("fails, and does not run beside an exclusive test", function () {
  throw new Error("this test ran");
});
`;
const BOX_TITLE = "Box of the runner proof";
// A plain Electron process that shows a native message box: the box is an
// X window of type dialog, as each box of the main process of the app is.
const BOX_MAIN_SOURCE = `
const { app, dialog } = require("electron");
app.whenReady().then(() =>
  dialog.showMessageBox({ type: "info", title: ${JSON.stringify(BOX_TITLE)}, message: "No test answers this box." }),
);
`;
function boxSpecSource(mainFile: string, declaration: string): string {
  return `
const { spawn } = require("node:child_process");
const path = require("node:path");
const electron = require(path.join(process.cwd(), "node_modules", "electron"));
const { leavesNativeDialogs, nativeDialog } = require(
  path.join(process.cwd(), "e2e", "support", "native-dialog.ts"),
);
${declaration}
let app;
after(function () {
  app.kill("SIGKILL");
});
it("passes while a native dialog is on the screen", async function () {
  app = spawn(
    electron,
    [
      "--ozone-platform=x11",
      "--disable-hardware-acceleration",
      "--user-data-dir=" + path.join(path.dirname(${JSON.stringify(mainFile)}), "profile"),
      ${JSON.stringify(mainFile)},
    ],
    { stdio: "ignore" },
  );
  await nativeDialog(${JSON.stringify(BOX_TITLE)}, 30000);
});
`;
}
// A window that stands for the main window of an app: one pane whose tab
// names the file and whose visible editor has the text of the given length.
function paneEditorSpecSource(file: string, length: number): string {
  return `
const path = require("node:path");
const { watchRendererEvents } = require(path.join(process.cwd(), "e2e", "support", "electron-app.ts"));

const window = {
  isClosed: () => false,
  url: () => "probe://the-main-window",
  evaluate: async () => [{ path: ${JSON.stringify(file)}, length: ${length} }],
};
watchRendererEvents([], () => [window]);

it("passes", function () {});
`;
}
async function connectOutcome(socketPath: string): Promise<string> {
  const client = connect(socketPath);
  const outcome = await new Promise<string>((resolve) => {
    client.once("connect", () => resolve("accepted"));
    client.once("error", (error: NodeJS.ErrnoException) => resolve(String(error.code)));
  });
  client.destroy();
  return outcome;
}
async function processArguments(): Promise<Map<number, string[]>> {
  const found = new Map<number, string[]>();
  for (const name of await readdir("/proc")) {
    if (!/^\d+$/.test(name)) {
      continue;
    }
    const commandLine = await readFile(`/proc/${name}/cmdline`, "utf8").catch(() => "");
    found.set(Number(name), commandLine.split("\0"));
  }
  return found;
}
async function processParents(): Promise<Map<number, number>> {
  const parents = new Map<number, number>();
  for (const pid of (await processArguments()).keys()) {
    const stat = await readFile(`/proc/${pid}/stat`, "utf8").catch(() => "");
    const afterName = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    parents.set(pid, Number(afterName[1]));
  }
  return parents;
}
async function childrenOf(parent: number): Promise<number[]> {
  return [...(await processParents())].filter(([, owner]) => owner === parent).map(([pid]) => pid);
}
async function descendantsOf(ancestor: number): Promise<number[]> {
  const parents = await processParents();
  const descendants: number[] = [];
  for (let found = [ancestor]; found.length > 0; ) {
    const from = new Set(found);
    found = [...parents].filter(([, owner]) => from.has(owner)).map(([pid]) => pid);
    descendants.push(...found);
  }
  return descendants;
}
async function programsStillRunning(pids: number[], limitMs: number): Promise<string[]> {
  const deadline = Date.now() + limitMs;
  for (;;) {
    const all = await processArguments();
    const running = pids.flatMap((pid) => {
      const argv = all.get(pid);
      return argv === undefined ? [] : [argv[0]];
    });
    if (running.length === 0 || Date.now() >= deadline) {
      return running;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
async function untilConnectOutcome(
  socketPath: string,
  outcome: string,
  limitMs: number,
): Promise<string> {
  const deadline = Date.now() + limitMs;
  let last = await connectOutcome(socketPath);
  while (last !== outcome && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    last = await connectOutcome(socketPath);
  }
  return last;
}
describe("The files of a shard", function () {
  it("have each file of the run in one shard, in any order of the files", function () {
    const files = ["a.cjs", "b.cjs", "c.cjs", "d.cjs", "e.cjs"];
    for (const given of [files, [...files].reverse()]) {
      assert.deepEqual(filesOfShard(given, "1/2"), ["a.cjs", "c.cjs", "e.cjs"]);
      assert.deepEqual(filesOfShard(given, "2/2"), ["b.cjs", "d.cjs"]);
    }
  });
});

/**
 * One run over files that each end in their own way. The start of the runner,
 * of its displays and of Mocha is most of the time of a run, so the files
 * share one run, and each test reads the part of the output that the runner
 * writes for its file.
 */
describe("E2E lanes runner, over files that end in different ways", function () {
  this.timeout(120000);
  const names = {
    absent: "no-such-file.cjs",
    empty: "has-no-test.cjs",
    skipped: "has-a-skipped-test.cjs",
    exclusive: "has-an-exclusive-test.cjs",
    windowError: "window-reports-an-error.cjs",
    provokedError: "window-reports-a-provoked-error.cjs",
    failedTest: "has-a-failed-test.cjs",
    failedHook: "has-a-failed-hook.cjs",
    sessionBus: "asks-the-session-bus.cjs",
    leftProcess: "leaves-a-process.cjs",
  };
  const sources: Array<[string, string]> = [
    [names.empty, "// A spec file without a test.\n"],
    [names.skipped, SKIPPED_SPEC_SOURCE],
    [names.exclusive, EXCLUSIVE_SPEC_SOURCE],
    [names.windowError, WINDOW_ERROR_SPEC_SOURCE],
    [names.provokedError, PROVOKED_WINDOW_ERROR_SPEC_SOURCE],
    [names.failedTest, FAILED_SPEC_SOURCE],
    [names.failedHook, FAILED_HOOK_SPEC_SOURCE],
    [names.sessionBus, SESSION_BUS_SPEC_SOURCE],
    [names.leftProcess, LEFT_PROCESS_SPEC_SOURCE],
  ];
  /** The limit is shorter than the 40 s that the left process runs. */
  const FILE_LIMIT_SECONDS = 30;
  let directory = "";
  let run: SpawnSyncReturns<string>;

  /** The directory for the artifacts of a file that keeps none itself. */
  const artifactsOf = (name: string): string =>
    path.join(tmpdir(), `zettlr-${name}-failures-e2e-latest`);

  /** What the runner writes for a file: its outcome, then its output. */
  function resultOf(name: string): { outcome: string; output: string } {
    const file = path.join(directory, name);
    const part = run.stdout.split(/^== /m).find((text) => text.startsWith(`${file} (`));
    assert.ok(part !== undefined, `the run reports ${name}: ${run.stdout}${run.stderr}`);
    const outcome = /^\S+ \(lane \d, [\d.]+ s, (.+)\)$/m.exec(part)?.[1];
    assert.ok(outcome !== undefined, `the report of ${name} has its outcome: ${part}`);
    return { outcome, output: part };
  }

  before(async function () {
    directory = await mkdtemp(path.join(tmpdir(), "zettlr-run-lanes-"));
    for (const [name, source] of sources) {
      await writeFile(path.join(directory, name), source, "utf8");
    }
    for (const name of [names.failedTest, names.failedHook]) {
      await rm(artifactsOf(name), { recursive: true, force: true });
    }
    const outerBus = `unix:path=${path.join(directory, "bus-of-the-environment")}`;
    const runner = [process.execPath, "--import", "tsx", RUNNER];
    const limit = ["--file-limit-seconds", String(FILE_LIMIT_SECONDS)];
    const files = Object.values(names).map((name) => path.join(directory, name));
    run = spawnSync("just", ["_e2e-run", ...runner, ...limit, ...files], {
      cwd: REPOSITORY,
      encoding: "utf8",
      env: {
        ...process.env,
        DBUS_SESSION_BUS_ADDRESS: outerBus,
        RUN_LANES_PROOF_DIRECTORY: directory,
        RUN_LANES_PROOF_OUTER_BUS: outerBus,
      },
      timeout: 110000,
    });
  });
  after(async function () {
    for (const [pid, argv] of await processArguments()) {
      if (argv.some((argument) => argument.startsWith(directory))) {
        process.kill(pid, "SIGKILL");
      }
    }
    for (const place of [directory, artifactsOf(names.failedTest), artifactsOf(names.failedHook)]) {
      await rm(place, { recursive: true, force: true });
    }
  });

  it("fails when a file of it failed, and names each failed file", function () {
    assert.equal(run.status, 1, `the run fails (${String(run.error)}): ${run.stderr}`);
    const failed = Array.from(run.stdout.matchAll(/^ {2}failed: (\S+) \(/gm), (match) =>
      path.basename(match[1]),
    );
    assert.deepEqual(
      failed.sort(),
      [
        names.absent,
        names.empty,
        names.skipped,
        names.exclusive,
        names.windowError,
        names.failedTest,
        names.failedHook,
      ].sort(),
    );
  });
  it("fails a file whose tests pass while a window reports an error (#47)", function () {
    const { outcome, output } = resultOf(names.windowError);
    assert.notEqual(outcome, "exit 0", output);
    assert.match(output, /1 passing/, "the test of the file passed");
    assert.ok(
      output.includes("a window of the app reported an error that no test of this file provokes"),
      `the run names the gate: ${output}`,
    );
    assert.ok(output.includes(WINDOW_ERROR), `the run names the error: ${output}`);
  });
  it("passes a file whose window reports the error that a test provokes (#47)", function () {
    const { outcome, output } = resultOf(names.provokedError);
    assert.equal(outcome, "exit 0", output);
    assert.match(output, /1 passing/);
  });
  it("fails a file with an exclusive test (#47)", function () {
    const { outcome, output } = resultOf(names.exclusive);
    assert.notEqual(outcome, "exit 0", output);
    assert.match(output, /\.only/, `the run names the exclusive test: ${output}`);
  });
  it("fails a file name that names no file, and a file without a test (#47)", function () {
    for (const name of [names.absent, names.empty]) {
      const { outcome, output } = resultOf(name);
      assert.notEqual(outcome, "exit 0", output);
    }
  });
  it("fails a file with a skipped test (#47)", function () {
    const { outcome, output } = resultOf(names.skipped);
    assert.notEqual(outcome, "exit 0", output);
    assert.match(output, /Pending test forbidden/, `the run names the skipped test: ${output}`);
  });
  it("keeps the record of a failed test of a file that keeps no artifacts (#47)", async function () {
    assert.equal(
      await readFile(path.join(artifactsOf(names.failedTest), "failures.txt"), "utf8"),
      "test 1: fails without artifacts of its own\n",
    );
  });
  it("keeps a screenshot of each window for a hook that failed before a test (#47)", async function () {
    assert.equal(
      await readFile(path.join(artifactsOf(names.failedHook), "failures.txt"), "utf8"),
      [
        'test 1: a file whose hook fails "before all" hook for "does not run"',
        "  failure-1-window-1.png: probe://the-window-of-the-failed-hook",
        "",
      ].join("\n"),
    );
    assert.equal(
      await readFile(path.join(artifactsOf(names.failedHook), "failure-1-window-1.png"), "utf8"),
      FAILED_HOOK_SCREENSHOT,
    );
  });
  it("gives the files of a run a session bus without services", function () {
    const { outcome, output } = resultOf(names.sessionBus);
    assert.equal(outcome, "exit 0", `the file gets an answer from a bus of the run: ${output}`);
    assert.match(output, /1 passing/);
  });
  it("ends a file that left a process, and the process with it", async function () {
    const { outcome, output } = resultOf(names.leftProcess);
    assert.equal(outcome, "exit 0", `the file ends when its tests ended: ${output}`);
    assert.equal(
      await connectOutcome(path.join(directory, "left.sock")),
      "ECONNREFUSED",
      "the process that the file left does not run after the file",
    );
  });
});
describe("E2E lanes runner", function () {
  this.timeout(90000);
  let directory = "";
  let orphans: number[] = [];
  beforeEach(async function () {
    directory = await mkdtemp(path.join(tmpdir(), "zettlr-run-lanes-"));
    orphans = [];
  });
  afterEach(async function () {
    for (const [pid, argv] of await processArguments()) {
      if (orphans.includes(pid) || argv.some((argument) => argument.startsWith(directory))) {
        process.kill(pid, "SIGKILL");
      }
    }
    await rm(directory, { recursive: true, force: true });
  });
  function runLanes(
    files: string[],
    fileLimitSeconds: number,
    timeoutMs: number,
    options: string[] = [],
  ): SpawnSyncReturns<string> {
    const runner = [process.execPath, "--import", "tsx", RUNNER];
    const limit = ["--file-limit-seconds", String(fileLimitSeconds)];
    return spawnSync("just", ["_e2e-run", ...runner, ...limit, ...options, ...files], {
      cwd: REPOSITORY,
      encoding: "utf8",
      env: { ...process.env, RUN_LANES_PROOF_DIRECTORY: directory },
      timeout: timeoutMs,
    });
  }
  it("gives each spec file a loopback of its own", async function () {
    const first = path.join(directory, "first-start-a.cjs");
    const second = path.join(directory, "first-start-b.cjs");
    await writeFile(first, PORT_SPEC_SOURCE, "utf8");
    await writeFile(second, PORT_SPEC_SOURCE, "utf8");
    const run = runLanes([first, second], 60, 60000);
    assert.equal(
      run.status,
      0,
      `each of two files of one run binds 127.0.0.1:27412: ${run.stdout}${run.stderr}`,
    );
  });
  it("runs only the literal requested case and retains its full log", async function () {
    const file = path.join(directory, "literal-case.cjs");
    const selected = "only [one] (literal.*)";
    await writeFile(
      file,
      `
const fs = require("node:fs");
const path = require("node:path");
it(${JSON.stringify(selected)}, function () {
  console.log("the literal case executed");
  fs.writeFileSync(path.join(process.env.RUN_LANES_PROOF_DIRECTORY, "selected.txt"), "executed");
});
it("only one literalXYZ", function () {
  throw new Error("an unselected case executed");
});
`,
      "utf8",
    );
    const run = runLanes([file], 60, 60000, ["--case", selected]);
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
    assert.equal(await readFile(path.join(directory, "selected.txt"), "utf8"), "executed");
    const log = /^Full log: (.+)$/m.exec(run.stdout)?.[1];
    assert.ok(log, "the run names its retained complete output");
    assert.ok((await readFile(log, "utf8")).includes("the literal case executed"));
  });
  it("fails a test that leaves a native dialog that no test answered (#47)", async function () {
    const main = path.join(directory, "box-main.cjs");
    const file = path.join(directory, "leaves-a-native-dialog.cjs");
    await writeFile(main, BOX_MAIN_SOURCE, "utf8");
    await writeFile(file, boxSpecSource(main, ""), "utf8");
    const artifacts = path.join(tmpdir(), "zettlr-leaves-a-native-dialog.cjs-failures-e2e-latest");
    await rm(artifacts, { recursive: true, force: true });
    const run = runLanes([file], 60, 80000);
    assert.notEqual(run.status, 0, `the run fails: ${run.stdout}${run.stderr}`);
    assert.match(run.stdout, /1 passing/, "the test of the file passed");
    assert.ok(
      run.stdout.includes(
        "a native dialog that no test of this file answered is on the screen after the test",
      ),
      `the run names the gate: ${run.stdout}`,
    );
    assert.ok(run.stdout.includes(BOX_TITLE), `the run names the dialog: ${run.stdout}`);
    assert.equal(
      await readFile(path.join(artifacts, "failures.txt"), "utf8"),
      `native dialog 1: "${BOX_TITLE}" after "passes while a native dialog is on the screen" (unanswered-dialog-1.png)\n`,
    );
    const picture = await readFile(path.join(artifacts, "unanswered-dialog-1.png"));
    assert.equal(
      picture.subarray(1, 4).toString(),
      "PNG",
      "the record has a picture of the dialog",
    );
    await rm(artifacts, { recursive: true, force: true });
  });
  it("passes a file that declares the native dialog that its test leaves (#47)", async function () {
    const main = path.join(directory, "box-main.cjs");
    const file = path.join(directory, "declares-a-native-dialog.cjs");
    await writeFile(main, BOX_MAIN_SOURCE, "utf8");
    await writeFile(file, boxSpecSource(main, `leavesNativeDialogs(/^${BOX_TITLE}$/);`), "utf8");
    const run = runLanes([file], 60, 80000);
    assert.equal(run.status, 0, `the run passes: ${run.stdout}${run.stderr}`);
  });
  it("fails a test after which an editor is empty while its file has text (#44, #47)", async function () {
    const document = path.join(directory, "has-text.md");
    const file = path.join(directory, "shows-an-empty-editor.cjs");
    await writeFile(document, "# A file with text\n", "utf8");
    await writeFile(file, paneEditorSpecSource(document, 0), "utf8");
    const run = runLanes([file], 60, 60000);
    assert.notEqual(run.status, 0, `the run fails: ${run.stdout}${run.stderr}`);
    assert.match(run.stdout, /1 passing/, "the test of the file passed");
    assert.ok(
      run.stdout.includes("a visible editor has no text while its file has text"),
      `the run names the gate: ${run.stdout}`,
    );
    assert.ok(run.stdout.includes(document), `the run names the file: ${run.stdout}`);
  });
  it("passes a file whose editors show the text of their files, or the nothing of an empty file (#47)", async function () {
    const document = path.join(directory, "has-text.md");
    const empty = path.join(directory, "has-no-text.md");
    const shown = path.join(directory, "shows-the-text.cjs");
    const nothing = path.join(directory, "shows-an-empty-file.cjs");
    await writeFile(document, "# A file with text\n", "utf8");
    await writeFile(empty, "", "utf8");
    await writeFile(shown, paneEditorSpecSource(document, 19), "utf8");
    await writeFile(nothing, paneEditorSpecSource(empty, 0), "utf8");
    const run = runLanes([shown, nothing], 60, 60000);
    assert.equal(run.status, 0, `the run passes: ${run.stdout}${run.stderr}`);
  });
  it("names each fixture of a file in the record of the runner (#47)", async function () {
    const variable = "E2E_RECORD_DIRECTORY";
    assert.equal(process.env[variable], undefined, "this suite runs under no lanes runner");
    process.env[variable] = directory;
    try {
      const fixture = await createFixture("zettlr-run-lanes-fixture-", {
        documentName: "index.md",
        documentContents: "Text.\n",
      });
      assert.equal(
        await readFile(path.join(directory, "fixtures.txt"), "utf8"),
        `${fixture.root}\n`,
      );
      await rm(fixture.root, { recursive: true, force: true });
    } finally {
      delete process.env[variable];
    }
  });
  it("refuses a shard that the run does not have", async function () {
    const file = path.join(directory, "a.cjs");
    await writeFile(file, PASSING_SPEC_SOURCE, "utf8");
    const run = runLanes([file], 60, 60000, ["--shard", "3/2"]);
    assert.notEqual(run.status, 0, `the run fails: ${run.stdout}${run.stderr}`);
    assert.match(run.stderr, /run-lanes: the shard 3\/2 is not one of 1\/2 to 2\/2/);
  });
  it("ends a file at its time limit, reports it as failed, and keeps its record and its fixture (#47)", async function () {
    const file = path.join(directory, "does-not-end-with-a-fixture.cjs");
    await writeFile(file, ENDLESS_WITH_FIXTURE_SPEC_SOURCE, "utf8");
    // The directory that the hosted workflow uploads (`check.yml`).
    const kept = path.join(tmpdir(), "zettlr-does-not-end-with-a-fixture.cjs-runner-e2e-latest");
    await rm(kept, { recursive: true, force: true });
    const run = runLanes([file], 15, 60000);
    assert.equal(run.status, 1, `the run fails (${String(run.error)}): ${run.stdout}${run.stderr}`);
    const log = await readFile(path.join(kept, "output.log"), "utf8");
    assert.match(log, /^Result: no end in 15 s$/m, "the record has the outcome");
    assert.match(
      log,
      /^No screenshot: the runner ended the file before a hook of it could take one\.$/m,
      "the record says why it has no screenshot",
    );
    const fixture = /^Fixture kept: fixture-1 \(was (.+)\)$/m.exec(log);
    assert.ok(fixture !== null, `the record names the fixture that it keeps: ${log}`);
    assert.equal(
      await readFile(path.join(kept, "fixture-1", "document.md"), "utf8"),
      ENDED_FILE_DOCUMENT,
      "the record has the document of the fixture",
    );
    assert.equal(existsSync(fixture[1]), false, "the fixture is not left behind");
    assert.match(run.stdout, new RegExp(`Record of the failed file: ${kept}`));
    assert.match(run.stdout, /failed: \S+does-not-end-with-a-fixture\.cjs \(no end in 15 s\)/);
    await rm(kept, { recursive: true, force: true });
  });
  it("ends the file and the display of a runner that SIGKILL ended", async function () {
    const file = path.join(directory, "accepts-and-does-not-end.cjs");
    const socketPath = path.join(directory, "file.sock");
    await writeFile(file, ENDLESS_LISTENING_SPEC_SOURCE, "utf8");
    const runner = [process.execPath, "--import", "tsx", RUNNER, "--file-limit-seconds", "60"];
    spawn("just", ["_e2e-run", ...runner, file], {
      cwd: REPOSITORY,
      env: { ...process.env, RUN_LANES_PROOF_DIRECTORY: directory },
      stdio: "ignore",
    });
    assert.equal(
      await untilConnectOutcome(socketPath, "accepted", 30000),
      "accepted",
      "the file of the run accepts connections",
    );
    const runners = [...(await processArguments())].filter(
      ([, argv]) => argv[0] === process.execPath && argv.includes(RUNNER) && argv.includes(file),
    );
    assert.equal(runners.length, 1, `one process is the runner of the file: ${String(runners)}`);
    orphans = await childrenOf(runners[0][0]);
    process.kill(runners[0][0], "SIGKILL");
    assert.deepEqual(
      await programsStillRunning(orphans, 10000),
      [],
      "no process that the runner started runs after it",
    );
    assert.equal(
      await untilConnectOutcome(socketPath, "ECONNREFUSED", 10000),
      "ECONNREFUSED",
      "the file does not run after its runner",
    );
  });
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    it(`leaves no process of a run whose just process ${signal} ended`, async function () {
      const file = path.join(directory, "accepts-and-does-not-end.cjs");
      const socketPath = path.join(directory, "file.sock");
      await writeFile(file, ENDLESS_LISTENING_SPEC_SOURCE, "utf8");
      const runner = [process.execPath, "--import", "tsx", RUNNER, "--file-limit-seconds", "60"];
      const just = spawn("just", ["_e2e-run", ...runner, file], {
        cwd: REPOSITORY,
        env: { ...process.env, RUN_LANES_PROOF_DIRECTORY: directory },
        stdio: "ignore",
      });
      assert.equal(
        await untilConnectOutcome(socketPath, "accepted", 30000),
        "accepted",
        "the file of the run accepts connections",
      );
      assert.ok(just.pid !== undefined, "the just process of the run has an id");
      orphans = await descendantsOf(just.pid);
      process.kill(just.pid, signal);
      assert.deepEqual(
        await programsStillRunning(orphans, 10000),
        [],
        "no process that the run started runs after its just process",
      );
    });
  }
});
