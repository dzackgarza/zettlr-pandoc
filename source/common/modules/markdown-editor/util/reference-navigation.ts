/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Reference navigation utilities (issue #1 Phase 5)
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The renderer-side reference navigation surface locked by
 *                  test/reference-navigation.spec.ts and wired into the
 *                  Mod-click mousedown path of plugins/click-listeners.ts
 *                  (Citation nodes with supported-family keys, plus Footnote
 *                  nodes) and the reference-chip widget click listener.
 *
 *                  Boundary split (stated once here, asserted in the specs):
 *                  this module owns the RENDERER half of navigation: the
 *                  label or footnote at a click position, the question to
 *                  the language server for the definition of the label,
 *                  the capture and the restoration of a DocumentLocation
 *                  (also the place that a document keeps for its next editor),
 *                  the jump in the same document, and the outgoing documents-provider
 *                  'open-file' request for another one. The MAIN-PROCESS half
 *                  (per-pane history entries, tab reuse/opening, and
 *                  Back/Forward restoration) is owned by the documents
 *                  provider's TabManager and locked by
 *                  test/tab-manager-history.spec.ts.
 *
 * END HEADER
 */

import type { EditorState, StateEffect, TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import { runRecoverably } from "@common/util/run-recoverably";
import { holdKeys } from "@common/util/type-ahead";
import { foldEffect, foldedRanges, syntaxTree } from "@dzack/pandoc-editor/language";
import { NODES } from "@dzack/pandoc-editor/parser/citation-parser";
import type {
  DocumentLocation,
  LinePosition,
  SourceRange,
} from "@dzack/pandoc-editor/references/types";
import type { SyntaxNode } from "@lezer/common";
import { documentReferencesField } from "../plugins/document-references-field";
import { editorMetadataFacet } from "../plugins/editor-metadata";
import { jumpTo } from "../plugins/jump";
import { languageDocument } from "../plugins/language-document";
import { markedLocation, markOf } from "../plugins/place-marks";
import { citedKeys } from "./cited-labels";
import { configField } from "./configuration";

/** The path of the document that the view shows, or null for an unsaved one. */
function currentDocumentPath(view: EditorView): string | null {
  const { path } = view.state.field(configField).metadata;
  return path === "" ? null : path;
}

function linePositionOf({ doc }: EditorState, pos: number): LinePosition {
  const { number, from } = doc.lineAt(pos);
  return { line: number - 1, column: pos - from };
}

/** The offset of a position, or the nearest one that the text has. */
function offsetOf({ doc }: EditorState, { line, column }: LinePosition): number {
  if (line >= doc.lines) {
    return doc.length;
  }
  const { from, length } = doc.line(line + 1);
  return from + Math.min(column, length);
}

/**
 * Captures the restorable location of the given view: the primary selection,
 * the text at the top of the viewport, and the collapsed fold ranges.
 */
export function captureDocumentLocation(view: EditorView, documentPath: string): DocumentLocation {
  const main = view.state.selection.main;

  const folds: SourceRange[] = [];
  const iterator = foldedRanges(view.state).iter();
  while (iterator.value !== null) {
    folds.push({ from: iterator.from, to: iterator.to });
    iterator.next();
  }

  return {
    documentPath,
    selection: {
      anchor: linePositionOf(view.state, main.anchor),
      head: linePositionOf(view.state, main.head),
    },
    top: viewportTop(view),
    folds,
    textLength: view.state.doc.length,
  };
}

/**
 * Marks a location that was captured in the present text of the view, so that
 * Back finds it in the text of that time.
 */
export function markLocation(view: EditorView, captured: DocumentLocation): DocumentLocation {
  const { state } = view;
  const { location, transaction } = markedLocation(captured, {
    anchor: offsetOf(state, captured.selection.anchor),
    head: offsetOf(state, captured.selection.head),
    top: offsetOf(state, captured.top.position),
  });
  view.dispatch(transaction);
  return location;
}

/** The first position that the viewport shows, as VS Code keeps the place of an editor. */
function viewportTop(view: EditorView): DocumentLocation["top"] {
  const { top } = view.scrollDOM.getBoundingClientRect();
  const { left } = view.contentDOM.getBoundingClientRect();
  const pos = view.posAtCoords({ x: left + 1, y: top + 1 }, false);
  // The side that a scroll to the position uses, so that the two agree.
  const place = view.coordsAtPos(pos, 1)?.top ?? view.documentTop + view.lineBlockAt(pos).top;
  return { position: linePositionOf(view.state, pos), margin: place - top };
}

/**
 * The selection and the folds of a location. The text can be another one by
 * now: folds without their text would hide another part, so they stay open.
 */
export function selectLocation(state: EditorState, location: DocumentLocation): TransactionSpec {
  const { selection, folds, textLength } = location;
  const marked = markOf(state, location);
  return {
    selection: {
      anchor: marked?.anchor ?? offsetOf(state, selection.anchor),
      head: marked?.head ?? offsetOf(state, selection.head),
    },
    effects:
      textLength === state.doc.length
        ? folds.map(({ from, to }) => foldEffect.of({ from, to }))
        : [],
  };
}

/**
 * Where the author starts in a document that keeps no place of theirs: the
 * line after the front matter, as in Obsidian. A caret at the start of the
 * text shows the source of the front matter, which then turns into its card,
 * and moves the text, at the first click.
 */
export function startOfBody(state: EditorState): number {
  const block = syntaxTree(state).topNode.getChild("YAMLFrontmatter");
  if (block?.from !== 0) {
    return 0;
  }
  const last = state.doc.lineAt(block.to);
  return last.number < state.doc.lines ? last.to + 1 : 0;
}

/** The scroll that puts the text of a location at the top of the viewport again. */
export function scrollToLocation(
  state: EditorState,
  location: DocumentLocation,
): StateEffect<unknown> {
  const { top } = location;
  return EditorView.scrollIntoView(markOf(state, location)?.top ?? offsetOf(state, top.position), {
    y: "start",
    yMargin: top.margin,
  });
}

/** The node with the given name around a position, on one side of it. */
function enclosingNode(
  state: EditorState,
  pos: number,
  side: 1 | -1,
  name: string,
): SyntaxNode | null {
  let node: SyntaxNode | null = syntaxTree(state).resolve(pos, side);
  while (node !== null && node.name !== name) {
    node = node.parent;
  }
  return node;
}

export function enclosingCitation(
  state: EditorState,
  pos: number,
  side: 1 | -1,
): SyntaxNode | null {
  return enclosingNode(state, pos, side, NODES.CITATION);
}

/**
 * The label that a click on a citation follows: the one at the position, or
 * the label of the clicked chip (a chip widget has one position for all its
 * chips), or the first one. Only a label with one definition has a number,
 * and a label with none or several has no target.
 */
function followedLabel(
  state: EditorState,
  citation: SyntaxNode,
  pos: number,
  preferredKey: string | undefined,
): string | undefined {
  const numbers = state.field(documentReferencesField, false)?.numbers;
  if (numbers === undefined) {
    return undefined;
  }
  const cited = citedKeys(state, citation);
  const clicked = cited.find(({ range }) => pos >= range.from && pos <= range.to);
  if (clicked !== undefined) {
    return numbers.has(clicked.key) ? clicked.key : undefined;
  }
  const targets = cited.map(({ key }) => key).filter((key) => numbers.has(key));
  return targets.find((key) => key === preferredKey) ?? targets.at(0);
}

/** Goes to the definition of a label, in this view or in the tab of its document. */
export function followLabel(view: EditorView, label: string): void {
  // The keys that the author presses from here on are for the definition.
  holdKeys(() => goToDefinition(view, label)).catch((error: unknown) => {
    reportError("Following the reference failed", error);
  });
}

async function goToDefinition(view: EditorView, label: string): Promise<void> {
  const { state } = view;
  const documentPath = currentDocumentPath(view);
  const located = await state.facet(languageDocument)()?.referenceDefinition(label);
  // An author who typed or went to another document meanwhile is somewhere else.
  if (located == null || documentPath === null || !view.state.doc.eq(state.doc)) {
    return;
  }

  const { definition } = located;
  if (definition.documentPath === documentPath) {
    jumpTo(view, definition.range);
    return;
  }

  // The documents provider owns the tabs and the history of each pane
  // (TabManager). It shows a refused open in this window.
  const { windowId, leafId } = view.state.facet(editorMetadataFacet);
  await changeDocuments(() =>
    window.ipc.invoke("documents-provider", {
      command: "open-file",
      payload: {
        path: definition.documentPath,
        windowId,
        leafId,
        // A reference jump must keep the origin tab open for Back.
        newTab: true,
        targetRange: { from: definition.range.from, to: definition.range.to },
        sourceLocation: markLocation(view, captureDocumentLocation(view, documentPath)),
      },
    }),
  );
}

/** The body ([^label]: ...) of a footnote, and where its text starts. */
interface FootnoteBody extends SourceRange {
  readonly text: number;
}

/** The body of a footnote reference in the same document. */
export function footnoteBody(state: EditorState, footnote: SyntaxNode): FootnoteBody | null {
  const label = state.sliceDoc(footnote.from, footnote.to);
  if (label.startsWith("^[")) {
    return null; // Inline footnotes have no separate body to follow.
  }
  let body: FootnoteBody | null = null;
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name !== "FootnoteRef") {
        return;
      }
      const refLabel = node.node.getChild("FootnoteRefLabel");
      if (refLabel !== null && state.sliceDoc(refLabel.from, refLabel.to) === `${label}:`) {
        const [space] = /^\s*/.exec(state.sliceDoc(refLabel.to, node.to)) ?? [""];
        body = { from: node.from, to: node.to, text: refLabel.to + space.length };
      }
      return false;
    },
  });
  return body;
}

