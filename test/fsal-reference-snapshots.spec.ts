/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Specs of the references that the index holds for a file
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The parse of a Markdown file for the workspace index gives
 *                  the references of the text, as the extraction gives them
 *                  for the same text, beside its tags, links and citation
 *                  keys.
 *
 * END HEADER
 */

// The harness must load before any FSAL module: file-parser.ts and
// fsal-file.ts transitively import 'electron' through the app service
// container at module scope.
import "./headless-electron-harness.cjs";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import assert from "assert";
import { readFileSync } from "fs";
import path from "path";
import getMarkdownFileParser from "source/workspace-service/workspace-index/file-parser";
import type { IndexedMarkdownFile } from "source/workspace-service/workspace-index/indexed-file";
import { parse } from "source/workspace-service/workspace-index/markdown-file";

const FIXTURE_ROOT = path.join("test", "fixtures", "reference-workspace");

const WORKSPACE_FILES = [
  path.join("ProjectA", "Halphen_Surfaces.md"),
  path.join("ProjectA", "Coble_Lattice_Table.md"),
  path.join("ProjectA", "Theorems.md"),
  path.join("ProjectB", "Other_Paper.md"),
  "Standalone_Notes.md",
];

// The same ID pattern default the app itself configures for the FSAL parser
const ID_RE_PATTERN = "(\\d{14})";

function fixturePath(relativePath: string): string {
  return path.join(FIXTURE_ROOT, relativePath);
}

/**
 * A bare descriptor as fsal-file's parse() would initialize it, with the
 * skeleton-empty references snapshot the parser must replace.
 */
function makeDescriptor(documentPath: string): IndexedMarkdownFile {
  return {
    dir: path.dirname(documentPath),
    path: documentPath,
    name: path.basename(documentPath),
    ext: path.extname(documentPath),
    size: 0,
    id: "",
    tags: [],
    links: [],
    fileLinks: [],
    citekeys: [],
    type: "file",
    wordCount: 0,
    charCount: 0,
    modtime: 0,
    creationtime: 0,
    firstHeading: null,
    firstSentence: null,
    yamlTitle: undefined,
    aliases: [],
    frontmatter: null,
    references: {
      documentPath,
      sourceHash: "",
      definitions: [],
      occurrences: [],
      texLabels: [],
      misnamed: [],
      unknownPrefixes: [],
      numbered: [],
      numberedAt: [],
    },
  };
}

describe("The references that the index holds for a file", function () {
  const parser = getMarkdownFileParser(ID_RE_PATTERN, "link|title");

  for (const relativePath of WORKSPACE_FILES) {
    it(`parseMarkdownFile extracts the exact reference snapshot of ${relativePath}`, function () {
      const documentPath = fixturePath(relativePath);
      const content = readFileSync(documentPath, "utf-8");
      const expected = extractReferences(documentPath, content);
      // Fixture sanity: every workspace file carries a reference surface, so
      // the equality below can never pass vacuously on empty-vs-empty.
      assert.ok(
        expected.definitions.length + expected.occurrences.length > 0,
        `${relativePath} must contain definitions or occurrences`,
      );

      const descriptor = makeDescriptor(documentPath);
      parser.parse(descriptor, content);

      assert.deepStrictEqual(descriptor.references, expected);
    });
  }

  it("keeps bibliography citekeys from the shared pass untouched", function () {
    const documentPath = fixturePath(path.join("ProjectA", "Halphen_Surfaces.md"));
    const content = readFileSync(documentPath, "utf-8");
    const descriptor = makeDescriptor(documentPath);
    parser.parse(descriptor, content);

    // The existing citation surface must not change when reference
    // extraction joins the same parse: @Ols04 stays a citekey and never
    // becomes a reference occurrence.
    assert.ok(descriptor.citekeys.includes("Ols04"), "bibliography citekey @Ols04 must survive");
    assert.deepStrictEqual(
      descriptor.references.occurrences.filter((occurrence) => occurrence.key === "Ols04"),
      [],
    );
  });

  it("parse() surfaces the reference snapshot of an on-disk file", async function () {
    const documentPath = fixturePath(path.join("ProjectA", "Coble_Lattice_Table.md"));
    const content = readFileSync(documentPath, "utf-8");

    const descriptor = await parse(documentPath, null, parser);

    assert.deepStrictEqual(descriptor.references, extractReferences(documentPath, content));
  });
});
