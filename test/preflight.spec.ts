import assert from "assert";
import {
  findMissingRequirements,
  preflight,
  REQUIRED_COMMANDS,
  requiredPaths,
} from "../source/app/util/preflight";

describe("Startup preflight", function () {
  it("reports every missing command and path, and nothing that is present", async function () {
    const missing = await findMissingRequirements(
      [
        { command: "pandoc", purpose: "present" },
        { command: "zzz-not-a-real-tool", purpose: "absent tool" },
      ],
      [{ target: "/definitely/not/a/real/path/xyz", purpose: "absent file" }],
      process.env,
    );
    assert.strictEqual(missing.length, 2);
    assert.ok(missing.some((m) => m.includes("zzz-not-a-real-tool")));
    assert.ok(missing.some((m) => m.includes("/definitely/not/a/real/path/xyz")));
    assert.ok(!missing.some((m) => m.startsWith("pandoc ")));
  });

  it("fails loud and exits when a requirement is missing", async function () {
    let shown: { title: string; message: string } | undefined;
    let exitCode: number | undefined;
    const ok = await preflight(
      (title, message) => {
        shown = { title, message };
      },
      (code) => {
        exitCode = code;
      },
      process.env,
      [{ command: "zzz-not-a-real-tool", purpose: "absent tool" }],
      [],
    );
    assert.strictEqual(ok, false);
    assert.strictEqual(exitCode, 1);
    assert.ok(shown !== undefined);
    assert.ok(shown.message.includes("zzz-not-a-real-tool"));
  });

  it("passes without side effects when nothing is missing", async function () {
    let showError = false;
    let exited = false;
    const ok = await preflight(
      () => {
        showError = true;
      },
      () => {
        exited = true;
      },
      process.env,
      [{ command: "pandoc", purpose: "present" }],
      [],
    );
    assert.strictEqual(ok, true);
    assert.strictEqual(showError, false);
    assert.strictEqual(exited, false);
  });

  it("finds all real required tooling present on this machine", async function () {
    this.timeout(10_000);
    // Integration check: the actual required set must resolve in this
    // environment (documents what the app hard-requires at boot).
    const missing = await findMissingRequirements(REQUIRED_COMMANDS, requiredPaths(), process.env);
    assert.deepStrictEqual(missing, []);
  });

  it("the production preflight call (default requirements) passes here", async function () {
    this.timeout(10_000);
    // Exactly how environment-check.ts invokes it: no requirement overrides.
    let failed = false;
    const ok = await preflight(
      () => {
        failed = true;
      },
      () => {
        failed = true;
      },
      process.env,
    );
    assert.strictEqual(ok, true);
    assert.strictEqual(failed, false);
  });
});
