/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Document versions of an editor
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A snapshot of the collaboration records names the version
 *                  of the document that its positions are in. The editor of a
 *                  document gets each version through the update protocol
 *                  (remote-doc.ts). This module keeps the changes of those
 *                  versions in the state of the editor, so that a position in
 *                  one version has a place in the text that the editor shows.
 *
 * END HEADER
 */

import { getSyncedVersion, sendableUpdates } from "@codemirror/collab";
import { type ChangeDesc, type EditorState, StateEffect, StateField } from "@codemirror/state";

/** The changes that the authority confirmed, one for each new version. */
export const confirmedChangesEffect = StateEffect.define<readonly ChangeDesc[]>();

/**
 * The number of versions that an editor keeps the changes of. A snapshot
 * takes one message to arrive, so it is at most a few versions old.
 */
const MAX_CONFIRMED_CHANGES = 1000;

/** The changes of the last versions; the last one led to the confirmed version. */
export const confirmedChangesField = StateField.define<readonly ChangeDesc[]>({
  create: () => [],
  update(confirmed, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(confirmedChangesEffect)) {
        confirmed = [...confirmed, ...effect.value].slice(-MAX_CONFIRMED_CHANGES);
      }
    }
    return confirmed;
  },
});

/**
 * The changes from a version of the document to the text that an editor
 * shows, in order: those of each later version, then the edits that the
 * authority has not confirmed. Undefined when the editor does not have that
 * version (yet), or has no authority because its document loads.
 */
export function changesSinceVersion(
  state: EditorState,
  version: number,
): readonly ChangeDesc[] | undefined {
  const confirmed = state.field(confirmedChangesField, false);
  if (confirmed === undefined) {
    return undefined;
  }
  const later = getSyncedVersion(state) - version;
  if (later < 0 || later > confirmed.length) {
    return undefined;
  }
  return [
    ...confirmed.slice(confirmed.length - later),
    ...sendableUpdates(state).map(({ changes }) => changes.desc),
  ];
}

/**
 * Whether the authority confirmed the whole text of the editor. An editor
 * without an authority has no edit that waits for it.
 */
export function isConfirmed(state: EditorState): boolean {
  return (
    state.field(confirmedChangesField, false) === undefined || sendableUpdates(state).length === 0
  );
}
