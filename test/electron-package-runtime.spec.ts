import { strict as assert } from "node:assert";
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

describe("Desktop package preparation", function () {
  it("supplies the pinned Electron archive after a dependency install without a runtime", async function () {
    const root = mkdtempSync(path.join(tmpdir(), "zettlr-package-"));
    const mirror = createServer();
    try {
      const installed = path.dirname(require.resolve("electron/package.json"));
      const version = JSON.parse(
        readFileSync(path.join(installed, "package.json"), "utf8"),
      ).version;
      const filename = `electron-v${version}-linux-x64.zip`;
      const pkg = path.join(root, "node_modules/electron");
      mkdirSync(pkg, { recursive: true });
      for (const file of ["install.js", "package.json"]) {
        copyFileSync(path.join(installed, file), path.join(pkg, file));
      }
      writeFileSync(path.join(root, "version"), version);
      copyFileSync("/bin/true", path.join(root, "electron"));
      execFileSync("zip", ["-q", filename, "version", "electron"], { cwd: root });
      const release = readFileSync(path.join(root, filename));
      writeFileSync(
        path.join(pkg, "checksums.json"),
        JSON.stringify({
          [filename]: createHash("sha256").update(release).digest("hex"),
        }),
      );
      mirror.on("request", (request, response) => {
        if (request.url === `/v${version}/${filename}`) response.end(release);
        else response.writeHead(404).end();
      });
      await new Promise<void>((resolve) => mirror.listen(0, "127.0.0.1", resolve));
      const address = mirror.address();
      assert(address && typeof address !== "string");
      mkdirSync(path.join(root, "scripts"));
      const verifier = "scripts/verify-build.py";
      copyFileSync(path.join(__dirname, "..", verifier), path.join(root, verifier));
      const { stdout } = await promisify(execFile)(
        "python3",
        ["-c", `import runpy; print(runpy.run_path('${verifier}')['electron_packager_zip_dir']())`],
        {
          cwd: root,
          env: {
            ...process.env,
            ELECTRON_MIRROR: `http://127.0.0.1:${address.port}/`,
            NODE_PATH: path.dirname(installed),
            XDG_CACHE_HOME: path.join(root, "cache"),
          },
        },
      );
      const archive = path.join(stdout.trim().split("\n").pop()!, filename);
      assert.deepEqual(
        execFileSync("unzip", ["-p", archive, "electron"]),
        readFileSync("/bin/true"),
      );
    } finally {
      mirror.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
