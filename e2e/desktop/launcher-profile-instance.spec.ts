import { strict as assert } from "node:assert";
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  AGENT_API_ENVIRONMENT,
  createFixture,
  currentPackagedBinary,
  delay,
  REPO_ROOT,
  startDeadline,
  stopProcess,
} from "../support/electron-app";

const BOOT_SCRIPT = path.join(REPO_ROOT, "scripts", "desktop", "zettlr-pandoc-boot");

function zettlrWindowPids(): number[] {
  const clients: unknown = JSON.parse(
    execFileSync("hyprctl", ["clients", "-j"], { encoding: "utf8" }),
  );
  assert.ok(Array.isArray(clients), "hyprctl clients -j gives an array");
  return clients.flatMap((client: { class: string; pid: number }) =>
    client.class === "zettlr-pandoc" ? [client.pid] : [],
  );
}

describe("the boot script decides by the profile of the start (#57)", function () {
  this.timeout(startDeadline({}) + 60_000);
  let testHome = "";
  let fixtureRoot = "";
  let profile = "";
  let app: ChildProcess | undefined;

  async function boot(args: string[], expectedStatus: number): Promise<string> {
    const environment: NodeJS.ProcessEnv = { ...process.env, HOME: testHome, TERM: "xterm" };
    delete environment.XDG_CONFIG_HOME;
    delete environment.XDG_CACHE_HOME;
    delete environment.XDG_DATA_HOME;
    execFileSync("direnv", ["allow", testHome], { env: environment });
    const run = spawnSync(BOOT_SCRIPT, args, {
      env: environment,
      input: "",
      encoding: "utf8",
      timeout: 60_000,
    });
    const log = await readFile(path.join(testHome, ".cache", "zettlr-pandoc-dev.log"), "utf8");
    const written = `${run.stdout}${run.stderr}\n${log}`;
    assert.equal(run.status, expectedStatus, written);
    return written;
  }

  before(async function () {
    zettlrWindowPids();
    const binary = currentPackagedBinary();
    testHome = await mkdtemp(path.join(tmpdir(), "zettlr-boot-profile-home-"));
    await writeFile(path.join(testHome, ".envrc"), "\n");
    const fixture = await createFixture("zettlr-boot-profile-", {
      documentName: "profile.md",
      documentContents: "# Profile\n",
    });
    fixtureRoot = fixture.root;
    profile = fixture.configDirectory;
    app = spawn(
      binary,
      [`--data-dir=${profile}`, "--ozone-platform=wayland", "--disable-hardware-acceleration"],
      {
        detached: true,
        env: { ...process.env, ...AGENT_API_ENVIRONMENT },
        stdio: "ignore",
      },
    );
    const pid = app.pid;
    assert.ok(pid !== undefined, "the app of the other profile started");
    const deadline = Date.now() + startDeadline({});
    while (!zettlrWindowPids().includes(pid)) {
      assert.ok(Date.now() < deadline, "the app of the other profile shows its window");
      await delay(250);
    }
  });

  after(async function () {
    await stopProcess(app);
    await rm(testHome, { recursive: true, force: true });
    await rm(fixtureRoot, { recursive: true, force: true });
  });

  it("checks the default profile while only an app of another profile runs", async function () {
    const output = await boot([], 1);
    assert.match(output, /editor\.quickTexFile is required/);
    assert.doesNotMatch(output, /regenerated canonical MathJax|launching packaged binary/);
  });

  it("delivers while the app of the profile of the start runs", async function () {
    const output = await boot([`--data-dir=${profile}`], 0);
    assert.match(output, /\[Application\] Launch complete\./);
    assert.doesNotMatch(output, /Desktop preflight failed|regenerated canonical MathJax/);
    assert.ok(app?.pid !== undefined && zettlrWindowPids().includes(app.pid));
  });
});
