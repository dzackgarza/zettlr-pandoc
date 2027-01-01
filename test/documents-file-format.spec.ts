/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Documents-provider file format specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A document of a file that is not in UTF-8, or that has
 *                  line ends of its own. The REAL DocumentManager and the
 *                  REAL workspace edit give the file its format back with
 *                  each write, and refuse a text that its encoding cannot
 *                  hold (#308).
 *
 * END HEADER
 */

// The harness must load before provider modules, which import Electron.
import "./headless-electron-harness.cjs";
import { ChangeSet } from "@codemirror/state";
import { hashDocumentSource } from "@dzack/pandoc-editor/references/source-hash";
import { strict as assert } from "assert";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import type DocumentManager from "source/app/service-providers/documents";
import { runWorkspaceEditTransaction } from "source/app/service-providers/workspace-edits/workspace-edit-transaction";
import serializeChangeSet from "source/common/util/serialize-change-set";
import { bootDocumentManager } from "./documents-provider-seam";
import { userData } from "./headless-electron-harness.cjs";
import { invokeMain } from "./main-ipc";

const latin1 = (text: string): Buffer => Buffer.from(text, "latin1");

describe("Documents-provider file format", function () {
  let root: string;
  let provider: DocumentManager;

  /** The author types `insert` at the start of the document. */
  async function type(filePath: string, insert: string): Promise<void> {
    const { content, startVersion } = await provider.getDocument(filePath);
    const changes = ChangeSet.of({ from: 0, insert }, content.length);
    const taken = await invokeMain("documents-authority", {
      command: "push-updates",
      payload: {
        filePath,
        version: startVersion,
        updates: [{ clientID: "editor", changes: serializeChangeSet(changes) }],
      },
    });
    assert.equal(taken, true);
  }

  function file(name: string, bytes: Buffer): string {
    const filePath = path.join(root, name);
    writeFileSync(filePath, bytes);
    return filePath;
  }

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-file-format-"));
    mkdirSync(path.join(userData, "logs"), { recursive: true });
    await rm(path.join(userData, "documents.yaml"), { force: true });
    provider = await bootDocumentManager([root]);
  });

  afterEach(async function () {
    await provider.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  it("keeps every other letter of a Latin-1 file, and names its encoding", async function () {
    const filePath = file("Latin.md", latin1("Café\r\n\r\nnaïve"));
    assert.equal((await provider.getDocument(filePath)).content, "Café\n\nnaïve");
    assert.deepEqual(await invokeMain("documents-provider", { command: "get-file-encodings" }), {
      [filePath]: "iso-8859-1",
    });
    await type(filePath, "É");
    assert.deepEqual(await provider.saveFile(filePath), { ok: true });
    assert.deepEqual(readFileSync(filePath), latin1("ÉCafé\r\n\r\nnaïve"));
  });

  it("keeps the line ends of a TeX file", async function () {
    const filePath = file("Chapter.tex", latin1("\\section{A}\r\ntext\r\n"));
    await type(filePath, "%");
    assert.deepEqual(await provider.saveFile(filePath), { ok: true });
    assert.deepEqual(readFileSync(filePath), latin1("%\\section{A}\r\ntext\r\n"));
  });

  it("refuses a character that the encoding lacks, until the file gets UTF-8", async function () {
    const before = latin1("Café\n");
    const filePath = file("Latin.md", before);
    await type(filePath, "ℚ ");

    const refused = await provider.saveFile(filePath);
    assert.equal(refused.ok ? undefined : refused.refusal.reason, "not-encodable");
    assert.deepEqual(readFileSync(filePath), before, "nothing was written");
    assert.equal(provider.isModified(filePath), true);

    assert.deepEqual(
      await invokeMain("documents-provider", {
        command: "save-as-utf-8",
        payload: { path: filePath, edits: [] },
      }),
      { ok: true },
    );
    assert.equal(readFileSync(filePath, "utf8"), "ℚ Café\n");
    assert.equal(provider.isModified(filePath), false);
  });

  it("gives closed files their format in a workspace edit and in its rollback", async function () {
    const latin = file("Latin.md", latin1("Café\r\nend"));
    const other = file("Other.md", Buffer.from("last\n"));
    const edit = async (insert: string): Promise<unknown> =>
      await runWorkspaceEditTransaction(provider, root, {
        edits: [latin, other].map((documentPath) => ({
          documentPath,
          range: { from: 0, to: 0 },
          insert,
        })),
        expectedSourceHashes: {
          [latin]: hashDocumentSource("Café\nend"),
          [other]: hashDocumentSource("last\n"),
        },
      });

    // The second file cannot be written, so the first one gets its bytes back.
    chmodSync(other, 0o444);
    await assert.rejects(edit("É "));
    assert.deepEqual(readFileSync(latin), latin1("Café\r\nend"));

    // No file changes when the encoding of one of them lacks a character.
    chmodSync(other, 0o644);
    await assert.rejects(edit("ℚ "), /Latin\.md/);
    assert.deepEqual(readFileSync(latin), latin1("Café\r\nend"));
    assert.deepEqual(readFileSync(other), Buffer.from("last\n"));

    await edit("É ");
    assert.deepEqual(readFileSync(latin), latin1("É Café\r\nend"));
    assert.deepEqual(readFileSync(other), Buffer.from("É last\n"));
  });
});