/**
 * Follows the reference or the footnote at a position. Returns false when
 * the position has none that leads anywhere.
 *
 * @param   {EditorView}  view          The view
 * @param   {number}      pos           The clicked document position
 * @param   {string}      preferredKey  The key of the clicked chip, for a
 *                                      position that covers several keys
 */
export function followReferenceAt(view: EditorView, pos: number, preferredKey?: string): boolean {
  const { state } = view;
  // A click can give a position at the edge of a node, like that of a chip.
  const around = (name: string): SyntaxNode | null =>
    enclosingNode(state, pos, 1, name) ?? enclosingNode(state, pos, -1, name);

  const citation = around(NODES.CITATION);
  if (citation !== null) {
    const label = followedLabel(state, citation, pos, preferredKey);
    if (label === undefined) {
      return false;
    }
    followLabel(view, label);
    return true;
  }

  const footnote = around("Footnote");
  const body = footnote === null ? null : footnoteBody(state, footnote);
  if (body === null) {
    return false;
  }
  jumpTo(view, body, body.text);
  return true;
}

/**
 * Moves one pane one step through its session history. Each entry point (the
 * keys in the editor, the application menu, the mouse buttons, the swipe)
 * comes here. The request carries the place of the caret in `view`, the
 * editor that the pane shows, and the documents provider stamps it on the
 * current entry before it moves, so the opposite move restores it. A pane
 * that shows no editor (an image, a PDF) or a document without a path sends
 * no place. A refused request shows one closable error message.
 */
