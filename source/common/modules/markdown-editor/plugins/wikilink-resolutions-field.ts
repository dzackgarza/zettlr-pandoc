/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Wikilink resolution state field
 * CVM-Role:        CodeMirror Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     How the link provider resolved each wikilink target of the
 *                  document, and the callback that opens a wikilink. The
 *                  editor resolves nothing itself: MainEditor.vue asks the
 *                  link provider's `resolve-wikilinks` and puts the answer here.
 *
 * END HEADER
 */

import { Facet, StateEffect, StateField } from "@codemirror/state";
import { changedKeys } from "@dzack/pandoc-editor/util/changed-keys";
import type { WikilinkResolution } from "@dzack/pandoc-editor/util/wikilink-resolution";

/** Resolutions keyed by target, the text of a wikilink before `#` and `|`. */
export type WikilinkResolutions = Map<string, WikilinkResolution>;

export const wikilinkResolutionsUpdate = StateEffect.define<WikilinkResolutions>();

/** The targets that two answers of the link provider resolve differently. */
export function changedResolutions(
  before: WikilinkResolutions | null,
  after: WikilinkResolutions | null,
): string[] {
  return changedKeys(
    before ?? new Map(),
    after ?? new Map(),
    (a, b) => JSON.stringify(a) === JSON.stringify(b),
  );
}

export function sameResolutions(a: WikilinkResolutions, b: WikilinkResolutions): boolean {
  return changedResolutions(a, b).length === 0;
}

/**
 * Null until the first resolutions arrive; nothing renders while it is null.
 * The field keeps its map when new resolutions say the same, so a consumer
 * can compare the map objects of two states.
 */
export const wikilinkResolutionsField = StateField.define<WikilinkResolutions | null>({
  create() {
    return null;
  },
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(wikilinkResolutionsUpdate)) {
        return value !== null && sameResolutions(value, effect.value) ? value : effect.value;
      }
    }
    return value;
  },
});

/** Opens the wikilink whose text before `|` is the argument. */
export const wikilinkOpener = Facet.define<
  (linkContents: string) => void,
  ((linkContents: string) => void) | undefined
>({
  combine: (values) => values[0],
});
