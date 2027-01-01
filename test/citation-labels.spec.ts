/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The alphabetic labels of cited works
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The PDF prints the labels of biblatex, with the options of
 *                  styles/dzg-biblatex.sty in ~/.pandoc. The editor and an
 *                  export print the same ones with a citation style that has
 *                  labels. The expected labels come from a LaTeX document that
 *                  cites the works.
 *
 * END HEADER
 */

// Installs process-wide test doubles; it must load before the modules that read them.
import "./headless-electron-harness.cjs";
import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileUriOf } from "@common/language-server/file-uri";
import { writeDefaults } from "source/app/service-providers/commands/exporter/index";
import { TextDocument } from "source/workspace-service/language-server/text-document";
import { CitationSettings, CitationsUnderTest } from "./citations-seam";

const PANDOC_DIRECTORY = path.join(homedir(), ".pandoc");
const run = promisify(execFile);

const LIBRARY = path.resolve("test", "fixtures", "citation-labels.bib");

const LABEL_STYLE = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0">
  <info>
    <title>Labels</title>
    <id>https://example.invalid/styles/labels</id>
    <updated>2027-01-01T00:00:00+00:00</updated>
    <category citation-format="label"/>
  </info>
  <citation><layout prefix="[" suffix="]" delimiter=", "><text variable="citation-label"/></layout></citation>
  <bibliography>
    <sort><key variable="citation-label"/></sort>
    <layout><text variable="citation-label" prefix="[" suffix="] "/><text variable="title"/></layout>
  </bibliography>
