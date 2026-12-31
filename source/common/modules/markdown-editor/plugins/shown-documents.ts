/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Shown documents of this window
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The editors of this window that are connected to the
 *                  authority, with the document of each. The editor of a
 *                  document moves the annotations and the suggestions through
 *                  each edit, so a view of this window that lists them (the
 *                  annotations panel) reads their places here and not in the
 *                  snapshot of the main process, which an edit does not send
 *                  again.
 *
 * END HEADER
 */

import { getSyncedVersion } from "@codemirror/collab";
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import type { AnnotationSet, TextAnnotation } from "@dzack/pandoc-editor/types/annotation-domain";
import type {
  ReviewDiffSession,
  ReviewSuggestionView,
} from "@dzack/pandoc-editor/types/review-diff";
import type { EditorDocument } from "./editor-document";
import { getReviewChunks, getReviewChunksState } from "./review-chunks";
import { getTextAnnotationsState } from "./text-annotations";

/** The records that an editor shows, as the snapshots that they came from. */
export interface PlacedRecords {
  annotations: AnnotationSet | undefined;
  review: ReviewDiffSession | undefined;
}

/** Names the snapshot of a part of the records that the transaction places in the editor. */
export const recordsPlacedEffect = StateEffect.define<Partial<PlacedRecords>>();

export const placedRecordsField = StateField.define<PlacedRecords>({
  create: () => ({ annotations: undefined, review: undefined }),
  update(placed, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(recordsPlacedEffect)) {
        placed = { ...placed, ...effect.value };
      }
    }
    return placed;
  },
});

/**
 * The open documents of this window that have an authority, with the path of
 * each. A document that is behind another tab of its pane takes each edit too.
 */
export const connectedEditors = new Map<EditorDocument, string>();

type ShownDocumentListener = (filePath: string) => void;
const shownDocumentListeners = new Set<ShownDocumentListener>();

/**
 * Calls `listener` when the text or the records of a document that an editor
 * of this window shows changed, and when an editor of a document is gone.
 */
export function onShownDocumentChange(listener: ShownDocumentListener): void {
  shownDocumentListeners.add(listener);
}

/** Announces that an editor of a document changed what it shows, or is gone. */
export function announceShownDocument(filePath: string): void {
  for (const listener of shownDocumentListeners) {
    listener(filePath);
  }
}

/** Announces a new state of a connected document when its text or its records changed. */
export function announceUpdate(
  filePath: string,
  startState: EditorState,
  state: EditorState,
): void {
  if (
    startState.doc !== state.doc ||
    getTextAnnotationsState(startState) !== getTextAnnotationsState(state) ||
    getReviewChunksState(startState) !== getReviewChunksState(state)
  ) {
    announceShownDocument(filePath);
  }
}

function shownState(filePath: string): EditorState | undefined {
  for (const [document, shown] of connectedEditors) {
    if (shown === filePath) {
      return document.state;
    }
  }
  return undefined;
}

/** The records of a snapshot in the text that an editor of this window shows. */
export interface ShownRecords<Item> {
  doc: EditorState["doc"];
  items: Item[];
}

/** Undefined when no editor of this window shows this snapshot. */
export function shownAnnotations(
  filePath: string,
  annotations: AnnotationSet,
): ShownRecords<TextAnnotation> | undefined {
  const state = shownState(filePath);
  if (state?.field(placedRecordsField, false)?.annotations !== annotations) {
    return undefined;
  }
  const field = getTextAnnotationsState(state);
  return field === undefined ? undefined : { doc: state.doc, items: field.annotations };
}

/** Undefined when no editor of this window shows this snapshot. */
export function shownSuggestions(
  filePath: string,
  review: ReviewDiffSession,
): ShownRecords<ReviewSuggestionView> | undefined {
  const state = shownState(filePath);
  if (state?.field(placedRecordsField, false)?.review !== review) {
    return undefined;
  }
  const items = getReviewChunks(state);
  return items === null ? undefined : { doc: state.doc, items };
}

/** Whether an editor of this window shows the document. */
export function isShownInWindow(filePath: string): boolean {
  return shownState(filePath) !== undefined;
}

/** The version of the document that an editor of this window has, if one shows it. */
export function shownVersion(filePath: string): number | undefined {
  const state = shownState(filePath);
  return state === undefined ? undefined : getSyncedVersion(state);
}
