/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Document preview specs
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What the hover preview of a link shows of a Markdown file:
 *                  its text without the front matter, no longer than ten
 *                  lines and 300 characters.
 *
 * END HEADER
 */

import { strict as assert } from "assert";
import { mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { documentPreview } from "source/workspace-service/workspace-index/document-preview";

describe("The preview of a document", function () {
  let root: string;

  before(async function () {
    root = await mkdtemp(path.join(tmpdir(), "document-preview-"));
  });

  after(async function () {
    await rm(root, { recursive: true });
  });

  async function previewOf(text: string): ReturnType<typeof documentPreview> {
    const file = path.join(root, "note.md");
    await writeFile(file, text);
    return await documentPreview(file);
  }

  it("has the front matter apart from a text of a few lines", async function () {
    assert.deepEqual(await previewOf("---\nabstract: On genera.\n---\nOne.\r\nTwo."), {
      frontmatter: { abstract: "On genera." },
      opening: "\nOne.\nTwo.\n",
    });
  });

  it("ends after ten lines", async function () {
    const lines = Array.from({ length: 12 }, (_, n) => `${n}`);
    const { frontmatter, opening } = await previewOf(lines.join("\n"));
    assert.equal(frontmatter, null);
    assert.equal(opening, lines.slice(0, 10).join("\n") + "\n");
  });

  it("cuts a long line", async function () {
    const { opening } = await previewOf(`${"a".repeat(100)}\n${"b".repeat(400)}\nc`);
    assert.equal(opening, `${"a".repeat(100)}\n${"b".repeat(199)}…`);
  });
});