</style>`;

/** The label that LaTeX prints for each work in a document that cites them. */
async function labelsOfThePdf(directory: string, keys: string[]): Promise<Record<string, string>> {
  await mkdir(directory);
  await writeFile(
    path.join(directory, "cited.tex"),
    [
      "\\documentclass{article}",
      "\\usepackage[T1]{fontenc}",
      "\\usepackage{dzg-biblatex}",
      `\\addbibresource{${LIBRARY}}`,
      "\\begin{document}",
      ...keys.map((key) => `\\cite{${key}}\\par`),
      "\\end{document}",
    ].join("\n"),
  );
  const styles = path.join(PANDOC_DIRECTORY, "styles");
  await run("latexmk", ["-norc", "-pdf", "-interaction=nonstopmode", "cited.tex"], {
    cwd: directory,
    env: { ...process.env, TEXINPUTS: `${styles}:` },
  });
  const { stdout } = await run("pdftotext", ["cited.pdf", "-"], { cwd: directory });
  const printed = [...stdout.matchAll(/\[(.*?)\]/g)].map(([, label]) => label);
  return Object.fromEntries(keys.map((key, index) => [key, printed[index]]));
}

describe("The alphabetic labels of cited works", function () {
  let directory: string;
  let stylePath: string;
  let note: string;
  let labels: Record<string, string>;
  let keys: string[];
  let engine: CitationsUnderTest;

  const citing = (cited: string[]): string =>
    `---\nbibliography: ${LIBRARY}\n---\n\n${cited.map((key) => `[@${key}]`).join("\n\n")}\n`;

  before(async function () {
    directory = await mkdtemp(path.join(tmpdir(), "zettlr-citation-labels-"));
    stylePath = path.join(directory, "labels.csl");
    note = path.join(directory, "note.md");
    await writeFile(stylePath, LABEL_STYLE);
    keys = [...(await readFile(LIBRARY, "utf8")).matchAll(/^@\w+\{([^,\s]+),/gm)].map(
      ([, key]) => key,
    );
    labels = await labelsOfThePdf(path.join(directory, "latex"), keys);
    await writeFile(note, citing(keys));
    engine = new CitationsUnderTest(new CitationSettings({ cslLibrary: "", cslStyle: stylePath }), {
      home: homedir(),
    });
    await engine.citations.boot();
    await engine.citations.synchronizeDatabases([LIBRARY]);
  });

  after(async function () {
    await engine.shutdown();
    await rm(directory, { recursive: true });
  });

  /** What the editor draws for a citation of each key in a document with this text. */
  async function drawn(cited: string[]): Promise<Record<string, string | undefined>> {
    const { database, labels: answered } = await engine.service.invoke("document-bibliographies", {
      command: "get-citations",
      payload: { documentPath: note, text: citing(cited) },
    });
    const workLabels = new Map(answered);
    const texts = await Promise.all(
      cited.map(
        async (id) =>
          await engine.service.invoke("citeproc-provider", {
            command: "get-citation",
            payload: {
              database,
              citations: [{ id, workLabel: workLabels.get(id) }],
              composite: false,
            },
          }),
      ),
    );
    return Object.fromEntries(cited.map((id, index) => [id, texts[index]]));
  }

  it("are those of the PDF in the editor", async function () {
    assert.deepEqual(
      await drawn(keys),
      Object.fromEntries(keys.map((key) => [key, `[${labels[key]}]`])),
    );
  });

  it("follow LaTeX after each change of the cited works", async function () {
    const few = keys.slice(0, 12);
    const pdf = await labelsOfThePdf(path.join(directory, "latex-few"), few);
    assert.deepEqual(
      await drawn(few),
      Object.fromEntries(few.map((key) => [key, `[${pdf[key]}]`])),
    );
  });

  it("have a letter only beside another cited work with the same label", async function () {
    assert.equal(labels.d1, "Dup10d");
    assert.deepEqual(await drawn(["d1"]), { d1: "[Dup10]" });
    assert.deepEqual(await drawn(["d1", "d6"]), { d1: "[Dup10b]", d6: "[Dup10a]" });
  });

  it("are the last ones of the document while LaTeX makes them again", async function () {
    const document = TextDocument.create(fileUriOf(note), 1, citing(["d1", "d6"]));
    const added = TextDocument.create(fileUriOf(note), 2, citing(["d1", "d6", "s1"]));
    const last = new Map([
      ["d1", "Dup10b"],
      ["d6", "Dup10a"],
    ]);
    await drawn(["d1", "d6"]);
    assert.deepEqual(await engine.bibliographies.labelsOf(document), last);
    engine.citations.labels.clear();
    assert.deepEqual(await engine.bibliographies.labelsOf(document), last);
    assert.equal(await engine.bibliographies.labelsOf(added), undefined);
  });

  it("are the same in the bibliography, whose order follows them", async function () {
    const bibliography = await engine.service.invoke("citeproc-provider", {
      command: "get-bibliography",
      payload: { database: LIBRARY, citations: ["d1", "s1", "d6"] },
    });
    assert.deepEqual(
      bibliography?.[1].map((entry) => /\[(.*?)\]/.exec(entry)?.[1]),
      ["Dup10a", "Dup10b", "SGA1"],
    );
  });

  it("are the same in an HTML export", async function () {
    const output = path.join(directory, "note.html");
    const defaults = await writeDefaults(
      { reader: "markdown", writer: "html", filters: [{ type: "citeproc" }] },
      { "input-files": [note], "output-file": output },
      {
        export: {
          cslStyle: stylePath,
          stripTags: false,
          internalLinks: "no",
          enforceMarkSupport: false,
          htmlTemplate: "",
          latexTemplate: "",
        },
        zkn: { linkFormat: "link|title" },
      },
      [],
      [],
      directory,
      {
        mathJaxDirectory: path.join(directory, "unused-mathjax"),
        pandocDirectory: PANDOC_DIRECTORY,
      },
      path.join(directory, "unused-revealjs"),
    );
    await run("pandoc", ["--defaults", defaults]);
    const html = await readFile(output, "utf8");
    const printed = [...html.matchAll(/data-cites="(.*?)">\s*(.*?)<\/span>/gs)].map(
      ([, key, text]) => [key, text.replace(/<[^>]*>/g, "")],
    );
    assert.deepEqual(Object.fromEntries(printed), await drawn(keys));
  });
});
