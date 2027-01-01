/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Specs of the reader of labels and references in TeX
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Which labels, references and files a LaTeX file names, and
 *                  which files are one LaTeX document.
 *
 * END HEADER
 */

import {
  latexReferences,
  texReferenceSnapshot,
  texReferencesIn,
} from "@dzack/pandoc-editor/references/tex-references";
import { deepEqual, equal } from "assert/strict";
import { LatexDocuments } from "source/workspace-service/references/latex-documents";

const latexOf = (source: string) => texReferencesIn(source).latex;

function referencesOf(source: string): string[] {
  return latexReferences(texReferenceSnapshot("/paper.tex", source))
    .toSorted((a, b) => a.range.from - b.range.from)
    .map(({ key, range }) => {
      equal(source.slice(range.from, range.to), key);
      return key;
    });
}

describe("The reader of a LaTeX file", function () {
  it("reads each form of a label", function () {
    const { labels } = latexOf(
      [
        "\\label{thm:a} \\label{no family} \\linelabel{line} \\zlabel{z}",
        "\\begin{frame}[label=intro] \\begin{lstlisting}[language=C,label={lst:a}]",
        "\\label{verbatim}",
        "\\end{lstlisting}",
        "% \\label{comment}",
        "\\begin{enumerate}[label=(\\roman*)] \\begin{enumerate}[label={\\alph*.}]",
      ].join("\n"),
    );
    deepEqual(labels, ["thm:a", "no family", "line", "z", "intro", "lst:a"]);
  });

  it("splits a list of keys only after a command that takes a list", function () {
    deepEqual(
      referencesOf("\\cref{a,thm:b} \\ref{thm:open, compact} \\eqref{x} \\crefrange{p}{q}"),
      ["a", "thm:b", "thm:open, compact", "x", "p", "q"],
    );
  });

  it("takes no argument for a reference that is none", function () {
    deepEqual(
      referencesOf(
        "\\href{https://a.b}{c} \\refstepcounter{equation} \\crefname{lemma}{Lemma}{Lemmas} " +
          "\\newcommand{\\see}[1]{\\ref{sec:#1}} % \\ref{comment}\n\\hyperref[here]{there}",
      ),
      ["here"],
    );
  });

  it("reads the names of the files", function () {
    const latex = latexOf(
      [
        "% !TeX root = ../main.tex",
        '\\input{a}\\input b.tex \\include{"c d"}\\subimport{sub/}{e}\\input{\\subfix{f}}',
        "\\input{\\jobname-g}\\externaldocument[S-]{sup}",
      ].join("\n"),
    );
    deepEqual(latex.inputs, ["a", "b.tex", "c d", "sub//e", "f", null]);
    deepEqual(latex.externals, [{ file: "sup", prefix: "S-" }]);
    equal(latex.main, "../main.tex");
    equal(latex.isMain, false);
    equal(latexOf("\\documentclass[a4paper]{article}").isMain, true);
    equal(latexOf("\\documentclass[../main]{subfiles}").main, "../main");
  });
});

describe("A LaTeX document", function () {
  const documents = new LatexDocuments(
    new Map(
      Object.entries({
        "/p/main.tex": "\\input{parts/shared}\\input{parts/one}",
        "/p/talk.tex": "\\input{parts/shared}",
        "/p/parts/one.tex": "\\input{parts/two}",
        "/p/parts/two.tex": "",
        "/p/parts/shared.tex": "",
        "/p/parts/alone.tex": "% !TeX root = ../talk\n\\section{A}",
      }).map(([file, source]) => [file, latexOf(source)]),
    ),
  );
  const filesOf = (file: string): string[] => [...documents.documentOf(file).files].sort();

  it("is a main file with what it includes, and what that includes", function () {
    const paper = ["/p/main.tex", "/p/parts/one.tex", "/p/parts/shared.tex", "/p/parts/two.tex"];
    deepEqual(filesOf("/p/main.tex"), paper);
    deepEqual(filesOf("/p/parts/two.tex"), paper);
  });

  it("has nothing of another one that includes the same file", function () {
    equal(filesOf("/p/talk.tex").includes("/p/parts/one.tex"), false);
    equal(filesOf("/p/parts/shared.tex").length, 6);
  });

  it("has the files that name its main file", function () {
    const talk = ["/p/parts/alone.tex", "/p/parts/shared.tex", "/p/talk.tex"];
    deepEqual(filesOf("/p/parts/alone.tex"), talk);
    deepEqual(filesOf("/p/talk.tex"), talk);
  });
});
