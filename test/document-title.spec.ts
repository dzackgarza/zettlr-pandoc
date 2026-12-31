/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Document title spec
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A document has one label in every tab, tree and search
 *                  (#203, #283). It follows the setting `fileNameDisplay` and
 *                  the setting that shows Markdown extensions, and the file
 *                  name is always part of it. The hover preview of a wikilink
 *                  shows the name of its target.
 *
 * END HEADER
 */

// The harness must load before any provider module.
import "./headless-electron-harness.cjs";
import { documentLabel } from "@common/util/document-title";
import { strict as assert } from "assert";
import { mkdtemp, rm, writeFile } from "fs/promises";
import os from "os";
import path from "path";
import FilePathFindMetaData, {
  type FileMetadataServices,
} from "source/app/service-providers/commands/file-find-and-return-meta-data";
import type { FileNameDisplay } from "source/types/common/fsal";
import { bootFsal } from "./fsal-seam";

describe("document title", function () {
  let workspace: string;

  beforeEach(async function () {
    workspace = await mkdtemp(path.join(os.tmpdir(), "zettlr-document-title-"));
  });

  afterEach(async function () {
    await rm(workspace, { recursive: true, force: true });
  });

  async function hoverTitle(
    fileName: string,
    text: string,
    fileNameDisplay: FileNameDisplay,
    markdownFileExtensions: boolean,
  ): Promise<string> {
    const target = path.join(workspace, fileName);
    const source = path.join(workspace, "source.md");
    await writeFile(target, text, "utf8");
    await writeFile(source, `See [[${path.basename(fileName, ".md")}]].\n`, "utf8");
    const booted = await bootFsal(workspace);
    const services: FileMetadataServices = {
      workspaceService: booted.service,
      config: { get: () => ({ fileNameDisplay, display: { markdownFileExtensions } }) },
    };
    const result = await new FilePathFindMetaData(services)
      .run("file-find-and-return-meta-data", {
        linkContents: path.basename(fileName, ".md"),
        sourcePath: source,
      })
      .finally(booted.shutdown);
    assert.equal(result.status, "resolved");
    return result.title;
  }

  // The file manager lists `note` when the Markdown extensions are hidden
  it("titles a hover preview with the name that the file manager lists", async function () {
    assert.equal(
      await hoverTitle("note.md", "Some prose without a heading.\n", "filename", false),
      "note",
    );
    assert.equal(
      await hoverTitle("note.md", "Some prose without a heading.\n", "filename", true),
      "note.md",
    );
    assert.equal(
      await hoverTitle("genus.md", "# Genus of a lattice\n\nText.\n", "title+heading", false),
      "Genus of a lattice",
    );
  });
});

describe("label of a document in the tabs, the tree and the search", function () {
  const file = (filePath: string, yamlTitle?: string, firstHeading: string | null = null) => ({
    type: "file" as const,
    path: filePath,
    dir: path.dirname(filePath),
    name: path.basename(filePath),
    ext: path.extname(filePath),
    yamlTitle,
    firstHeading,
    firstSentence: null,
  });

  it("names a file by its file name, with its first heading as an addition", function () {
    assert.deepEqual(documentLabel(file("/w/README.md", undefined, "K3 moduli"), "title", false), {
      name: "README",
      addition: "K3 moduli",
      fileNameIs: "name",
    });
  });

  it("keeps the file name beside a title in every display", function () {
    const note = file("/w/2024-02-05.md", "Kummer surfaces", "Setup");
    for (const display of ["filename", "title", "heading", "title+heading"] as const) {
      const { name, addition } = documentLabel(note, display, false);
      assert.ok([name, addition].includes("2024-02-05"), `${display}: ${name}, ${addition}`);
    }
  });

  it("tells two files with the same heading apart", function () {
    const labels = ["/w/main.md", "/w/README.md"].map((filePath) =>
      documentLabel(file(filePath, undefined, "K3 moduli"), "title+heading", false),
    );
    assert.deepEqual(
      labels.map(({ addition }) => addition),
      ["main", "README"],
    );
  });

  it("does not say a name twice", function () {
    assert.deepEqual(documentLabel(file("/w/Genus.md", undefined, "Genus"), "title", true), {
      name: "Genus.md",
      fileNameIs: "name",
    });
  });
});