export function navigatePaneHistory(
  windowId: string,
  leafId: string,
  command: "navigate-back" | "navigate-forward",
  view: EditorView | null,
): void {
  const documentPath = view === null ? null : currentDocumentPath(view);
  const location =
    view === null || documentPath === null
      ? undefined
      : markLocation(view, captureDocumentLocation(view, documentPath));
  void runRecoverably(
    async () =>
      await changeDocuments(() =>
        window.ipc.invoke("documents-provider", {
          command,
          payload: { windowId, leafId, location },
        }),
      ),
    trans("History navigation"),
  );
}

/**
 * The keys in the editor move the pane of the editor. Returns false outside
 * the main editor: that view carries no window and pane.
 */
function requestHistoryNavigation(
  view: EditorView,
  command: "navigate-back" | "navigate-forward",
): boolean {
  const { windowId, leafId } = view.state.facet(editorMetadataFacet);
  if (windowId === undefined || leafId === undefined) {
    return false;
  }
  navigatePaneHistory(windowId, leafId, command, view);
  return true;
}

/**
 * Keymap command: navigate this pane one step back in its session history.
 */
export function navigateHistoryBack(view: EditorView): boolean {
  return requestHistoryNavigation(view, "navigate-back");
}

/**
 * Keymap command: navigate this pane one step forward in its session history.
 */
export function navigateHistoryForward(view: EditorView): boolean {
  return requestHistoryNavigation(view, "navigate-forward");
}
