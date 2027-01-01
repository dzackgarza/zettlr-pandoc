/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        texReferencesIn, texReferenceSnapshot, latexReferences,
 *                  labelFinder
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The labels and the references in TeX, for the raw TeX and
 *                  the formulas of a Markdown document and for a LaTeX file.
 *                  This is the one place that knows what a reference in TeX
 *                  looks like: the use search, the counts of uses, the
 *                  rename, and the lint for missing targets read its answer.
 *
 * END HEADER
 */

import { hashDocumentSource } from "./source-hash";
import {
  type DocumentReferenceSnapshot,
  type LatexFile,
  type ReferenceOccurrence,
  referenceFamilyOf,
  type SourceRange,
  type TexLabel,
} from "./types";

export interface TexReferences {
  labels: TexLabel[];
  /** Each key of each reference, also of a list of keys, with the command up to the end of its keys. */
  references: Array<{ key: string; range: SourceRange; command: string }>;
  /** What counts when the TeX is a LaTeX file. */
  latex: LatexFile;
}

/**
 * The commands that refer to labels are those of LaTeX Workshop, which
 * completes labels in `\hyperref[…]` and in the argument of each command with
 * `ref` in its name (`\ref`, `\eqref`, `\cref`, `\autoref`, and the commands
 * that an author defines), and in both arguments of `\crefrange`. A key whose
 * prefix is no reference family is a reference only in a LaTeX file and after a
 * command of `REFERENCE_COMMANDS`, so `\href{…}` is none. A label is also the
 * argument of a command whose name ends with `label` (`\linelabel`), and the
 * option `label` of an environment; those are for LaTeX files only.
 * The comments and the verbatim texts come first in the expression, because
 * they hide what is in them; the last alternative takes an escaped character,
 * such as `\%`, which starts no comment.
 */
const TEX = new RegExp(
  [
    /(?<comment>%.*)/,
    /\\begin\s*\{(?<verbatim>verbatim\*?|Verbatim|lstlisting|minted|comment)\}(?<options>\s*\[[^\]]*\])?[^]*?\\end\s*\{\k<verbatim>\}/,
    /\\(?:verb|lstinline)(?![A-Za-z])\*?(?<quote>[^\sA-Za-z{[*]).*?\k<quote>/,
    /\\hyperref\s*\[(?<linked>[^\]]*)\]/,
    /\\(?:z?label)(?![A-Za-z])(?:\s*\[[^\]]*\])?\s*\{(?<label>[^{}]*)\}/,
    /\\[A-Za-z]+label(?![A-Za-z])\*?(?:\s*\[[^\]]*\])?\s*\{(?<otherLabel>[^{}]*)\}/,
    /(?<![A-Za-z\\])label\s*=\s*\{?(?<optionLabel>[^\s,{}[\]]+)/,
    /\\(?:input|include|subfile|subfileinclude|InputIfFileExists)(?![A-Za-z])\s*\{(?<input>[^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/,
    /\\input\s+(?<plainInput>[^\s{}%]+)/,
    /\\(?:sub)?(?:import|inputfrom|includefrom)(?![A-Za-z])\*?\s*\{(?<folder>[^{}]*)\}\s*\{(?<imported>[^{}]*)\}/,
    /\\documentclass(?![A-Za-z])(?:\s*\[(?<classOptions>[^\]]*)\])?\s*\{(?<documentClass>[^{}]*)\}/,
    /\\z?external(?:cite)?document(?![A-Za-z])\*?(?:\s*\[(?<prefix>[^\]]*)\])?(?:\s*\[[^\]]*\])?\s*\{(?<external>[^{}]*)\}/,
    /\\[A-Za-z]*[rR]efrange\*?\s*\{(?<first>[^{}]*)\}\s*\{(?<last>[^{}]*)\}/,
    /\\[A-Za-z]*[rR]ef[A-Za-z]*\*?(?:\s*\[[^\]]*\]){0,2}\s*\{(?<keys>[^{}]*)\}/,
    /\\[^]/,
  ]
    .map(({ source }) => source)
    .join("|"),
  "dgu",
);

/** The parts of a list of keys. A quoted block has a `>` before each line of it. */
const KEY = /[^\s>,](?:[^,\n]*[^\s,])?/gu;

/** The one key of a command that takes no list: it can have a comma in it. */
const WHOLE_KEY = /[^\s>](?:[^\n]*\S)?/gu;

/** The commands of cleveref and zref-clever, and those of varioref as cleveref has them. */
const TAKES_LIST = /^(?:label|z)?c(?:page)?ref|^z?v(?:page)?ref/iu;

/**
 * The commands of LaTeX, hyperref, cleveref, varioref, zref and the packages
 * like them whose argument is a label, as the completion words of TeXstudio
 * have them (`%<label%>` with the class `r`).
 */
const REFERENCE_COMMANDS = new Set(
  (
    "ref pageref footref eqref autoref autopageref nameref Nameref titleref thref " +
    "cref Cref cpageref Cpageref labelcref labelcpageref namecref nameCref lcnamecref " +
    "namecrefs nameCrefs lcnamecrefs crefrange Crefrange cpagerefrange Cpagerefrange " +
    "vref Vref vpageref vrefrange Vrefrange vpagerefrange fullref prettyref fref Fref " +
    "subref subeqref lineref pagelineref zref zpageref zcref zcpageref zvref zvpageref"
  ).split(" "),
);

