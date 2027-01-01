/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the bibliographies of the loaded documents
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The workspace service says which files a document cites
 *                  from, by its unsaved text where the request has one, and
 *                  it keeps the real citation engine at the libraries of the
 *                  documents that the main process names (#198, #260).
 *
 * END HEADER
 */

import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Text } from "@codemirror/state";
import { fileUriOf } from "@common/language-server/file-uri";
import { TextDocument } from "source/workspace-service/language-server/text-document";
import { CHICAGO_STYLE, CitationSettings, CitationsUnderTest } from "./citations-seam";

const entry = (key: string): string => `@book{${key},\n  title = {Lattices},\n  year = {1973}\n}\n`;

const citing = (library: string): string => `---\nbibliography: ${library}\n---\n\nText.\n`;

describe("The bibliographies of the loaded documents", function () {
  let root: string;
  let note: string;
  let saved: string;
  let unsaved: string;
  let engine: CitationsUnderTest;

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-document-bibliographies-"));
    note = path.join(root, "note.md");
    saved = path.join(root, "saved.bib");
    unsaved = path.join(root, "unsaved.bib");
    await writeFile(saved, entry("saved"));
    await writeFile(unsaved, entry("unsaved"));
    await writeFile(note, citing("saved.bib"));
    engine = new CitationsUnderTest(
      new CitationSettings({ cslLibrary: "", cslStyle: CHICAGO_STYLE }),
    );
    await engine.citations.boot();
  });

  afterEach(async function () {
    await engine.shutdown();
    await rm(root, { recursive: true });
  });

  async function loaded(): Promise<string[]> {
    const { databases } = await engine.service.invoke("citeproc-provider", {
      command: "list-databases",
    });
    return databases.map((database) => database.path).sort();
  }

  it("reads the front matter of the file, and of the unsaved text that a request brings", async function () {
    const databaseOf = async (text?: string) =>
      await engine.service.invoke("document-bibliographies", {
        command: "get-database",
        payload: { documentPath: note, text },
      });
    assert.equal(await databaseOf(), saved);
    assert.equal(await databaseOf(citing("unsaved.bib")), unsaved);
    assert.equal(await databaseOf("Text.\n"), "main");
  });

  it("parses no text again that a window has open", async function () {
    let readings = 0;
    class OpenDocument extends TextDocument {
      override frontmatter(...format: Parameters<TextDocument["frontmatter"]>) {
        readings += 1;
        return super.frontmatter(...format);
      }
    }
    const shown = citing("unsaved.bib");
    const open = new OpenDocument(fileUriOf(note), 1, Text.of(shown.split("\n")));
    engine.texts.openText = () => open;
    const databaseOf = async (text: string) =>
      await engine.service.invoke("document-bibliographies", {
        command: "get-database",
        payload: { documentPath: note, text },
      });
    assert.equal(await databaseOf(shown.replaceAll("\n", "\r\n")), unsaved);
    const readingsOfShown = readings;
    assert.ok(readingsOfShown > 0);
    assert.equal(await databaseOf(citing("saved.bib")), saved);
    assert.equal(readings, readingsOfShown);
  });

  it("gives the works of the library that the text of the window names", async function () {
    const worksOf = async (text: string): Promise<string[]> =>
      (await engine.bibliographies.worksOf(TextDocument.create(fileUriOf(note), 1, text))).map(
        ({ id }) => id,
      );
    assert.deepEqual(await worksOf(citing("unsaved.bib")), ["unsaved"]);
    assert.deepEqual(await worksOf(citing("absent.bib")), []);
    assert.deepEqual(await worksOf("Text.\n"), []);
  });

  it("has the engine keep the libraries of the last named documents", async function () {
    const synchronize = async (documents: Array<{ documentPath: string; text?: string }>) => {
      await engine.service.invoke("document-bibliographies", {
        command: "synchronize-databases",
        payload: documents,
      });
    };
    await Promise.all([
      synchronize([{ documentPath: note, text: citing("unsaved.bib") }]),
      synchronize([{ documentPath: note }]),
    ]);
    assert.deepEqual(await loaded(), [saved]);
  });

  it("keeps the library of a document beside one whose file is gone", async function () {
    await engine.service.invoke("document-bibliographies", {
      command: "synchronize-databases",
      payload: [{ documentPath: path.join(root, "gone.md") }, { documentPath: note }],
    });
    assert.deepEqual(await loaded(), [saved]);
  });
});
