/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the export of one document
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     An export of a document with unsaved text exports that
 *                  text as the document that it is: in the folder of the
 *                  document, with its figures and its wikilinks. An export
 *                  that cannot use a folder or a citation file that the
 *                  author named is refused with the name. These tests run
 *                  the real export over the real documents provider and the
 *                  real FSAL, with the real pandoc and a recipe runner that
 *                  is a real process.
 *
 * END HEADER
 */

import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import AssetsProvider, {
  BUNDLED_EXPORT_MATHJAX,
  BUNDLED_EXPORT_REVEALJS,
} from "source/app/service-providers/assets";
import {
  type DocumentExportServices,
  exportDocument,
} from "source/app/service-providers/commands/export";
import ConfigProvider from "source/app/service-providers/config";
import type DocumentManager from "source/app/service-providers/documents";
import LogProvider from "source/app/service-providers/log";
import LongRunningTaskProvider from "source/app/service-providers/long-running-tasks";
import {
  createLintHome,
  type LintHome,
  type LintService,
  openLintService,
  removeLintHome,
} from "./document-lint-service";
import { bootDocumentManager } from "./documents-provider-seam";
import { copyFilters } from "./export-item-fixtures";
import { type BootedWorkspace, bootFsal, workspaceServiceOnDisk } from "./fsal-seam";
import { home, notifications, userData } from "./headless-electron-harness.cjs";
import {
  installRecordingJust,
  RECIPE_OUTPUT_WITH_TEX_ERROR,
  RECIPE_OUTPUT_WITH_UNDEFINED_REFERENCE,
  type RecordingJust,
} from "./recording-just";
import { type ShownError, shownErrors } from "./shown-errors";
import { unexpectedStoreWriteFailure } from "./store-write-failure";

/** A document with the LaTeX delimiters of math, which the editor reads as math. */
const BRACKET_MATH = "# Forms\n\nThe form \\(q(x) = x^2\\) has\n\n\\[\n\\Delta = 4\n\\]\n";

const DOCUMENT = [
  "# Lattices",
  "",
  "A lattice is a free abelian group with a bilinear form.",
  "",
  "![The Gram matrix](figures/gram.png)",
  "",
  "## Genus",
  "",
  "Two forms of one genus. See [[Lattices#Genus]].",
  "",
].join("\n");

/** The text that the author typed and did not save. */
const UNSAVED = "An unsaved sentence about unimodular lattices.\n\n";

/** A document that declares a working directory. */
function declaring(workingDirectory: string): string {
  return `---\nzettlr:\n  pandoc_working_dir: ${workingDirectory}\n---\n\n# Declared\n\nA form.\n`;
}

/** The recipe file that a PDF export runs. */
const RECIPE_FILE = path.join(homedir(), ".pandoc", "justfile");

// The identities of the export items of the spec: the PDF item and the
// bundle of the application, two defaults files, and an item of the settings.
const PDF = "PDF.yaml";
const TEXTBUNDLE = "Textbundle.yaml";
const LATEX = "LaTeX.yaml";
const WORD = "Microsoft Word.yaml";
const WORKING_DIRECTORY = "Working directory";

