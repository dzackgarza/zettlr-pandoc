/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TableEditor Subview methods
 * CVM-Role:        Utility Functions
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This module contains a set of methods that are used to
 *                  create and manage subviews within table editor widgets. A
 *                  subview is a CodeMirror instance that mirrors the main
 *                  document, but only allows editing the span of text within a
 *                  given table cell.
 *
 * END HEADER
 */

import {
  EditorSelection,
  EditorState,
  type Extension,
  MapMode,
  Prec,
  type Range,
  type SelectionRange,
  StateField,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  type Rect,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { defaultHighlightStyle, syntaxHighlighting } from "@dzack/pandoc-editor/language";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { renderCode } from "@dzack/pandoc-editor/renderers/render-code";
import { renderEmphasis } from "@dzack/pandoc-editor/renderers/render-emphasis";
import { renderLinks } from "@dzack/pandoc-editor/renderers/render-links";
import { renderMath } from "@dzack/pandoc-editor/renderers/render-math";
import { themed, useDarkModeEditor } from "@dzack/pandoc-editor/theme/index";
import { markdownSyntaxHighlighter } from "@dzack/pandoc-editor/theme/syntax";
import { tableEditorKeymap } from "../keymaps/table-editor";
import { clickListeners } from "../plugins/click-listeners";
import { renderCitations } from "../renderers/render-citations";
import { renderPandocAttributes } from "../renderers/render-pandoc-attributes";
import { renderReferenceChips } from "../renderers/render-reference-chips";
import { renderReferenceDefinitions } from "../renderers/render-reference-definitions";
import { configField, type EditorConfiguration } from "../util/configuration";
import { documentKeys, keysAreCommands } from "../util/document-keys";
import {
  dispatchFromSubview,
  leavesCell,
  maybeDispatchToSubview,
  selectionInCell,
  syncAnnotation,
  writtenInCell,
} from "./util/data-exchange";
import { silentEscapes, typedEscapes, typedEscapesInHistory } from "./util/row-cells";

/**
 * The renderers that run inside a table-editor cell subview (issue #23). Without
 * this the cell showed raw source ($x^2$ instead of typeset math).
 *
 * This is a DOCUMENTED SUBSET, not the full renderers() aggregate, for three
 * reasons:
 *
 * - `renderTables` is excluded: a cell subview holds the ENTIRE document, so
 *   rendering tables would render the very table this cell belongs to — an
 *   infinite nesting of table widgets.
 * - `renderImages` is excluded: it resolves image paths through the main-process
 *   IPC (it imports `electron`), and this module is part of the shared editor
 *   core that browser test bundles compile — importing electron here would break
 *   them. Inline images therefore stay as source inside a cell.
 * - The block-level renderers (headings, tasks, horizontal rules, blockquotes,
 *   mermaid, tikz, pandoc divs, iframes) target block constructs that cannot
 *   occur inside a single table cell's inline content.
 *
 * What remains is the inline, electron-free set, gated by the same per-renderer
 * config toggles the main editor uses, and only in preview mode. The subview is
 * rebuilt whenever the table re-renders, so the config is captured at creation.
 */
function cellRenderers(cfg: EditorConfiguration): Extension[] {
  if (cfg.renderingMode !== "preview") {
    return [];
  }

  const ext: Extension[] = [renderCode];
  if (cfg.renderMath) {
    ext.push(renderMath);
  }
  if (cfg.renderEmphasis) {
    ext.push(renderEmphasis);
  }
  if (cfg.renderLinks) {
    ext.push(renderLinks);
  }
  if (cfg.renderCitations) {
    ext.push(renderCitations, renderReferenceChips, renderReferenceDefinitions);
  }
  if (cfg.renderPandoc) {
    ext.push(renderPandocAttributes);
  }
  return ext;
}

/**
 * A transaction filter that ensures that any changes made to the view that
 * don't come from the main view (i.e., are not synchronizing) are sanitized so
 * that they never exceed the cell's boundaries.
 */
const ensureBoundariesFilter = EditorState.transactionFilter.of((tr) => {
  if (tr.annotation(syncAnnotation) === true) {
    return tr; // Do not mess with synchronizing transactions
  }

  // NOTE: There are also cell boundaries written to the TD/TH's dataset, but
  // we can't use those since they strictly exclude *any* whitespace from the
  // cell's contents. This means that, would we use those to determine the
  // selection ranges, any time a user enters a space, this space would be
  // considered "out of the cell", and as such the user could not enter any
  // text afterwards. By looking at the hide-decorations (which are
  // constantly mapped through any changes and thus constitute a "moving
  // target") we can account for that. Basically, the hideDeco field "freezes"
  // the spaces outside of the table cell on editing, and therefore adds any
  // manually added space to the cell's content.

  // Here, we retrieve the boundaries from the given StateField. By mapping
  // only those through the ChangeSet and not recomputing the entire state
  // (e.g., by accessing tr.state), we keep the computational overhead small.
  // NOTE the associations (also in the hidden state updater)
  const [cellFrom, cellTo] = tr.startState.field(hiddenSpanField).cellRange;

  // TODO: Right now it works all adequately for our purposes. There is one
  // edge-case, though: The CodeMirror parser counts as TableCell contents
  // exclusively non-whitespace within the cell, and excludes any whitespace
  // before and after. This means that, if the user types a space, and then
  // attempts to write something, this would prevent this, as the cursor is
  // now outside of what is considered the cell range for CodeMirror. However,
  // it should be noted that the hide-decorations still accurately reflect the
  // proper boundaries (they include any whitespace that was in the cell
  // before the view got instantiated, but exclude any whitespace added to the
  // cell after the fact.)
  const mappedFrom = tr.changes.mapPos(cellFrom, -1, MapMode.TrackBefore);
  const mappedTo = tr.changes.mapPos(cellTo, 1, MapMode.TrackAfter);

  const wasDeleted = mappedFrom === null || mappedTo === null;

  if (wasDeleted) {
    return []; // Disallow this transaction
  }

  let newSelection = tr.selection;
  if (tr.selection !== undefined) {
    // Every range, not only the main selection, must stay inside the cell.
    // One range outside the cell clamps all ranges to the cell's bounds.
    const anyOutOfBounds = tr.selection.ranges.some(
      (range) => range.from < mappedFrom || range.to > mappedTo,
    );

    if (anyOutOfBounds) {
      const clampedRanges = tr.selection.ranges.map((range) => {
        const clampedAnchor = Math.max(mappedFrom, Math.min(mappedTo, range.anchor));
        const clampedHead = Math.max(mappedFrom, Math.min(mappedTo, range.head));
        return EditorSelection.range(clampedAnchor, clampedHead);
      });
      newSelection = EditorSelection.create(clampedRanges, tr.selection.mainIndex);
    }
  }

  if (tr.docChanged) {
    return writtenInCell(tr, [cellFrom, cellTo], false, newSelection);
  }
  return newSelection === tr.selection ? tr : { ...tr, selection: newSelection };
});

interface hiddenSpanState {
  decorations: DecorationSet;
  cellRange: [number, number];
}

/**
 * A StateField whose sole purpose is to hide the two stretches of content
 * before and after the table cell contents.
 */
export const hiddenSpanField = StateField.define<hiddenSpanState>({
  create(state) {
    // NOTE: Override using `init`! Otherwise this extension won't do much.
    return {
      decorations: Decoration.none,
      cellRange: [0, state.doc.length],
    };
  },
  update(value, tr) {
    if (!tr.docChanged) {
      return value;
    }
    // The assocs ensure that it's really an "outer" bound and any text
    // inserted in there stays within this cell range. If we didn't provide it,
    // inserting a character in an empty range (from === to) would cause that
    // inserted character to end up right to the `to`.
    const from = tr.changes.mapPos(value.cellRange[0], -1);
    const to = tr.changes.mapPos(value.cellRange[1], 1);
    // All but the cell is hidden, also what a change puts beside its line.
    return {
      decorations: createHiddenDecorations(tr.state.doc, { from, to }),
      cellRange: [from, to],
    };
  },
  provide: (f) => EditorView.decorations.from(f, (value) => value.decorations),
});

/**
 * Creates a set of four decorations that hide the spans before and after the
 * provided cell range. Provide the result of this function to the hiddenSpanField's init method.
 *
 * @param   {Text}                          doc        The document
 * @param   {{ from: number, to: number }}  cellRange  The cell range
 *
 * @return  {DecorationSet}                            The initial deco set
 */
function createHiddenDecorations(
  doc: Text,
  cellRange: { from: number; to: number },
): DecorationSet {
  const { from, to } = doc.lineAt(cellRange.from);
  // The table cell can be at the start/end of a line/document, and CodeMirror
  // does not allow atomic ranges where from === to. Therefore, conditional
  // ranges

  const decorations: Array<Range<Decoration>> = [];

  // 1: Block before
  if (from - 1 > 0) {
    decorations.push(Decoration.replace({ block: true, inclusive: true }).range(0, from - 1));
  }
  // 2: Line until cellRange.from
  if (cellRange.from > from) {
    decorations.push(
      Decoration.replace({ block: false, inclusive: false }).range(from, cellRange.from),
    );
  }
  // 3: Line after cellRange.to
  if (to > cellRange.to) {
    decorations.push(
      Decoration.replace({ block: false, inclusive: false }).range(cellRange.to, to),
    );
  }
  // 4: Block after
  if (doc.length > to + 1) {
    decorations.push(
      Decoration.replace({ block: true, inclusive: true }).range(to + 1, doc.length),
    );
  }

  return Decoration.set(decorations);
}

/**
 * Shows the text of a cell as the author typed it: a backslash that is there for
 * the row alone is hidden, and the caret takes it and its character as one. While
 * keys are commands of Vim, the backslash is a character as in the rest of the
 * document, because these commands count the characters of the document.
 *
 * @param   {EditorView}  mainView  The view of the document
 */
function textOfCell(mainView: EditorView): Extension {
  const hidden = Decoration.replace({});
  // The character has the color of the text around it, not that of an escape.
  const letter = Decoration.mark({
    attributes: { style: "--zettlr-editor-escape-color: currentcolor" },
  });
  const silentIn = (state: EditorState): number[] =>
    keysAreCommands(mainView.state)
      ? []
      : silentEscapes(state, state.field(hiddenSpanField).cellRange);

  return [
    ViewPlugin.fromClass(
      class {
        letters: DecorationSet = Decoration.none;
        characters: DecorationSet = Decoration.none;

        constructor(view: EditorView) {
          this.read(view.state);
        }

        update({ state }: ViewUpdate): void {
          this.read(state);
        }

        private read(state: EditorState): void {
          const silent = silentIn(state);
          this.letters = Decoration.set(
            silent.flatMap((pos) => [hidden.range(pos, pos + 1), letter.range(pos + 1, pos + 2)]),
          );
          this.characters = Decoration.set(silent.map((pos) => hidden.range(pos, pos + 2)));
        }
      },
      {
        decorations: ({ letters }) => letters,
        provide: (plugin) =>
          EditorView.atomicRanges.of((view) => view.plugin(plugin)?.characters ?? Decoration.none),
      },
    ),
    EditorView.clipboardOutputFilter.of((text, state) => {
      const { ranges } = state.selection;
      const source = ranges.map(({ from, to }) => state.sliceDoc(from, to)).join(state.lineBreak);
      if (text !== source) {
        return text; // The line of an empty selection, or one of several ranges
      }
      const silent = new Set(silentIn(state));
      return ranges
        .map(({ from, to }) =>
          Array.from({ length: to - from }, (_, at) => from + at)
            .filter((pos) => !silent.has(pos))
            .map((pos) => state.sliceDoc(pos, pos + 1))
            .join(""),
        )
        .join(state.lineBreak);
    }),
  ];
}

/**
 * The keys of a cell go to the input mode of the document first, as all keys of
 * the document do. While they are commands, the document keeps the keyboard.
 *
 * @param   {EditorView}  mainView  The view of the document
 */
function keysOfDocument(mainView: EditorView): Extension {
  return [
    Prec.highest(
      EditorView.domEventHandlers({
        keydown: (event) => mainView.state.facet(documentKeys)?.press(event) === true,
      }),
    ),
    EditorView.domEventObservers({
      focus: () => {
        if (keysAreCommands(mainView.state)) {
          mainView.focus();
        }
      },
    }),
  ];
}

/**
 * Creates and mounts a sub-EditorView within the provided targetCell.
 *
 * @param  {EditorView}      mainView        The main view
 * @param  {HTMLDivElement}  contentWrapper  The cell's content wrapper
 *
 * @return {EditorView}                      The mounted cell subview
 */
export function createSubviewForCell(
  mainView: EditorView,
  contentWrapper: HTMLDivElement,
  cellRange: { from: number; to: number },
): EditorView {
  const cfg: EditorConfiguration = JSON.parse(JSON.stringify(mainView.state.field(configField)));

  const state = EditorState.create({
    // Subviews always hold the entire document. This is to make synchronizing
    // updates between main and subviews faster and simpler. This should only
    // become a problem on very old computers for people working with 100MB
    // documents. This assumes that this would be an edge case. Note to future
    // me: "You knew there was going to be this guy who now keeps peskering me
    // because he can't edit his ten-million line JSON files without waiting
    // three seconds for the changes to be applied to his overweight text file."
    doc: mainView.state.doc,
    selection: selectionInCell(mainView.state.selection, [cellRange.from, cellRange.to]),
    extensions: [
      // A minimal set of extensions
      keysOfDocument(mainView),
      tableEditorKeymap(mainView, cfg.shortcuts),
      drawSelection({ drawRangeCursor: false, cursorBlinkRate: 1000 }),
      EditorState.allowMultipleSelections.of(true),
      // Add the configuration and preset it with whatever is in the main view.
      // The config field will automagically update since we forward any effects
      // to the subview.
      configField.init((_state) => cfg),
      themed(cfg.theme, useDarkModeEditor(cfg.darkMode, cfg.darkModeEditor)),
      syntaxHighlighting(defaultHighlightStyle),
      markdownSyntaxHighlighter(),
      EditorView.lineWrapping,
      markdownParser(), // TODO: Config?
      // Render inline content (math, emphasis, links, citations, …) inside the
      // cell the same way body text does (issue #23). Documented subset — see
      // cellRenderers.
      cellRenderers(cfg),
      // Two custom extensions that are required for the specific use-case of
      // this single-line minimal EditorView
      hiddenSpanField.init((s) => {
        return {
          decorations: createHiddenDecorations(s.doc, cellRange),
          cellRange: [cellRange.from, cellRange.to],
        };
      }),
      typedEscapes.init(() => mainView.state.field(typedEscapes)),
      ensureBoundariesFilter,
      textOfCell(mainView),
      EditorView.domEventHandlers(clickListeners(mainView)),
    ],
  });

  const cellEditors = mainView.plugin(cellEditorPlugin);
  if (cellEditors === null) {
    throw new Error("Cannot edit a table cell: the editor does not hold the cell editor plugin");
  }

  contentWrapper.innerHTML = "";
  delete contentWrapper.dataset.rendering;
  contentWrapper.classList.add("editing");
  const subview = new EditorView({
    state,
    parent: contentWrapper,
    // Route any updates to the main view. Apply those coming in from the main
    // view.
    dispatch: dispatchFromSubview(mainView),
  });
  cellEditors.add(subview);

  cellEditors.focusCell();

  return subview;
}

/** The plugin that owns the editor of a cell. */
const ownerOf = new WeakMap<EditorView, CellEditors>();

/**
 * Closes the editor of a cell. A main view that lost the focus to that editor
 * gets it back, so that the next key goes to the document.
 *
 * @param  {EditorView}  subview  The editor of the cell
 */
export function closeSubview(subview: EditorView): void {
  const owner = ownerOf.get(subview);
  if (owner === undefined) {
    throw new Error("Cannot close a table cell: no editor owns this cell editor");
  }
  owner.close(subview);
}

/**
 * Owns the cell editors of a main view. The main view and each cell editor hold
 * the same document, as the two views of CodeMirror's split view example do:
 * a transaction of the one goes to the other by reference.
 */
class CellEditors {
  private readonly open = new Set<EditorView>();

  constructor(private readonly mainView: EditorView) {}

  add(subview: EditorView): void {
    this.open.add(subview);
    ownerOf.set(subview, this);
  }

  /**
   * Takes the focus from the document to the cell that holds its caret. A
   * control outside of the document, such as the search field, keeps it, and so
   * does the document while its keys are commands. The DOM of the cell is
   * complete once the current task is done, and the next key comes after that.
   */
  focusCell(): void {
    queueMicrotask(() => {
      const focused = document.activeElement;
      const subview = this.editorAt(this.mainView.state.selection.main.head);
      if (
        subview !== undefined &&
        !subview.hasFocus &&
        !keysAreCommands(this.mainView.state) &&
        (focused === document.body || this.mainView.contentDOM.contains(focused))
      ) {
        subview.focus();
      }
    });
  }

  /** Gives the keyboard to the document or to the cell, after a change of mode. */
  keysChanged(): void {
    for (const subview of this.open) {
      subview.dispatch({ annotations: syncAnnotation.of(true) });
    }
    const inCell = [...this.open].some((subview) => subview.hasFocus);
    if (inCell && keysAreCommands(this.mainView.state)) {
      this.mainView.focus();
    } else {
      this.focusCell();
    }
  }

  /**
   * Where a caret goes on the lines that the text of its cell wraps to.
   *
   * @param   {SelectionRange}  caret    The caret, with the column that it keeps
   * @param   {boolean}         forward  Whether the caret goes down
   *
   * @return  {SelectionRange|undefined}  The caret, or undefined from the last
   *                                      or first line, and from everywhere else
   */
  caretInCell(caret: SelectionRange, forward: boolean): SelectionRange | undefined {
    const subview = this.editorAt(caret.head);
    if (subview === undefined) {
      return undefined;
    }
    const [from, to] = subview.state.field(hiddenSpanField).cellRange;
    const lineEdge = subview.moveToLineBoundary(caret, forward).head;
    if (forward ? lineEdge >= to : lineEdge <= from) {
      return undefined;
    }
    // Each of the two editors measures the column from its own left edge.
    const textLeft = this.mainView.contentDOM.getBoundingClientRect().left;
    const cellLeft = subview.contentDOM.getBoundingClientRect().left;
    const column = caret.goalColumn;
    const start = EditorSelection.cursor(
      caret.head,
      caret.assoc || undefined,
      undefined,
      column === undefined ? undefined : column + textLeft - cellLeft,
    );
    const { head, assoc } = subview.moveVertically(start, forward);
    return EditorSelection.cursor(head, assoc < 0 ? -1 : 1, undefined, column);
  }

  /** The place in the window of a position in the cell that is open. */
  coordsAt(pos: number, side: -1 | 1): Rect | null {
    return this.editorAt(pos)?.coordsAtPos(pos, side) ?? null;
  }

  /** The text that the open cell with a position shows. */
  rangeAt(pos: number): [number, number] | undefined {
    return this.editorAt(pos)?.state.field(hiddenSpanField).cellRange;
  }

  private editorAt(pos: number): EditorView | undefined {
    return [...this.open].find((cell) => {
      const [from, to] = cell.state.field(hiddenSpanField).cellRange;
      return from <= pos && pos <= to;
    });
  }

  close(subview: EditorView): void {
    const hadFocus = subview.hasFocus;
    this.open.delete(subview);
    subview.dom.parentElement?.classList.remove("editing");
    subview.destroy();
    if (hadFocus) {
      // The main view draws its document at this moment. The next key comes
      // after this, and a cell editor that opens next takes the focus.
      queueMicrotask(() => {
        if (this.mainView.dom.isConnected && document.activeElement === document.body) {
          this.mainView.focus();
        }
      });
    }
  }

  /**
   * A change that comes from elsewhere and reaches over an edge of the cell,
   * such as an undone row or a table that another program wrote, leaves the
   * editor without its cell, so it closes. The drawn table opens one again for
   * the cell that holds the caret.
   */
  update(update: ViewUpdate): void {
    for (const subview of this.open) {
      for (const tr of update.transactions) {
        const { cellRange } = subview.state.field(hiddenSpanField);
        if (leavesCell(tr, cellRange)) {
          this.close(subview);
          break;
        }
        maybeDispatchToSubview(subview, cellRange, tr);
      }
    }
  }

  destroy(): void {
    for (const subview of this.open) {
      this.close(subview);
    }
  }
}

export const cellEditorPlugin = ViewPlugin.fromClass(CellEditors, {
  provide: () => typedEscapesInHistory,
  eventObservers: {
    // A panel or a menu that closes gives the focus to the document.
    focus() {
      this.focusCell();
    },
  },
});
