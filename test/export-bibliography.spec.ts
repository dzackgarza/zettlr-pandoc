/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the bibliography of an export
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     An export cites from the bibliography of the document, as
 *                  the editor does (#198, #336): the files that its front
 *                  matter names, else the bibliography of its Quarto book
 *                  and the main library. One test runs the PDF export through
 *                  the real ~/.pandoc recipe, pdflatex and biber, and reads
 *                  the text of the PDF; the others run the real Pandoc for
 *                  each other format and each way to name a bibliography.
 *
 * END HEADER
 */

import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import AssetsProvider, { BUNDLED_EXPORT_REVEALJS } from "source/app/service-providers/assets";
import {
  type DocumentExportServices,
  exportDocument,
} from "source/app/service-providers/commands/export";
import ConfigProvider from "source/app/service-providers/config";
import type DocumentManager from "source/app/service-providers/documents";
import LogProvider from "source/app/service-providers/log";
import LongRunningTaskProvider from "source/app/service-providers/long-running-tasks";
import { copyExportMathJax } from "../scripts/export-mathjax.js";
import { bootDocumentManager } from "./documents-provider-seam";
import { type BootedWorkspace, bootFsal } from "./fsal-seam";
import { home, userData } from "./headless-electron-harness.cjs";
import { unexpectedStoreWriteFailure } from "./store-write-failure";

const run = promisify(execFile);

/** The identity of the PDF item of the application. */
const PDF = "PDF.yaml";

/** The main library of the settings. */
const MAIN_LIBRARY = [
  "@book{milnor1973,",
  "  author = {Milnor, John and Husemoller, Dale},",
  "  title = {Symmetric Bilinear Forms},",
  "  publisher = {Springer},",
  "  year = {1973}",
  "}",
  "",
].join("\n");

/** The bibliography that the manifest of the book names. */
const BOOK_LIBRARY = [
  "@book{conway1988,",
  "  author = {Conway, John H. and Sloane, Neil J. A.},",
  "  title = {Sphere Packings, Lattices and Groups},",
  "  publisher = {Springer},",
  "  year = {1988}",
  "}",
  "",
].join("\n");

/** The bibliography that the front matter of a note names. */
const NOTE_LIBRARY = [
  "@book{serre1973,",
  "  author = {Serre, Jean-Pierre},",
  "  title = {A Course in Arithmetic},",
  "  publisher = {Springer},",
  "  year = {1973}",
  "}",
  "",
].join("\n");

const MANIFEST = [
  "project:",
  "  type: book",
  "book:",
  "  title: Lattices",
  "  chapters:",
  "    - index.md",
  "    - packings.md",
  "bibliography: book.bib",
  "",
].join("\n");

/** A chapter that cites from the book and from the main library. */
const CHAPTER =
  "# Packings\n\nThe densest packing in dimension eight is known [@conway1988]. Each even form has a signature that 8 divides [@milnor1973].\n";

/** A second bibliography for the front matter of a note. */
const OTHER_LIBRARY = [
  "@book{cassels1978,",
  "  author = {Cassels, John W. S.},",
  "  title = {Rational Quadratic Forms},",
  "  publisher = {Academic Press},",
  "  year = {1978}",
  "}",
  "",
].join("\n");

const SERRE = "A Course in Arithmetic";
const CASSELS = "Rational Quadratic Forms";
const MILNOR = "Symmetric Bilinear Forms";
const CONWAY = "Sphere Packings, Lattices and Groups";

/** The defaults files that the app brings for the formats with a file of their own. */
const FORMATS = [
  "HTML.yaml",
  "LaTeX.yaml",
  "Markdown.yaml",
  "Microsoft Word.yaml",
  "Open Document Text.yaml",
  "Plain Text.yaml",
  "Rich Text Format.yaml",
  "Reveal.js.yaml",
];

/** An error that the export showed. */
interface ErrorMessage {
  title: string;
  message: string;
  contents: string | undefined;
}

describe("Bibliography of an export", function () {
  // A run of pdflatex and biber over one document.
  this.timeout(300_000);

  let root: string;
  let mainLibrary: string;
  let macroHome: string;
  let booted: BootedWorkspace;
  let documents: DocumentManager;
  let assets: AssetsProvider;
  let services: DocumentExportServices;
  let globalLibrary: string | undefined;
  const errorMessages: ErrorMessage[] = [];

  /** The words of a file that an export wrote: the title of each work that it lists. */
  async function wordsOf(file: string): Promise<string> {
    const text = [".docx", ".odt", ".rtf"].includes(path.extname(file))
      ? (await run("pandoc", [file, "-t", "plain", "--wrap=none"])).stdout
      : await readFile(file, "utf8");
    return text.replace(/\s+/gu, " ");
  }

  /**
   * Exports a document with these lines of front matter and a citation of
   * each key, and gives the words of the file.
   */
  async function exported(
    folder: string,
    frontMatter: string[],
    keys: string[],
    item: string,
  ): Promise<string> {
    const file = path.join(folder, "forms.md");
    const head = frontMatter.length === 0 ? [] : ["---", ...frontMatter, "---", ""];
    const cited = keys.map((key) => `The work [@${key}].`);
    await writeFile(file, [...head, "# Forms", "", ...cited, ""].join("\n"));
    errorMessages.length = 0;
    const before = new Set(await readdir(folder));
    await exportDocument(services, { file, item, exportTo: "cwd" });
    assert.deepEqual(errorMessages, []);
    const written = (await readdir(folder)).filter((name) => !before.has(name));
    assert.equal(written.length, 1, `${item} wrote ${written.join()}`);
    const words = await wordsOf(path.join(folder, written[0]));
    await rm(path.join(folder, written[0]));
    return words;
  }

  /** The text of the PDF that an export left in its folder. */
  async function pdfText(pdf: string): Promise<string> {
    const { stdout } = await run("pdftotext", [pdf, "-"]);
    return stdout.replace(/\s+/gu, " ");
  }

  before(async function () {
    // An export reads the templates, the macros and the filters of the
    // Pandoc directory of the home directory.
    macroHome = path.join(home, ".pandoc");
    await cp(path.resolve("test", "fixtures", "pandoc-macros"), macroHome, { recursive: true });
    await cp(path.join(homedir(), ".pandoc", "filters"), path.join(macroHome, "filters"), {
      recursive: true,
    });

    root = await mkdtemp(path.join(tmpdir(), "zettlr-export-bibliography-"));
    mainLibrary = path.join(root, "main.bib");
    await writeFile(mainLibrary, MAIN_LIBRARY);

    // The recipe reads the main library of the author from
    // ZOTERO_GLOBAL_BIB when the export names no bibliography; it is the
    // file of the setting export.cslLibrary.
    globalLibrary = process.env.ZOTERO_GLOBAL_BIB;
    process.env.ZOTERO_GLOBAL_BIB = mainLibrary;

    const book = path.join(root, "book");
    await mkdir(book);
    await writeFile(path.join(book, "_quarto.yml"), MANIFEST);
    await writeFile(path.join(book, "book.bib"), BOOK_LIBRARY);
    await writeFile(path.join(book, "index.md"), "# Preface\n\nA book about lattices.\n");
    await writeFile(path.join(book, "packings.md"), CHAPTER);

    const notes = path.join(root, "notes");
    await mkdir(path.join(notes, "refs"), { recursive: true });
    await writeFile(path.join(notes, "refs", "local.bib"), NOTE_LIBRARY);
    await writeFile(path.join(notes, "other.bib"), OTHER_LIBRARY);

    const mathJax = path.join(root, "mathjax");
    await copyExportMathJax(mathJax);

    await mkdir(path.join(userData, "logs"), { recursive: true });
    // The folder of the defaults files of the author, which the app fills
    // at its start. One of them names a bibliography of its own.
    const defaults = path.join(userData, "defaults");
    await mkdir(defaults, { recursive: true });
    for (const format of FORMATS) {
      await cp(path.resolve("static", "defaults", format), path.join(defaults, format));
    }
    await writeFile(
      path.join(defaults, "With other.yaml"),
      (await readFile(path.join(defaults, "Plain Text.yaml"), "utf8")).replace(
        "bibliography: []",
        `bibliography: ${path.join(notes, "other.bib")}`,
      ),
    );
    await rm(path.join(userData, "documents.yaml"), { force: true });

    const log = new LogProvider();
    const config = new ConfigProvider(
      log,
      [path.resolve("static", "lang")],
      unexpectedStoreWriteFailure,
    );
    config.set("export.autoOpenExportedFiles", false);
    config.set("export.cslStyle", "");
    config.set("export.cslLibrary", mainLibrary);
    assets = new AssetsProvider(log, config, mathJax, BUNDLED_EXPORT_REVEALJS);
    booted = await bootFsal(root);
    documents = await bootDocumentManager([root]);

    services = {
      documents,
      fsal: booted.fsal,
      assets,
      config,
      log,
      lrt: new LongRunningTaskProvider(log),
      workspaceService: booted.service,
      windows: {
        askDir: async () => {
          throw new Error("No export of this spec asks for a folder");
        },
        authorActs: 0,
        authorActedSince: () => false,
        showMessage: async () => {
          throw new Error("No export of this spec offers its result in a message");
        },
        askExportAnyway: async () => {
          throw new Error("No export of this spec has an undefined reference");
        },
        showErrorMessage: (title: string, message: string, contents?: string) => {
          errorMessages.push({ title, message, contents });
        },
      },
    };
  });

  beforeEach(function () {
    errorMessages.length = 0;
  });

  after(async function () {
    if (globalLibrary === undefined) {
      delete process.env.ZOTERO_GLOBAL_BIB;
    } else {
      process.env.ZOTERO_GLOBAL_BIB = globalLibrary;
    }
    await documents.shutdown();
    await booted.shutdown();
    await assets.shutdown();
    await rm(root, { recursive: true });
    await rm(macroHome, { recursive: true });
  });

  it("cites a chapter of a Quarto book from the bibliography of the book", async function () {
    const chapter = path.join(root, "book", "packings.md");
    await exportDocument(services, { file: chapter, item: PDF, exportTo: "cwd" });

    assert.deepEqual(errorMessages, []);
    const text = await pdfText(path.join(root, "book", "packings.pdf"));
    assert.ok(
      text.includes("Conway and Neil J. A. Sloane. Sphere Packings, Lattices and Groups"),
      `the references of the PDF do not hold the entry of the book: ${text}`,
    );
    assert.ok(
      text.includes("Milnor and Dale Husemoller. Symmetric Bilinear Forms"),
      `the references of the PDF do not hold the entry of the main library: ${text}`,
    );
  });

  for (const format of FORMATS) {
    it(`cites from the bibliography that the front matter names: ${format}`, async function () {
      const notes = path.join(root, "notes");
      const words = await exported(notes, ["bibliography: refs/local.bib"], ["serre1973"], format);
      assert.ok(words.includes(SERRE), words);
      assert.ok(!words.includes("serre1973?"), words);
    });
  }

  it("leaves a Markdown document as it is when its Markdown export goes to its folder", async function () {
    const notes = path.join(root, "notes");
    await exported(notes, ["bibliography: refs/local.bib"], ["serre1973"], "Markdown.yaml");
    const source = await readFile(path.join(notes, "forms.md"), "utf8");
    assert.ok(source.includes("The work [@serre1973]."), source);
    await exportDocument(services, {
      file: path.join(notes, "forms.md"),
      item: "Markdown.yaml",
      exportTo: "cwd",
    });
    assert.ok((await readdir(notes)).includes("forms-gfm.md"));
    assert.equal(await readFile(path.join(notes, "forms.md"), "utf8"), source);
    await rm(path.join(notes, "forms-gfm.md"));
  });

  it("cites from each file of a list, and from a file with an absolute path", async function () {
    const notes = path.join(root, "notes");
    const words = await exported(
      notes,
      ["bibliography:", "  - refs/local.bib", `  - ${path.join(notes, "other.bib")}`],
      ["serre1973", "cassels1978"],
      "HTML.yaml",
    );
    assert.ok(words.includes(SERRE) && words.includes(CASSELS), words);
  });

  it("does not know a work of the main library in a document with a bibliography of its own", async function () {
    const words = await exported(
      path.join(root, "notes"),
      ["bibliography: refs/local.bib"],
      ["serre1973", "milnor1973"],
      "HTML.yaml",
    );
    assert.ok(words.includes("milnor1973?") && !words.includes(MILNOR), words);
  });

  it("cites a document without a bibliography from the main library", async function () {
    const words = await exported(path.join(root, "notes"), [], ["milnor1973"], "HTML.yaml");
    assert.ok(words.includes(MILNOR), words);
  });

  it("cites a chapter of a Quarto book from the book and the main library in HTML", async function () {
    const book = path.join(root, "book");
    const words = await exported(book, [], ["conway1988", "milnor1973"], "HTML.yaml");
    assert.ok(words.includes(CONWAY) && words.includes(MILNOR), words);
  });

  it("keeps the bibliography that a defaults file of the author names", async function () {
    const words = await exported(
      path.join(root, "notes"),
      ["bibliography: refs/local.bib"],
      ["serre1973", "cassels1978"],
      "With other.yaml",
    );
    assert.ok(words.includes(SERRE) && words.includes(CASSELS), words);
  });

  it("names a bibliography that is no file, and writes nothing", async function () {
    const file = path.join(root, "notes", "forms.md");
    await writeFile(file, "---\nbibliography: gone.bib\n---\n\nThe work [@serre1973].\n");
    const before = await readdir(path.join(root, "notes"));
    await exportDocument(services, { file, item: "HTML.yaml", exportTo: "cwd" }).catch(
      () => undefined,
    );
    assert.ok(
      errorMessages.some(({ title, message, contents }) =>
        `${title} ${message} ${contents ?? ""}`.includes(path.join(root, "notes", "gone.bib")),
      ),
      JSON.stringify(errorMessages),
    );
    assert.deepEqual(await readdir(path.join(root, "notes")), before);
  });
});
