# Behaviour contract: checks of the text

This contract gives the marks that the fork at the reference revision (`4080d325fa4e130389bb30911b8ce03689a26052`) draws for the results of its checks. M is `source/common/modules/markdown-editor`, D is `source/common/diagnostics`, A is `source/app/util`. Section 6 gives the rules of the card app.

## 1. The checks

Three checks run on a Markdown document (M/diagnostics/markdown-diagnostic-plugins.ts:36-73).

| Check | What it finds | Runs when |
| --- | --- | --- |
| `flowmark` | Markdown structure, TeX, notation, cross-references, citations, and the findings of the TikZ compiler (docs/agents/debugging-entry-points.md:34-60) | Always. It has no off switch |
| `spellcheck` | Words that no selected dictionary, no word of the user dictionary and no autocorrect value contains (D/providers/spellcheck.ts:69-111; source/app/service-providers/dictionary/index.ts:512-541) | A dictionary is in `selectedDicts`; else each word counts as correct (522-524) |
| `language-tool` | Spelling, grammar and style by LanguageTool (linter-plugins/language_tool.py) | `editor.lint.languageTool.active` is true (447-450) |

- A check runs on the text of the editor, also when it is not saved (M/diagnostics/external-linter-adapter.ts:104-108).
- A check runs again after a change of the text, with the delay of CodeMirror's `linter`, 750 ms; LanguageTool waits 2000 ms (M/diagnostics/language-tool-state.ts, `languageToolLintConfig`).
- Flowmark also runs again when a library file changes (M/diagnostics/markdown-diagnostic-plugins.ts:42-49).

## 2. Marks on the text

- Each finding has an underline on its range, by severity: error, warning or info. CodeMirror's lint extension draws it.
- The mark of a word that LanguageTool finds and the mark of the spelling check have the severity that the check gives; the spelling check gives error (D/providers/spellcheck.ts:101-107).

## 3. Gutter

- A line with a finding has a marker of its severity in the lint gutter. A finding of `spellcheck` or of `language-tool` has no marker (M/editor-extension-sets.ts:319-332).
- The marker is 10 px wide and shows the pointer of help (packages/pandoc-editor/src/editor.css:374-378).
- A hover over the marker shows the findings of the line.

## 4. Tooltip, panel and actions

- A hover over a mark shows its message, its source and its actions. The source of a Flowmark finding is `NAME (RULE)` (A/external-linter-registry.ts:43).
- An action of the form "replace" puts its text in place of the range, as one step of undo (M/diagnostics/external-linter-adapter.ts:63-71).
- LanguageTool has the action that switches its rule off (M/diagnostics/language-tool-state.ts, `languageToolCommand`).
- A panel below the text lists all findings of the editor. The counts of info, warning and error in the status bar open and close it (M/statusbar/diagnostics.ts:49-57; source/win-main/MainStatusbar.vue:113-128).
- The context menu on a misspelled word: [text-and-tables.md](text-and-tables.md), 24.2, items 3 and 4.

## 5. A check that does not run

- One finding of severity error at the start of the text: `This check did not run: CAUSE`. Its source is the name of the check (M/diagnostics/external-linter-adapter.ts:130-139).
- The cause also goes to the log (117).
- A LanguageTool process that fails shows its cause in the status bar only (A/external-linter-registry.ts:108-113; source/win-main/MainStatusbar.vue:101-108).

## 6. Rules for the card app

FR-083 to FR-087 of [spec.md](../spec.md) give the text that is checked, the place of the counts, the actions that a card does not have, the findings of the TikZ compiler, and Study.

## 7. Tests

test/external-linter-adapter.spec.ts, test/external-linter-registry.spec.ts, test/markdown-diagnostic-plugin-registry.spec.ts, test/flowmark-lint-service.spec.ts, test/document-lint.spec.ts, e2e/reference-diagnostics.spec.ts, e2e/user-dictionary-write-refused.spec.ts.

## 8. Points that the reading left open

Rule for each item: the behaviour is what the assembled fork does at the revision named above. The comparison of the two apps (FR-091 of [spec.md](../spec.md)) reads it there, and the card editor must show the same.

1. The appearance of two findings on one range, and of a finding inside a construct that is rendered.
