/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        serverValue
 * CVM-Role:        Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A value that the language server derives from the text of a
 *                  document, in the state of the document. A view asks for it when
 *                  it shows the document and when the author pauses after a change,
 *                  as the outline of VS Code does. Until the answer, the state has
 *                  the value of the text before, also when the document reloads.
 *
 * END HEADER
 */

import {
  type EditorState,
  type Extension,
  StateEffect,
  type StateEffectType,
  StateField,
} from "@codemirror/state";
import { type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { reportError } from "@common/util/error-reporting";
import { type EditorRequests, languageDocument } from "./language-document";

export interface ServerValue<Value> {
  /** The value, or undefined before the first answer. */
  field: StateField<Value | undefined>;
  /** Carries an answer of the server into the state. */
  received: StateEffectType<Value>;
  /** Has the server asked again although the text did not change. */
  outdated: StateEffectType<null>;
  /** Carries the value of a state into the state that replaces it at a reload. */
  carriedFrom: (state: EditorState) => Array<StateEffect<unknown>>;
  extension: Extension;
}

/**
 * @param  {Function}  ask    Asks the server; the result is undefined when the
 *                            document has another text by then
 * @param  {number}    delay  The time without a change after which a view
 *                            asks, in milliseconds
 */
export function serverValue<Value>(
  ask: (document: EditorRequests) => Promise<Value | undefined>,
  delay: number,
): ServerValue<Value> {
  const received = StateEffect.define<Value>();
  const outdated = StateEffect.define<null>();
  const field = StateField.define<Value | undefined>({
    create: () => undefined,
    update(value, { effects }) {
      for (const effect of effects) {
        if (effect.is(received)) {
          value = effect.value;
        }
      }
      return value;
    },
  });
  const asking = ViewPlugin.fromClass(
    class {
      private timer: ReturnType<typeof setTimeout> | undefined;
      private shown = true;

      constructor(private readonly view: EditorView) {
        this.askAfter(0);
      }

      update({ docChanged, transactions }: ViewUpdate): void {
        if (
          docChanged ||
          transactions.some(({ effects }) => effects.some((effect) => effect.is(outdated)))
        ) {
          this.askAfter(delay);
        }
      }

      destroy(): void {
        this.shown = false;
        clearTimeout(this.timer);
      }

      private askAfter(wait: number): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          this.ask().catch((failure: Error) => reportError(failure));
        }, wait);
      }

      private async ask(): Promise<void> {
        const document = this.view.state.facet(languageDocument)();
        const value = document === null ? undefined : await ask(document);
        if (value !== undefined && this.shown) {
          this.view.dispatch({ effects: received.of(value) });
        }
      }
    },
  );
  return {
    field,
    received,
    outdated,
    carriedFrom: (state) => {
      const value = state.field(field, false);
      return value === undefined ? [] : [received.of(value)];
    },
    extension: [field, asking],
  };
}
