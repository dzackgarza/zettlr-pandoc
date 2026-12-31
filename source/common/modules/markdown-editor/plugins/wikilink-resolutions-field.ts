/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Wikilink resolution state field
 * CVM-Role:        CodeMirror Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The file that each wikilink target of the document names,
 *                  and the callback that opens a wikilink. The editor
 *                  resolves nothing itself: a ServerAnswer brings the
 *                  answer of the language server here.
 *
 * END HEADER
 */

import { Facet, StateEffect, StateField } from "@codemirror/state";
import { changedKeys } from "@dzack/pandoc-editor/util/changed-keys";
import type { EditorDocument } from "./editor-document";

/**
 * The path of the file that a target names, by the target: the text of a
 * wikilink before `#` and `|`. A target that names no document, or several,
 * is not in it.
 */
export type WikilinkResolutions = ReadonlyMap<string, string>;

const wikilinkResolutionsUpdate = StateEffect.define<WikilinkResolutions>();

/** The targets that two answers of the server resolve differently. */
export function changedResolutions(
  before: WikilinkResolutions | null,
  after: WikilinkResolutions | null,
): string[] {
  return changedKeys<string>(before ?? new Map(), after ?? new Map(), (a, b) => a === b);
}

/**
 * Null until the first answer arrives; nothing renders while it is null.
 */
export const wikilinkResolutionsField = StateField.define<WikilinkResolutions | null>({
  create() {
    return null;
  },
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(wikilinkResolutionsUpdate)) {
        return effect.value;
      }
    }
    return value;
  },
});

/** Shows the answer of the language server for the text of a document. */
export function showWikilinkResolutions(
  document: EditorDocument,
  resolutions: WikilinkResolutions,
): void {
  const shown = document.state.field(wikilinkResolutionsField);
  if (shown === null || changedResolutions(shown, resolutions).length > 0) {
    document.dispatch({ effects: wikilinkResolutionsUpdate.of(resolutions) });
  }
}

/** Opens the wikilink whose text before `|` is the argument. */
export const wikilinkOpener = Facet.define<
  (linkContents: string) => void,
  ((linkContents: string) => void) | undefined
>({
  combine: (values) => values[0],
});