describe("Export of one document", function () {
  let root: string;
  let scripts: string;
  let macroHome: string;
  let document: string;
  let just: RecordingJust;
  let booted: BootedWorkspace;
  let documents: DocumentManager;
  let assets: AssetsProvider;
  let config: ConfigProvider;
  let services: DocumentExportServices;
  const errorMessages: ShownError[] = [];
  /** The undefined references of each question of an export. */
  const asked: string[][] = [];
  let exportAnyway = false;

  /** The author types at the start of a document and does not save. */
  async function typeUnsaved(documentPath: string): Promise<void> {
    const windowId = documents.windowKeys()[0];
    const leafId = documents.leafIds(windowId)[0];
    await documents.getDocument(documentPath);
    assert.equal(await documents.openFile(windowId, leafId, documentPath), true);
    await documents.applyWorkspaceTextEdits([
      { documentPath, range: { from: 0, to: 0 }, insert: UNSAVED },
    ]);
    assert.equal(documents.isModified(documentPath), true);
  }

  /** The text of each message, in one string. */
  function shownText(): string {
    return errorMessages.map((shown) => `${shown.message}\n${shown.contents}`).join("\n");
  }

  before(async function () {
    just = await installRecordingJust();
    scripts = await mkdtemp(path.join(tmpdir(), "zettlr-export-document-commands-"));

    // An export reads the macro tree and its MathJax projection from the
    // home directory.
    macroHome = path.join(home, ".pandoc");
    await cp(path.resolve("test", "fixtures", "pandoc-macros"), macroHome, { recursive: true });
    // A Pandoc export runs filters of pandoc-config, which read tables beside
    // them.
    await cp(path.join(homedir(), ".pandoc", "filters"), path.join(macroHome, "filters"), {
      recursive: true,
    });

    // The export profiles of the author.
    const defaults = path.join(userData, "defaults");
    await mkdir(defaults, { recursive: true });
    await copyFile(
      path.resolve("static", "defaults", "LaTeX.yaml"),
      path.join(defaults, "LaTeX.yaml"),
    );
    await copyFile(
      path.resolve("static", "defaults", "Microsoft Word.yaml"),
      path.join(defaults, "Microsoft Word.yaml"),
    );

    await copyFilters(userData);

    // An export script that writes its working directory to its output.
    const script = path.join(scripts, "working-directory.sh");
    await writeFile(script, '#!/bin/sh\npwd > "$2"\n');
    await chmod(script, 0o755);

    const log = new LogProvider();
    config = new ConfigProvider(log, [path.resolve("static", "lang")], unexpectedStoreWriteFailure);
    // The open of an exported file is proved in the assembled app.
    config.set("export.autoOpenExportedFiles", false);
    config.set("export.items", [
      { name: WORKING_DIRECTORY, base: LATEX, command: script, extension: "txt" },
    ]);
    assets = new AssetsProvider(log, config, BUNDLED_EXPORT_MATHJAX, BUNDLED_EXPORT_REVEALJS);
  });

  beforeEach(async function () {
    errorMessages.length = 0;
    await just.forget();
    config.set("export.cslStyle", "");
    config.set("export.cslLibrary", "");
    config.set("zkn.linkFormat", "link|title");

    root = await mkdtemp(path.join(tmpdir(), "zettlr-export-document-"));
    document = path.join(root, "Lattices.md");
    await writeFile(document, DOCUMENT);
    await mkdir(path.join(root, "figures"));
    await writeFile(path.join(root, "figures", "gram.png"), "the bytes of a figure");
    await mkdir(path.join(root, "sections"));
    await writeFile(path.join(root, "Sections.md"), declaring("sections"));
    await writeFile(path.join(root, "Absent.md"), declaring("no-such-folder"));

    await mkdir(path.join(userData, "logs"), { recursive: true });
    await rm(path.join(userData, "documents.yaml"), { force: true });
    booted = await bootFsal(root);
    documents = await bootDocumentManager([root]);

    const log = new LogProvider();
    services = {
      documents,
      fsal: booted.fsal,
      assets,
      config,
      log,
      lrt: new LongRunningTaskProvider(log),
      workspaceService: workspaceServiceOnDisk(
        () => [root],
        (indexConfig) => {
          indexConfig.set("zkn.linkFormat", config.get().zkn.linkFormat);
        },
      ),
      windows: {
        askDir: async () => {
          throw new Error("No export of this spec asks for a folder");
        },
        authorActs: 0,
        authorActedSince: () => false,
        showMessage: async () => {
          throw new Error("No export of this spec offers its result in a message");
        },
        askExportAnyway: async (references: string[]) => {
          asked.push(references);
          return exportAnyway;
        },
        ...shownErrors(errorMessages),
      },
    };
  });

  afterEach(async function () {
    await documents.shutdown();
    await booted.shutdown();
    await rm(root, { recursive: true });
  });

  after(async function () {
    await assets.shutdown();
    await just.remove();
    await rm(scripts, { recursive: true });
    await rm(macroHome, { recursive: true });
  });

  describe("with unsaved text", function () {
    beforeEach(async function () {
      await typeUnsaved(document);
    });

    it("puts the unsaved text and the figures of the document into a textbundle", async function () {
      await exportDocument(services, { file: document, item: TEXTBUNDLE, exportTo: "cwd" });

      assert.deepEqual(errorMessages, []);
      const bundle = path.join(root, "Lattices.textbundle");
      const text = await readFile(path.join(bundle, "text.md"), "utf8");
      assert.equal(text.startsWith(UNSAVED), true, "the bundle has the text on disk");
      assert.equal(
        await readFile(path.join(bundle, "assets", "gram.png"), "utf8"),
        "the bytes of a figure",
      );
      assert.equal(text.includes("](assets/gram.png)"), true);
    });

    it("runs the PDF recipe on the unsaved text in the folder of the document", async function () {
      await exportDocument(services, { file: document, item: PDF, exportTo: "cwd" });

      assert.deepEqual(errorMessages, []);
      assert.equal((await just.onlyRun()).cwd, root);
      assert.equal(await just.inputText(), `${UNSAVED}${DOCUMENT}`);
      assert.equal(existsSync(path.join(root, "Lattices.pdf")), true);
    });

    it("resolves a wikilink of the unsaved text to the document", async function () {
      await exportDocument(services, { file: document, item: PDF, exportTo: "cwd" });

      assert.deepEqual(JSON.parse(await just.wikilinkMap()), {
        inputs: [{ headings: 2 }],
        links: { "Lattices#Genus": { input: 0, heading: 1 } },
      });
    });
  });

  it("leaves no file in the temporary directory after an export of unsaved text", async function () {
    // A name that no other export of this spec has.
    const notes = path.join(root, "Notes.md");
    await writeFile(notes, DOCUMENT);
    await typeUnsaved(notes);
    // The export gets a temporary directory of its own. The directory of the
    // run also holds the files of each spec file that runs at the same time.
    const temporaryDirectoryOfRun = tmpdir();
    const temporaryDirectoryOfExport = await mkdtemp(
      path.join(temporaryDirectoryOfRun, "zettlr-export-own-tmp-"),
    );
    process.env.TMPDIR = temporaryDirectoryOfExport;
    try {
      await exportDocument(services, { file: notes, item: PDF, exportTo: "cwd" });
    } finally {
      process.env.TMPDIR = temporaryDirectoryOfRun;
    }

    assert.deepEqual(errorMessages, []);
    // The services of this spec start a thread, whose TypeScript loader (tsx)
    // makes a directory of its own there. The app has no such loader.
    const left = await readdir(temporaryDirectoryOfExport);
    assert.deepEqual(
      left.filter((name) => !/^tsx-\d+$/u.test(name)),
      [],
    );
  });

  it("leaves no file in the temporary directory after an export with Pandoc and a command", async function () {
    const temporaryDirectoryOfRun = tmpdir();
    const own = await mkdtemp(path.join(temporaryDirectoryOfRun, "zettlr-export-own-tmp-"));
    process.env.TMPDIR = own;
    try {
      await exportDocument(services, { file: document, item: WORD, exportTo: "cwd" });
      await exportDocument(services, { file: document, item: WORKING_DIRECTORY, exportTo: "cwd" });
    } finally {
      process.env.TMPDIR = temporaryDirectoryOfRun;
    }

    assert.deepEqual(errorMessages, []);
    assert.deepEqual(
      (await readdir(own)).filter((name) => !/^tsx-\d+$/u.test(name)),
      [],
    );
  });

  it("gives the PDF recipe the name of a document whose text is on disk", async function () {
    await exportDocument(services, { file: document, item: PDF, exportTo: "cwd" });

    assert.deepEqual(errorMessages, []);
    assert.deepEqual(await just.onlyRun(), {
      cwd: root,
      argv: ["--justfile", RECIPE_FILE, "compile-pandoc", "Lattices.md", "Lattices"],
    });
  });

  it("tells the author where a PDF without a fault is", async function () {
    notifications.shown.length = 0;

    await exportDocument(services, { file: document, item: PDF, exportTo: "cwd" });

    assert.deepEqual(errorMessages, []);
    assert.equal(notifications.shown.length, 1, "one notification of the export");
    assert.equal(notifications.shown[0].body, `Exported to ${path.join(root, "Lattices.pdf")}`);
  });

  it("gives the cause of a recipe that wrote no PDF, the error of TeX first", async function () {
    await just.fail(
      "! Undefined control sequence.\nl.9 \\nothing\n! Undefined control sequence.\nl.9 \\nothing\n",
      "latexmk failed to produce output.pdf\n",
    );

    await exportDocument(services, { file: document, item: PDF, exportTo: "cwd" });

    assert.deepEqual(errorMessages, [
      {
        title: "Export failed",
        message: "The export of Lattices.md wrote no file.",
        contents:
          "Undefined control sequence. l.9 \\nothing\n\nlatexmk failed to produce output.pdf",
        staysFor: document,
      },
    ]);
  });

  it("leads from an error to its line in the document, until the next export of the document", async function () {
    const broken = path.join(root, "Broken.md");
    await writeFile(broken, "# Genus\n\nThe form $\\nothing$ is even.\n");
    await just.fail("! Undefined control sequence.\nl.9 The form \\(\\nothing\n", "");

    await exportDocument(services, { file: broken, item: PDF, exportTo: "cwd" });
    assert.deepEqual(
      errorMessages.map(({ contents, staysFor }) => [contents, staysFor]),
      [["Broken.md:3: Undefined control sequence. The form \\(\\nothing", broken]],
    );

    await just.forget();
    await exportDocument(services, { file: broken, item: PDF, exportTo: "cwd" });
    assert.deepEqual(errorMessages, []);
  });

  describe("with a reference that has no target", function () {
    const undefinedReference = "Forms are in @thm:genus.\n";
    let lintHome: LintHome;
    let lint: LintService;
    let notes: string;
    let onDisk: DocumentExportServices["workspaceService"];

    beforeEach(async function () {
      asked.length = 0;
      notifications.shown.length = 0;
      lintHome = await createLintHome();
      lint = await openLintService(lintHome);
      notes = path.join(root, "Undefined.md");
      await writeFile(notes, undefinedReference);
      onDisk = services.workspaceService;
      services.workspaceService = {
        invoke: async (channel, ...request) =>
          channel === "document-lint"
            ? await lint.client.invoke(channel, ...request)
            : await onDisk.invoke(channel, ...request),
      };
    });

    afterEach(async function () {
      services.workspaceService = onDisk;
      await lint.close();
      await removeLintHome(lintHome);
    });

    it("names it before the export runs, and runs nothing when the author cancels", async function () {
      await lint.index(notes);
      await lint.current(notes);
      exportAnyway = false;
      await exportDocument(services, { file: notes, item: PDF, exportTo: "cwd" });

      assert.deepEqual(asked, [["Undefined.md:1: Undefined reference `@thm:genus`."]]);
      assert.deepEqual(await just.runs(), []);
      assert.deepEqual(errorMessages, []);
    });

    it("exports at once a text that has no lint yet, and names what the recipe found", async function () {
      await just.print(RECIPE_OUTPUT_WITH_UNDEFINED_REFERENCE);
      await exportDocument(services, { file: notes, item: PDF, exportTo: "cwd" });

      assert.deepEqual(asked, []);
      assert.deepEqual(
        errorMessages.map(({ title, contents }) => [title, contents]),
        [["The PDF has undefined references", "Reference `thm:genus'"]],
      );
    });

    it("exports all the same on request, and does not repeat what the author knows", async function () {
      await lint.index(notes);
      await lint.current(notes);
      exportAnyway = true;
      await just.print(RECIPE_OUTPUT_WITH_UNDEFINED_REFERENCE);
      await exportDocument(services, { file: notes, item: PDF, exportTo: "cwd" });

      assert.equal(existsSync(path.join(root, "Undefined.pdf")), true);
      assert.deepEqual(errorMessages, []);
      assert.equal(notifications.shown.length, 1);
    });
  });

  it("names a reference that only TeX found, beside the place of the PDF", async function () {
    notifications.shown.length = 0;
    await just.print(RECIPE_OUTPUT_WITH_UNDEFINED_REFERENCE);
    await exportDocument(services, { file: document, item: PDF, exportTo: "cwd" });

    assert.deepEqual(errorMessages, [
      {
        title: "The PDF has undefined references",
        message: `The export wrote ${path.join(root, "Lattices.pdf")}. It shows the key of each reference that has no target.`,
        contents: "Reference `thm:genus'",
        staysFor: document,
      },
    ]);
    assert.deepEqual(notifications.shown, []);
  });

  it("shows the TeX errors of a PDF that the recipe still wrote (#47)", async function () {
    notifications.shown.length = 0;
    await just.print(RECIPE_OUTPUT_WITH_TEX_ERROR);

    await exportDocument(services, { file: document, item: PDF, exportTo: "cwd" });

    assert.equal(existsSync(path.join(root, "Lattices.pdf")), true, "the export wrote the PDF");
    assert.deepEqual(errorMessages, [
      {
        title: "The PDF has TeX errors",
        message: `The export wrote ${path.join(root, "Lattices.pdf")}. TeX reported errors, so the PDF can lack text. A number after "l." is a line of the TeX file that the recipe built.`,
        // latexmk ran TeX two times; the error is shown one time.
        contents: "Undefined control sequence. l.117 \\undefinedmacro",
        staysFor: document,
      },
    ]);
    assert.deepEqual(notifications.shown, [], "no message says that the export has no fault");
  });

  it("reads a declared working directory from the folder of the document", async function () {
    await exportDocument(services, {
      file: path.join(root, "Sections.md"),
      item: WORKING_DIRECTORY,
      exportTo: "cwd",
    });

    assert.deepEqual(errorMessages, []);
    assert.equal(
      await readFile(path.join(root, "Sections.txt"), "utf8"),
      `${path.join(root, "sections")}\n`,
    );
  });

  it("refuses an export whose declared working directory is absent", async function () {
    await exportDocument(services, {
      file: path.join(root, "Absent.md"),
      item: PDF,
      exportTo: "cwd",
    });

    assert.equal(errorMessages.length, 1, "one refused export gives one message");
    assert.equal(shownText().includes(path.join(root, "no-such-folder")), true);
    assert.deepEqual(await just.runs(), []);
  });

  it("refuses an export when the citation style of the settings is no file", async function () {
    const style = path.join(root, "no-such-style.csl");
    config.set("export.cslStyle", style);

    await exportDocument(services, { file: document, item: LATEX, exportTo: "cwd" });

    assert.equal(errorMessages.length, 1, "one refused export gives one message");
    assert.equal(shownText().includes(style), true);
    assert.equal(existsSync(path.join(root, "Lattices.tex")), false);
  });

  it("refuses an export when the citation library of the settings is no file", async function () {
    const library = path.join(root, "no-such-library.bib");
    config.set("export.cslLibrary", library);

    await exportDocument(services, { file: document, item: LATEX, exportTo: "cwd" });

    assert.equal(errorMessages.length, 1, "one refused export gives one message");
    assert.equal(shownText().includes(library), true);
    assert.equal(existsSync(path.join(root, "Lattices.tex")), false);
  });

  it("exports the LaTeX delimiters of math as math to LaTeX", async function () {
    const forms = path.join(root, "Forms.md");
    await writeFile(forms, BRACKET_MATH);

    await exportDocument(services, { file: forms, item: LATEX, exportTo: "cwd" });

    assert.deepEqual(errorMessages, []);
    const tex = await readFile(path.join(root, "Forms.tex"), "utf8");
    assert.equal(tex.includes("\nThe form \\(q(x) = x^2\\) has\n"), true, "inline math");
    // Pandoc writes display math with the line breaks of its source.
    assert.equal(tex.includes("\n\\[\n\\Delta = 4\n\\]\n"), true, "display math");
  });

  it("exports a macro to LaTeX with the template of ~/.pandoc, whose style defines the macro", async function () {
    const adeles = path.join(root, "Adeles.md");
    await writeFile(adeles, "# Adeles\n\nThe ring $\\AA$ of adeles.\n");

    await exportDocument(services, { file: adeles, item: LATEX, exportTo: "cwd" });

    assert.deepEqual(errorMessages, []);
    // The template of ~/.pandoc loads the macro style of that directory, as
    // the PDF recipe does. TeX finds the style where the author's TeX finds
    // it: in the styles of ~/.pandoc.
    execFileSync("pdflatex", ["-interaction=nonstopmode", "-halt-on-error", "Adeles.tex"], {
      cwd: root,
      env: { ...process.env, TEXINPUTS: `${path.join(macroHome, "styles")}//:` },
    });
    const text = execFileSync("pdftotext", [path.join(root, "Adeles.pdf"), "-"], {
      encoding: "utf8",
    });
    // The macro tree makes \AA a bold A; the command of LaTeX is the letter Å.
    assert.equal(text.includes("The ring A of adeles."), true, text);
  });

  it("exports a wikilink to LaTeX as a link to the heading that the editor resolves", async function () {
    await exportDocument(services, { file: document, item: LATEX, exportTo: "cwd" });

    assert.deepEqual(errorMessages, []);
    const tex = await readFile(path.join(root, "Lattices.tex"), "utf8");
    assert.equal(tex.includes("See \\hyperref[genus]{Lattices\\#Genus}."), true, tex);
  });

  it("exports a wikilink of the format title|link to LaTeX as a link to its heading", async function () {
    config.set("zkn.linkFormat", "title|link");
    const local = path.join(root, "Local.md");
    await writeFile(
      local,
      "# Local\n\n## Local genus\n\nSee [[the local genus|Local#Local genus]].\n",
    );

    await exportDocument(services, { file: local, item: LATEX, exportTo: "cwd" });

    assert.deepEqual(errorMessages, []);
    const tex = await readFile(path.join(root, "Local.tex"), "utf8");
    assert.equal(tex.includes("See \\hyperref[local-genus]{the local genus}."), true, tex);
  });

  it("exports a wikilink to a document outside the export to LaTeX as its label", async function () {
    const genera = path.join(root, "Genera.md");
    await writeFile(genera, "# Genera\n\nThe genus of a form: [[Lattices#Genus]].\n");

    await exportDocument(services, { file: genera, item: LATEX, exportTo: "cwd" });

    assert.deepEqual(errorMessages, []);
    const tex = await readFile(path.join(root, "Genera.tex"), "utf8");
    assert.equal(tex.includes("The genus of a form: Lattices\\#Genus."), true, tex);
  });

  it("exports the LaTeX delimiters of math as math to Word", async function () {
    const forms = path.join(root, "Forms.md");
    await writeFile(forms, BRACKET_MATH);

    await exportDocument(services, { file: forms, item: WORD, exportTo: "cwd" });

    assert.deepEqual(errorMessages, []);
    const xml = execFileSync("unzip", ["-p", path.join(root, "Forms.docx"), "word/document.xml"], {
      encoding: "utf8",
    });
    // Word math is Office Math: one inline and one display formula.
    assert.equal(xml.match(/<m:oMath>/g)?.length, 2);
    assert.equal(xml.match(/<m:oMathPara>/g)?.length, 1);
  });

  it("writes each of two exports that run at the same time", async function () {
    const forms = path.join(root, "Forms.md");
    await writeFile(forms, BRACKET_MATH);

    await Promise.all([
      exportDocument(services, { file: forms, item: WORD, exportTo: "cwd" }),
      exportDocument(services, { file: document, item: LATEX, exportTo: "cwd" }),
    ]);

    assert.deepEqual(errorMessages, []);
    assert.equal(existsSync(path.join(root, "Forms.docx")), true);
    const tex = await readFile(path.join(root, "Lattices.tex"), "utf8");
    assert.equal(tex.includes("free abelian group"), true, tex);
  });

  it("exports a macro of the macro tree to Word as its expansion", async function () {
    const reals = path.join(root, "Reals.md");
    await writeFile(reals, "# Reals\n\nThe line \\(\\RR\\).\n");

    await exportDocument(services, { file: reals, item: WORD, exportTo: "cwd" });

    assert.deepEqual(errorMessages, []);
    const xml = execFileSync("unzip", ["-p", path.join(root, "Reals.docx"), "word/document.xml"], {
      encoding: "utf8",
    });
    // \RR of the macro tree is \mathbb{R}: the formula is the letter R in
    // the double-struck script of Office Math, and the document holds no
    // definition and no macro.
    assert.ok(
      xml.includes(
        '<m:oMath><m:r><m:rPr><m:scr m:val="double-struck" /><m:sty m:val="p" /></m:rPr><m:t>R</m:t></m:r></m:oMath>',
      ),
      xml,
    );
    assert.ok(!xml.includes("newcommand") && !xml.includes("RR"), xml);
  });
});
