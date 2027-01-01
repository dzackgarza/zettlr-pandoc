/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Specs of the missing references in LaTeX files
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A reference in a LaTeX file finds the label in any file of
 *                  its LaTeX document: the main file and what it includes. One
 *                  that finds none is marked, once every file is read that can
 *                  have the label.
 *
 * END HEADER
 */

import { pathOfFileUri } from "@common/language-server/file-uri";
import { deepEqual, equal, ok, rejects } from "assert/strict";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { setTimeout as sleep } from "timers/promises";
import {
  createLintHome,
  type LintHome,
  type LintService,
  openLintService,
  removeLintHome,
} from "./document-lint-service";

const MAIN = "\\documentclass{article}\n\\begin{document}\n";

describe("The references in a LaTeX file", function () {
  this.timeout(120_000);

  let at: LintHome;
  let service: LintService;

  /** The keys that the editor of a file marks. */
  async function marked(file: string, text: string): Promise<string[]> {
    const shown = await service.edit(path.join(at.workspace, file), text);
    return keys(shown, text);
  }

  function keys(shown: Awaited<ReturnType<LintService["edit"]>>, text: string): string[] {
    ok(shown !== undefined, "the editor has an answer about its text");
    return shown.map(({ source, from, to }) => {
      equal(source, "Flowmark (reference/missing-workspace-definition)");
      return text.slice(from, to);
    });
  }

  async function write(files: Record<string, string>): Promise<void> {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(at.workspace, name)), { recursive: true });
      await service.write(name, text);
    }
  }

  async function until(holds: () => boolean): Promise<void> {
    while (!holds()) {
      await sleep(20);
    }
  }

  beforeEach(async function () {
    at = await createLintHome();
    service = await openLintService(at, []);
  });

  afterEach(async function () {
    await service.close();
    await removeLintHome(at);
  });

  it("find a label in each file of the document, and in no other document", async function () {
    const intro = "By \\cref{thm:later,thm:other}, \\eqref{first} and \\ref{nowhere}.\n";
    await write({
      "paper/main.tex": `${MAIN}\\input{parts/intro}\\include{parts/proofs}\\label{first}\n`,
      "paper/parts/intro.tex": intro,
      "paper/parts/proofs.tex": "\\input{parts/last.tex}\n",
      "paper/parts/last.tex": "\\begin{theorem}\\label{thm:later}\\end{theorem}\n",
      "other.tex": `${MAIN}\\label{thm:other}\n`,
      "note.md": "::: {.theorem #thm:other}\nIt holds.\n:::\n",
    });
    deepEqual(await marked("paper/parts/intro.tex", intro), ["thm:other", "nowhere"]);
  });

  it("find the labels of the main file that a part names, and those of an external document", async function () {
    const part =
      "\\documentclass[../main]{subfiles}\n\\ref{here} \\ref{E-there} \\ref{there} \\ref{top}\n";
    await write({
      "main.tex": `${MAIN}\\externaldocument[E-]{sup}\\label{top}\\subfile{parts/one}\n`,
      "sup.tex": `${MAIN}\\input{more}\n`,
      "more.tex": "\\label{there}\n",
      "parts/one.tex": part,
    });
    deepEqual(await marked("parts/one.tex", part), ["here", "there"]);
  });

  it("are not judged where only LaTeX knows the files of the document", async function () {
    const style = "\\newcommand{\\main}{\\cref{thm:main}}\n";
    const macro = `${MAIN}\\input{\\jobname-body}\\ref{somewhere}\n`;
    const part = "See \\cref{thm:main}.\n";
    await write({ "macros.sty": style, "paper.tex": macro, "part.tex": part });
    deepEqual(await marked("macros.sty", style), []);
    deepEqual(await marked("paper.tex", macro), []);
    deepEqual(await marked("part.tex", part), []);
  });

  it("find a label that a macro makes", async function () {
    const text = `${MAIN}\\newcommand{\\eqn}[2]{\\label{eq:#1}#2}\\eqn{a}{x}\\ref{eq:a}\\ref{sec:a}\n`;
    await write({ "main.tex": text });
    deepEqual(await marked("main.tex", text), ["sec:a"]);
  });

  it("find a label in an included file outside of the workspace, and follow that file", async function () {
    const text = `${MAIN}\\input{../shared}\\ref{far}\\ref{farther}\n`;
    const shared = path.join(at.root, "shared.tex");
    await writeFile(shared, "\\label{far}\n");
    await write({ "main.tex": text });
    deepEqual(await marked("main.tex", text), ["farther"]);
    await writeFile(shared, "\\label{far}\\label{farther}\n");
    await until(() => service.refreshes.length > 0);
    const main = path.join(at.workspace, "main.tex");
    deepEqual(keys(await service.shown(main), text), []);
  });

  it("are called missing only after all files are read", async function () {
    const text = `${MAIN}\\input{part}\\ref{late}\\ref{never}\n`;
    service.reading = true;
    await write({ "main.tex": text });
    deepEqual(await marked("main.tex", text), []);
    await write({ "part.tex": "\\label{late}\n" });
    service.reading = false;
    service.lint.workspaceIndexed();
    await until(() => service.refreshes.length > 0);
    deepEqual(keys(await service.shown(path.join(at.workspace, "main.tex")), text), ["never"]);
  });

  it("follow the unsaved text of another file of the document", async function () {
    const main = `${MAIN}\\input{part}\\ref{new}\n`;
    const mainPath = path.join(at.workspace, "main.tex");
    await write({ "main.tex": main, "part.tex": "" });
    deepEqual(await marked("main.tex", main), ["new"]);
    await marked("part.tex", "\n");
    deepEqual(service.refreshes, []);
    await marked("part.tex", "\\label{new}\n");
    await until(() => service.refreshes.includes(mainPath));
    deepEqual(keys(await service.shown(mainPath), main), []);
  });

  it("are in the Problems view while the file is open", async function () {
    const text = `${MAIN}\\ref{nowhere}\n`;
    const main = path.join(at.workspace, "main.tex");
    await write({ "main.tex": text });
    await marked("main.tex", text);
    const problems = new Map<string, { count: number; state: string | undefined }>();
    const closing = new AbortController();
    const end = service.problems(({ items }) => {
      for (const { uri, items: found, lint } of items) {
        problems.set(pathOfFileUri(uri), { count: found.length, state: lint?.state });
      }
    }, closing.signal);
    end.catch(() => {});
    await until(() => problems.get(main)?.state === "current");
    equal(problems.get(main)?.count, 1);
    service.closeEditor(main);
    await until(() => problems.get(main)?.count === 0);
    closing.abort(new Error("The view closed"));
    await rejects(end, /The view closed/);
  });
});
