/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        texReferencesIn, texReferenceSnapshot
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
  type ReferenceOccurrence,
  referenceFamilyOf,
  type SourceRange,
  type TexLabel,
} from "./types";

export interface TexReferences {
  labels: TexLabel[];
  /** Each key of each reference, also of a list of keys, with the command up to the end of its keys. */
  references: Array<{ key: string; range: SourceRange; command: string }>;
  /** The files that the text includes, as written. */
  inputs: string[];
}

/**
 * The commands that refer to labels are those of LaTeX Workshop, which
 * completes labels in `\hyperref[…]` and in the argument of each command with
 * `ref` in its name (`\ref`, `\eqref`, `\cref`, `\autoref`, and the commands
 * that an author defines), and in both arguments of `\crefrange`. A key whose
 * prefix is no reference family is no reference here, so `\href{…}` is none.
 * The comments and the verbatim texts come first in the expression, because
 * they hide what is in them; the last alternative takes an escaped character,
 * such as `\%`, which starts no comment.
 */
const TEX =
  /%.*|\\begin\s*\{(?<verbatim>verbatim\*?|Verbatim|lstlisting|minted|comment)\}[^]*?\\end\s*\{\k<verbatim>\}|\\(?:verb|lstinline)(?![A-Za-z])\*?(?<quote>[^\sA-Za-z{[*]).*?\k<quote>|\\hyperref\s*\[(?<linked>[^\]]*)\]|\\(?:z?label)(?![A-Za-z])(?:\s*\[[^\]]*\])?\s*\{(?<label>[^{}]*)\}|\\(?:input|include|subfile)(?![A-Za-z])\s*\{(?<input>[^{}]*)\}|\\[A-Za-z]*[rR]efrange\*?\s*\{(?<first>[^{}]*)\}\s*\{(?<last>[^{}]*)\}|\\[A-Za-z]*[rR]ef[A-Za-z]*\*?(?:\s*\[[^\]]*\]){0,2}\s*\{(?<keys>[^{}]*)\}|\\[^]/dgu;

/** The parts of a list of keys. A quoted block has a `>` before each line of it. */
const KEY = /[^\s>,](?:[^,\n]*[^\s,])?/gu;

/**
 * @param  {string}  source  The TeX
 * @param  {number}  offset  Where the TeX starts in its document
 */
export function texReferencesIn(source: string, offset = 0): TexReferences {
  const found: TexReferences = { labels: [], references: [], inputs: [] };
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
      for (const { 0: key, index } of groups[name].matchAll(KEY)) {
        if (referenceFamilyOf(key) !== undefined) {
          const from = offset + list[0] + index;
          found.references.push({ key, range: { from, to: from + key.length }, command: match[0] });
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
    if (groups.input !== undefined) {
      found.inputs.push(groups.input.trim());
    }
  }
  return found;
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
    texInputs: found.inputs,
    misnamed: [],
    unknownPrefixes: [],
    numbered: [],
  };
}
