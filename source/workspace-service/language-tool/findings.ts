/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        languageToolFindings
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The findings of LanguageTool as diagnostics of the text of
 *                  the author.
 *
 * END HEADER
 */

import type { Text } from "@codemirror/state";
import type { ExternalDiagnosticAction } from "@common/diagnostics/external-linter";
import type { DiagnosticData } from "@common/language-server/diagnostics";
import { rangeAt } from "@common/language-server/positions";
import type { LanguageToolIgnoredRuleEntry } from "@providers/config/get-config-template";
import { type Diagnostic, DiagnosticSeverity } from "vscode-languageserver-protocol";
import type { AnnotatedText, LanguageToolMatch } from "./http-api";

/** The most replacements that a finding offers. */
const REPLACEMENTS = 10;

/** The ranges of the markup in the whole text. */
function markupRanges({ annotation }: AnnotatedText): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = [];
  let from = 0;
  for (const part of annotation) {
    const to = from + ("text" in part ? part.text : part.markup).length;
    if ("markup" in part) {
      ranges.push({ from, to });
    }
    from = to;
  }
  return ranges;
}

function severityOf(issueType: string): DiagnosticSeverity {
  switch (issueType) {
    case "style":
      return DiagnosticSeverity.Information;
    case "misspelling":
      return DiagnosticSeverity.Error;
    default:
      return DiagnosticSeverity.Warning;
  }
}

function disableRule({ id, description, category }: LanguageToolMatch["rule"]) {
  const rule: LanguageToolIgnoredRuleEntry = { id, description, category: category.name };
  return {
    kind: "command",
    name: "Disable Rule",
    command: "language-tool:disable-rule",
    markClass: "cm-ltDisableAction",
    payload: rule,
  } satisfies ExternalDiagnosticAction;
}

/** @param  {Function}  isUserWord  Whether the user dictionary has a word */
export function languageToolFindings(
  text: Text,
  annotated: AnnotatedText,
  matches: readonly LanguageToolMatch[],
  isUserWord: (word: string) => boolean,
): Diagnostic[] {
  const markup = markupRanges(annotated);
  return matches.flatMap(({ message, offset: from, length, replacements, rule }) => {
    const to = from + length;
    const touched = markup.filter((range) => from < range.to && to > range.from);
    // The author did not write the word that stands for the markup.
    if (touched.some((range) => range.from <= from && to <= range.to)) {
      return [];
    }
    if (rule.issueType === "misspelling" && isUserWord(text.sliceString(from, to))) {
      return [];
    }
    const data: DiagnosticData = {
      actions: [
        // A replacement over markup would overwrite the TeX of the author.
        ...(touched.length > 0 ? [] : replacements.slice(0, REPLACEMENTS)).map(
          ({ value }): ExternalDiagnosticAction => ({
            kind: "replace",
            name: value,
            replacement: value,
            markClass: "cm-ltSuggestAction",
          }),
        ),
        disableRule(rule),
      ],
    };
    return [
      {
        range: rangeAt(text, from, to),
        message,
        severity: severityOf(rule.issueType),
        source: `language-tool(${rule.issueType})`,
        data,
      },
    ];
  });
}
