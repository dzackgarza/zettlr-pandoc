/**
 * Page Up and Page Down, one movement for each picture.
 *
 * A held key comes again and again, also while the page of the last one is
 * still being drawn. The browser handles waiting keys before it paints. So if
 * a page takes about as long as the next key, the editor turns page after page
 * and the author sees none of them, and it goes on after the key is released.
 *
 * Chromium has solved this for the wheel and the mouse: it gives a page the
 * events that came since the last frame as one, with the sum of their
 * distances, in the frame that shows them. A page of the text is as much
 * movement as that. A press turns the page at once. The presses of a held key
 * wait for the next frame and turn their pages together there. So each page
 * that is drawn is seen.
 *
 * What the caret comes to by a page stays drawn, and no panel opens for it:
 * see `revealingSelectionField`.
 */
import { EditorSelection, type SelectionRange, type StateEffect } from "@codemirror/state";
import { type Command, EditorView, ViewPlugin } from "@codemirror/view";
import { PAGE_USER_EVENT } from "@dzack/pandoc-editor/util/revealing-selection";

/** What a page is for this view: its height, and the free place around it. */
function pageOf(view: EditorView): { height: number; top: number; bottom: number } {
  const { top, bottom } = view.scrollDOM.getBoundingClientRect();
  const margins = view.state.facet(EditorView.scrollMargins).map((margins) => margins(view));
  const above = Math.max(0, ...margins.map((margin) => margin?.top ?? 0));
  const below = Math.max(0, ...margins.map((margin) => margin?.bottom ?? 0));
  const height = view.scrollDOM.clientHeight - above - below;
  return {
    // Two lines of the last page stay in sight at its edge.
    height: Math.max(view.defaultLineHeight, height - 5),
    top: top + above,
    bottom: bottom - below,
  };
}

/** Moves the caret, or the end of the selection, by so many pages (up: < 0). */
function turnPages(view: EditorView, pages: number, extend: boolean): void {
  const { state } = view;
  const forward = pages > 0;
  const page = pageOf(view);
  const move = (range: SelectionRange): SelectionRange => {
    if (!extend && !range.empty) {
      return EditorSelection.cursor(forward ? range.to : range.from);
    }
    // A selection made without a direction gets the one of the first movement.
    const turned =
      extend && range.undirectional && range.head >= range.anchor !== forward
        ? EditorSelection.range(range.head, range.anchor)
        : range;
    const head = view.moveVertically(turned, forward, page.height * Math.abs(pages));
    return extend
      ? EditorSelection.range(
          turned.anchor,
          head.head,
          head.goalColumn,
          head.bidiLevel ?? undefined,
          head.assoc,
        )
      : head;
  };
  const selection = EditorSelection.create(
    state.selection.ranges.map(move),
    state.selection.mainIndex,
  );
  if (selection.eq(state.selection)) {
    return;
  }
  // The caret keeps its height in the window, as in Vim and CodeMirror.
  const effects: StateEffect<unknown>[] = [];
  const caret = extend ? null : view.coordsAtPos(state.selection.main.head);
  if (caret !== null && caret.top > page.top && caret.bottom < page.bottom) {
    const { head } = selection.main;
    effects.push(EditorView.scrollIntoView(head, { y: "start", yMargin: caret.top - page.top }));
  }
  view.dispatch({ selection, effects, scrollIntoView: true, userEvent: PAGE_USER_EVENT });
}

class PageMoves {
  /** The pages that the next frame turns, and the frame if one is asked for. */
  private pages = 0;
  private extend = false;
  private frame: number | null = null;
  /** The key that is down now came again without a release. */
  private held = false;

  constructor(private readonly view: EditorView) {}

  press(pages: number, extend: boolean): void {
    if (extend !== this.extend) {
      this.turn();
    }
    this.extend = extend;
    this.pages += pages;
    if (this.held) {
      this.turnInNextFrame();
    } else {
      this.turn();
    }
  }

  /** A key goes down. All but the next press of a held key need the new place. */
  key(event: KeyboardEvent): void {
    this.held = event.repeat;
    if (!event.repeat) {
      this.turn();
    }
  }

  /** Turns the pages that wait, before anything that needs the new place. */
  turn(): void {
    const { pages } = this;
    this.pages = 0;
    if (pages !== 0) {
      turnPages(this.view, pages, this.extend);
    }
  }

  destroy(): void {
    if (this.frame !== null) {
      cancelAnimationFrame(this.frame);
    }
  }

  private turnInNextFrame(): void {
    this.frame ??= requestAnimationFrame(() => {
      this.frame = null;
      if (this.pages !== 0) {
        this.turn();
        // A turn draws the lines of the new page, and the scroll position
        // follows in the next measure. CodeMirror asks a new frame for it,
        // and this frame would show the old place without its lines. So the
        // measure is made here. A question for coordinates makes it.
        this.view.coordsAtPos(this.view.state.selection.main.head);
      }
    });
  }
}

const pageMoves = ViewPlugin.fromClass(PageMoves, {
  eventObservers: {
    keydown(event) {
      this.key(event);
    },
    mousedown() {
      this.turn();
    },
  },
});

export const pageMovesExtension = pageMoves.extension;

/** Turns so many pages (up: < 0; a part of a page: 0.5) as a press of a key does. */
export function turnPagesByKey(view: EditorView, pages: number, extend: boolean): void {
  view.plugin(pageMoves)?.press(pages, extend);
}

const pageCommand =
  (pages: number, extend: boolean): Command =>
  (view) => {
    turnPagesByKey(view, pages, extend);
    return true;
  };

export const cursorPageUp = pageCommand(-1, false);
export const cursorPageDown = pageCommand(1, false);
export const selectPageUp = pageCommand(-1, true);
export const selectPageDown = pageCommand(1, true);
