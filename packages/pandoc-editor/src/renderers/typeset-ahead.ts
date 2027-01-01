/**
 * Has the host typeset the equations around the page, the near ones first, as
 * many as the host keeps.
 *
 * An equation that is typeset when it comes into the page is drawn with its
 * line. The line has its height at once, and no line moves later. The notebook
 * editor of Visual Studio Code renders the cells outside its page in idle
 * periods for the same reason (`_backgroundMarkdownRendering`).
 */

import type { DecorationSet, EditorView, PluginValue, ViewUpdate } from "@codemirror/view";
import { ViewPlugin, type WidgetType } from "@codemirror/view";
import { requireEditorHost } from "../host";
import { changedTexCommands } from "../util/document-tex-commands";
import { cancelWorkAhead, workAhead } from "../util/draw-after-text";
import { syntaxTreeChanged } from "../util/visible-syntax-nodes";
import { blockWidgets, rendererWidget } from "./base-renderer";
import type { Equation } from "./draw-equation";

/**
 * The equations that the host has in hand at a time. The window asks for the
 * next one in an idle period, and the host has enough to do until then.
 */
const REQUESTED_AT_ONCE = 16;

/** The equations of a document from a page outwards, a page at a time. */
function* equationsAround(
  widgets: DecorationSet,
  length: number,
  page: { from: number; to: number },
  equationOf: (widget: WidgetType) => Equation | null,
): Generator<Equation> {
  function within(from: number, to: number): Equation[] {
    const equations: Equation[] = [];
    widgets.between(from, to, (_from, _to, decoration) => {
      const widget = rendererWidget(decoration);
      const equation = widget === null ? null : equationOf(widget);
      if (equation !== null) {
        equations.push(equation);
      }
    });
    return equations;
  }

  let { from, to } = page;
  const size = Math.max(1, to - from);
  yield* within(from, to);
  while (from > 0 || to < length) {
    const below = Math.min(length, to + size);
    yield* within(to, below);
    to = below;
    const above = Math.max(0, from - size);
    yield* within(above, from).reverse();
    from = above;
  }
}

/** `equationOf` names the equation that a widget shows, or null. */
export function typesetAhead(equationOf: (widget: WidgetType) => Equation | null) {
  return ViewPlugin.fromClass(
    class implements PluginValue {
      private readonly warmUp: Iterator<() => void>;
      private equations: Iterator<Equation> | null = null;
      private readonly prepared = new Set<string>();
      /** The requests that the host has in hand. */
      private readonly requested = new Set<{ end: () => void }>();

      constructor(private readonly view: EditorView) {
        this.warmUp = requireEditorHost(view.state).math.warmUp.values();
        workAhead(this.step);
      }

      update(update: ViewUpdate): void {
        // An equation that the author writes is typeset when it is drawn.
        const others = !update.docChanged && (update.viewportChanged || syntaxTreeChanged(update));
        if (others || changedTexCommands(update.startState, update.state).length > 0) {
          this.startAgain();
          workAhead(this.step);
        }
      }

      destroy(): void {
        cancelWorkAhead(this.step);
        this.startAgain();
      }

      private startAgain(): void {
        this.equations = null;
        for (const request of this.requested) {
          request.end();
        }
        this.requested.clear();
      }

      private readonly step = (): boolean => {
        const piece = this.warmUp.next();
        if (piece.done !== true) {
          piece.value();
          return true;
        }

        if (this.requested.size >= REQUESTED_AT_ONCE) {
          return false;
        }
        const { state, viewport } = this.view;
        if (this.equations === null) {
          this.prepared.clear();
          this.equations = equationsAround(
            blockWidgets(state),
            state.doc.length,
            viewport,
            equationOf,
          );
        }
        const { math } = requireEditorHost(state);
        const next = this.equations.next();
        if (next.done === true || this.prepared.size >= math.capacity) {
          return false;
        }
        const { source, mode, definitions } = next.value;
        this.prepared.add([mode, definitions, source].join("\0"));
        const request = { end: () => {} };
        this.requested.add(request);
        request.end = math.prepare(source, mode, definitions, "ahead", () => {
          this.requested.delete(request);
          workAhead(this.step);
        });
        return true;
      };
    },
  );
}