/** A key that TeX makes of the argument of a macro, such as `eq:#1`. */
const COMPUTED = /[#\\]/u;

/** The first comment of this form names the main file, as LaTeX Workshop and TeXstudio read it. */
const MAIN_FILE = /^%+\s*!\s*T[eE]X\s+root\s*=\s*(.*\S)/u;

/** A name of a file without the quotes around a space, and without the `\subfix` of subfiles. */
function latexFileName(written: string): string | null {
  const name = written
    .replace(/\\subfix\s*\{([^{}]*)\}/u, "$1")
    .replaceAll('"', "")
    .trim();
  return COMPUTED.test(name) ? null : name;
}

function readLatexFile(latex: LatexFile, groups: Record<string, string | undefined>): void {
  const { folder, imported, external, documentClass, options } = groups;
  const option =
    groups.optionLabel ??
    (options === undefined ? undefined : /\blabel\s*=\s*\{?([^\s,{}\]]+)/u.exec(options)?.[1]);
  // The option `label` of a list has the commands that print its numbers.
  const label = groups.label ?? groups.otherLabel ?? (option?.includes("\\") ? undefined : option);
  if (label !== undefined) {
    latex.labels.push(label.trim());
  }
  const input =
    groups.input ??
    groups.plainInput ??
    (folder === undefined || imported === undefined ? "" : `${folder.trim()}/${imported.trim()}`);
  if (input.trim() !== "") {
    latex.inputs.push(latexFileName(input));
  }
  if (external !== undefined) {
    latex.externals.push({ file: latexFileName(external), prefix: groups.prefix?.trim() ?? "" });
  }
  if (documentClass !== undefined) {
    if (documentClass.trim() === "subfiles") {
      latex.main ??= latexFileName(groups.classOptions ?? "") || undefined;
    } else {
      latex.isMain = true;
    }
  }
  if (groups.comment !== undefined) {
    latex.main ??= MAIN_FILE.exec(groups.comment)?.[1];
  }
}

/**
 * @param  {string}  source  The TeX
 * @param  {number}  offset  Where the TeX starts in its document
 */
export function texReferencesIn(source: string, offset = 0): TexReferences {
  const found: TexReferences = {
    labels: [],
    references: [],
    latex: { labels: [], references: [], inputs: [], isMain: false, externals: [] },
  };
  if (!source.includes("\\")) {
    return found;
  }
  for (const match of source.matchAll(TEX)) {
    const { groups = {}, indices } = match;
    for (const name of ["linked", "first", "last", "keys"]) {
      const list = indices?.groups?.[name];
      if (list === undefined) {
        continue;
      }
      const command = /[A-Za-z]+/u.exec(match[0])?.[0] ?? "";
      const isReference = name === "linked" || REFERENCE_COMMANDS.has(command);
      const form = isReference && !TAKES_LIST.test(command) ? WHOLE_KEY : KEY;
      for (const { 0: key, index } of groups[name].matchAll(form)) {
        const from = offset + list[0] + index;
        const range = { from, to: from + key.length };
        if (referenceFamilyOf(key) !== undefined) {
          found.references.push({ key, range, command: match[0] });
        } else if (isReference) {
          found.latex.references.push({ key, range });
        }
      }
    }
    const label = indices?.groups?.label;
    if (label !== undefined && referenceFamilyOf(groups.label) !== undefined) {
      found.labels.push({
        key: groups.label,
        range: { from: offset + label[0], to: offset + label[1] },
      });
    }
    readLatexFile(found.latex, groups);
  }
  return found;
}

/**
 * The references of a LaTeX file that must find a label. In the definition of
 * a macro, a key with the argument of the macro in it is none.
 */
export function latexReferences({ occurrences, latex }: DocumentReferenceSnapshot): TexLabel[] {
  return [...occurrences, ...(latex?.references ?? [])].filter(({ key }) => !COMPUTED.test(key));
}

/**
 * Whether one of these labels has a key. A label in the definition of a macro,
 * such as `\label{eq:#1}`, stands for each key that the macro can make.
 */
export function labelFinder(labels: ReadonlySet<string>): (key: string) => boolean {
  const computed = [...labels]
    .filter((label) => COMPUTED.test(label))
    .map(
      (label) =>
        new RegExp(
          `^${label
            .split(/#+\d?|\\(?:[A-Za-z@]+\*?|.)/u)
            .map((part) => part.replace(/[\\^$.*+?()[\]{}|]/gu, "\\$&"))
            .join(".*")}$`,
          "u",
        ),
    );
  return (key) => labels.has(key) || computed.some((form) => form.test(key));
}

/** The references of some TeX as those of its document. */
export function texOccurrences(
  { references }: TexReferences,
  documentPath: string,
  sourceHash: string,
): ReferenceOccurrence[] {
  return references.flatMap(({ key, range, command }) => {
    const family = referenceFamilyOf(key);
    return family === undefined
      ? []
      : [
          {
            key,
            wrapper: { before: "", after: "" },
            family,
            range,
            syntaxKind: "tex",
            clusterRaw: command,
            documentPath,
            sourceHash,
          },
        ];
  });
}

/** What a LaTeX file defines and refers to. */
export function texReferenceSnapshot(
  documentPath: string,
  source: string,
): DocumentReferenceSnapshot {
  const sourceHash = hashDocumentSource(source);
  const found = texReferencesIn(source);
  return {
    documentPath,
    sourceHash,
    definitions: [],
    occurrences: texOccurrences(found, documentPath, sourceHash),
    texLabels: found.labels,
    latex: found.latex,
    misnamed: [],
    unknownPrefixes: [],
    numbered: [],
    numberedAt: [],
  };
}
