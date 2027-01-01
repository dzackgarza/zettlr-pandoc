import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { constants, getPriority, tmpdir } from "node:os";
import path from "node:path";
import { probeTool } from "../src/probe-tool";
import { runProcess, startProcess } from "../src/run-process";

function running(pid: number): boolean {
  const listed = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" });
  assert.ok(listed.status === 0 || listed.status === 1, `ps failed: ${listed.stderr}`);
  const state = listed.stdout.trim();
  return state !== "" && !state.startsWith("Z");
}

async function script(dir: string, name: string, body: string, mode: number): Promise<string> {
  const file = path.join(dir, name);
  await writeFile(file, `#!/bin/sh\n${body}\n`);
  await chmod(file, mode);
  return file;
}

describe("runProcess", function () {
  let dir: string;

  beforeEach(async function () {
    dir = await mkdtemp(path.join(tmpdir(), "external-process-"));
  });

  afterEach(async function () {
    await rm(dir, { recursive: true });
  });

  it("starts a program before its input is there, and counts the time limit from the input", async function () {
    const program = await script(dir, "waits", "echo ready >&2; cat; sleep 60", 0o755);
    const input = Promise.withResolvers<string>();
    const ready = Promise.withResolvers<void>();
    const ending = runProcess({
      command: program,
      args: [],
      env: process.env,
      input: input.promise,
      timeLimitMs: 300,
      waitForGroup: false,
      onStderr: (stderr) => {
        if (stderr === "ready\n") ready.resolve();
      },
    });
    await ready.promise;
    const early = await Promise.race([
      ending,
      new Promise((resolve) => setTimeout(resolve, 600, "still waits")),
    ]);
    assert.equal(early, "still waits");
    input.resolve("the text");
    const outcome = await ending;
    assert.equal(outcome.ended, "timeout");
    assert.ok(outcome.ended === "timeout" && outcome.stdout === "the text");
  });

  it("stops each process of the group at the time limit", async function () {
    this.timeout(15_000);
    const pidFile = path.join(dir, "grandchild.pid");
    const program = await script(
      dir,
      "hang",
      `sleep 60 </dev/null >/dev/null 2>&1 & echo $! > ${pidFile}; sleep 60`,
      0o755,
    );
    const started = Date.now();
    const outcome = await runProcess({
      command: program,
      args: [],
      env: process.env,
      timeLimitMs: 500,
      waitForGroup: false,
    });
    assert.equal(outcome.ended, "timeout");
    assert.ok(Date.now() - started < 5_000, "the run ends soon after its limit");
    const grandchild = Number(readFileSync(pidFile, "utf8"));
    const deadline = Date.now() + 1_000;
    while (running(grandchild) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(running(grandchild), false, "the process that the program started is stopped");
  });

  it("stops each process of the group when its signal aborts and rejects with the reason", async function () {
    this.timeout(15_000);
    const pidFile = path.join(dir, "grandchild.pid");
    const program = await script(
      dir,
      "hang",
      `sleep 60 </dev/null >/dev/null 2>&1 & echo $! > ${pidFile}; echo started; sleep 60`,
      0o755,
    );
    const abort = new AbortController();
    const run = runProcess({
      command: program,
      args: [],
      env: process.env,
      timeLimitMs: "none",
      waitForGroup: false,
      signal: abort.signal,
    });
    while (!existsSync(pidFile) || readFileSync(pidFile, "utf8").trim() === "") {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const reason = new Error("superseded");
    abort.abort(reason);
    await assert.rejects(run, (error) => error === reason);
    assert.equal(
      running(Number(readFileSync(pidFile, "utf8"))),
      false,
      "the process that the program started is stopped",
    );
    await assert.rejects(
      runProcess({
        command: "true",
        args: [],
        env: process.env,
        timeLimitMs: "none",
        waitForGroup: false,
        signal: abort.signal,
      }),
      (error) => error === reason,
    );
  });

  it("ends a run that waits for its group after the last process of the group", async function () {
    this.timeout(15_000);
    const marker = path.join(dir, "written");
    const program = await script(
      dir,
      "leave",
      `(sleep 1; echo done > ${marker}) </dev/null >/dev/null 2>&1 & exit 0`,
      0o755,
    );
    const outcome = await runProcess({
      command: program,
      args: [],
      env: process.env,
      timeLimitMs: 10_000,
      waitForGroup: true,
    });
    assert.deepEqual(outcome, { ended: "exit", code: 0, stdout: "", stderr: "" });
    assert.ok(existsSync(marker), "the process that the program left ran to its end first");
  });

  for (const leaderExits of [false, true]) {
    it(`supervises a TERM-resistant group even when its leader ${leaderExits ? "exits first" : "also resists TERM"}`, async function () {
      this.timeout(15_000);
      const pidFile = path.join(dir, "child.pid");
      const groupFile = path.join(dir, "group.pid");
      const program = await script(
        dir,
        "resist",
        `echo $$ > "${groupFile}"; trap '' TERM; sleep 60 </dev/null >/dev/null 2>&1 3>&- & echo $! > "${pidFile}"; ${leaderExits ? "exit 0" : "wait"}`,
        0o755,
      );
      const started = Date.now();
      try {
        const outcome = await runProcess({
          command: program,
          args: [],
          env: process.env,
          timeLimitMs: 500,
          waitForGroup: true,
        });
        assert.equal(outcome.ended, "timeout");
        assert.ok(Date.now() - started < 5_000, "teardown is bounded");
        assert.equal(
          running(Number(readFileSync(pidFile, "utf8"))),
          false,
          "the child with no inherited descriptors is no longer live at return",
        );
      } finally {
        if (existsSync(groupFile)) {
          try {
            process.kill(-Number(readFileSync(groupFile, "utf8")), "SIGKILL");
          } catch (error) {
            if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
          }
        }
      }
    });
  }

  it("waits for a finite descendant that closes all inherited descriptors", async function () {
    this.timeout(15_000);
    const marker = path.join(dir, "finished");
    const program = await script(
      dir,
      "finite",
      `(sleep 1; echo done > "${marker}") </dev/null >/dev/null 2>&1 3>&- & exit 0`,
      0o755,
    );
    const outcome = await runProcess({
      command: program,
      args: [],
      env: process.env,
      timeLimitMs: 10_000,
      waitForGroup: true,
    });
    assert.deepEqual(outcome, { ended: "exit", code: 0, stdout: "", stderr: "" });
    assert.ok(existsSync(marker), "success follows the finite descendant's work");
  });

  it("gives the text on standard input and the outputs of the program", async function () {
    const outcome = await runProcess({
      command: "sh",
      args: ["-c", "tr a-z A-Z; echo warn >&2; exit 3"],
      env: process.env,
      input: "pandoc\n",
      timeLimitMs: 10_000,
      waitForGroup: false,
    });
    assert.deepEqual(outcome, { ended: "exit", code: 3, stdout: "PANDOC\n", stderr: "warn\n" });
  });

  it("names a program that ends by a signal", async function () {
    const outcome = await runProcess({
      command: "sh",
      args: ["-c", "kill -TERM $$"],
      env: process.env,
      timeLimitMs: 10_000,
      waitForGroup: false,
    });
    assert.equal(outcome.ended, "signal");
    assert.equal(outcome.ended === "signal" && outcome.signal, "SIGTERM");
  });

  it("tells an absent program, a program without the execute bit and a missing folder apart", async function () {
    const run = async (command: string, cwd?: string) =>
      await runProcess({
        command,
        args: [],
        env: { PATH: dir },
        cwd,
        timeLimitMs: 10_000,
        waitForGroup: false,
      });

    await script(dir, "plain", "exit 0", 0o644);
    assert.deepEqual(await run("absent-tool"), { ended: "not-started", reason: "absent" });
    assert.deepEqual(await run("plain"), { ended: "not-started", reason: "not-executable" });
    const runnable = await script(dir, "runnable", "exit 0", 0o755);
    const missing = path.join(dir, "no-such-folder");
    const outcome = await run(runnable, missing);
    assert.equal(outcome.ended, "not-started");
    assert.equal(outcome.ended === "not-started" && outcome.reason, "no-working-directory");
  });
});

describe("the share of the processors of a program", function () {
  const { PRIORITY_LOW } = constants.priority;
  /** The nice value of a process that the program starts, and of its session on Linux. */
  const shares = `exec sh -c 'ps -o ni= -p $$; cat /proc/$$/autogroup 2>/dev/null || true'`;

  it("is that of the request for what the program starts, and the caller keeps its own", async function () {
    const outcome = await runProcess({
      command: "/bin/sh",
      // The session of the program gets its share a moment after the start.
      args: ["-c", `sleep 0.5; ${shares}`],
      env: process.env,
      timeLimitMs: 10_000,
      waitForGroup: true,
      osPriority: PRIORITY_LOW,
    });
    assert.ok(outcome.ended === "exit", outcome.ended);
    const [own, session] = outcome.stdout.trim().split("\n");
    assert.equal(Number(own), PRIORITY_LOW);
    if (session !== undefined) {
      assert.match(session, new RegExp(`nice ${PRIORITY_LOW}$`));
    }
    assert.equal(getPriority(), 0);
  });
});

describe("startProcess", function () {
  let dir: string;

  beforeEach(async function () {
    dir = await mkdtemp(path.join(tmpdir(), "external-process-"));
  });

  afterEach(async function () {
    await rm(dir, { recursive: true });
  });

  it("gives the caller the streams of a program that runs until it is stopped", async function () {
    const server = await startProcess({ command: "cat", args: [], env: process.env });
    assert.ok(server.ended === "not-yet");
    const answer = new Promise((resolve) =>
      server.stdout.once("data", (chunk) => resolve(String(chunk))),
    );
    server.stdin.write("question");
    assert.equal(await answer, "question");
    server.stop();
    assert.deepEqual(await server.outcome, {
      ended: "signal",
      signal: "SIGTERM",
      stdout: "",
      stderr: "",
    });
  });

  it("gives the exit code and the end of the standard error", async function () {
    const program = await script(
      dir,
      "fails",
      `head -c 20000 /dev/zero | tr '\\0' x >&2; echo last >&2; exit 4`,
      0o755,
    );
    const server = await startProcess({ command: program, args: [], env: process.env });
    assert.ok(server.ended === "not-yet");
    const outcome = await server.outcome;
    assert.ok(outcome.ended === "exit");
    assert.equal(outcome.code, 4);
    assert.ok(outcome.stderr.endsWith("xlast\n"));
    assert.ok(outcome.stderr.length < 10_000);
  });

  it("names a program that does not exist", async function () {
    const server = await startProcess({
      command: path.join(dir, "absent"),
      args: [],
      env: process.env,
    });
    assert.ok(server.ended === "not-started");
    assert.equal(server.reason, "absent");
  });
});

describe("probeTool", function () {
  let dir: string;

  beforeEach(async function () {
    dir = await mkdtemp(path.join(tmpdir(), "external-process-probe-"));
  });

  afterEach(async function () {
    await rm(dir, { recursive: true });
  });

  it("probes a tool that was not found again at the next request", async function () {
    const env = { PATH: dir };
    assert.deepEqual(await probeTool("installed-later", env), {
      status: "not-started",
      reason: "absent",
    });
    await script(dir, "installed-later", 'echo "installed-later 2"', 0o755);
    assert.deepEqual(await probeTool("installed-later", env), {
      status: "available",
      versionOutput: "installed-later 2\n",
    });
  });
});
