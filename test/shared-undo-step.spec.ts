/**
 * An edit of several documents, such as the rename of a label, is one step of
 * the undo history of each open one, whichever editor made it, took it back or
 * made it again (#339).
 */

import { strict as assert } from "node:assert";
import { getSyncedVersion, receiveUpdates, sendableUpdates } from "@codemirror/collab";
import { redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import {
  ChangeSet,
  type ChangeSpec,
  EditorState,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
import { sharedStepEffect } from "@common/util/serialize-change-set";
import type { SharedStep } from "@dts/common/documents";
import { documentAuthority } from "source/common/modules/markdown-editor/plugins/remote-doc";
import { undoHistory } from "source/common/modules/markdown-editor/util/undo-history";

/** One editor of a document, and the authority that gives it the steps of others. */
class Editor {
  state: EditorState;
  /** The steps that the editor's own undo and redo made. */
  readonly steps: SharedStep[] = [];
  private time = 0;

  constructor(doc: string) {
    this.state = EditorState.create({ doc, extensions: [undoHistory(), documentAuthority(0)] });
  }

  get text(): string {
    return this.state.doc.toString();
  }

  private dispatch(spec: TransactionSpec): void {
    this.time += 1000; // Each act is a step of its own
    this.state = this.state.update(
      { ...spec, sequential: true },
      { annotations: Transaction.time.of(this.time) },
    ).state;
  }

  type(from: number, insert: string, to = from): void {
    this.dispatch({ changes: { from, to, insert }, userEvent: "input.type" });
  }

  /** The part of a step in this document, from the authority. */
  receive(step: SharedStep, changes: ChangeSpec): void {
    this.confirm();
    this.state = receiveUpdates(this.state, [
      {
        clientID: "reference-rename",
        changes: ChangeSet.of(changes, this.state.doc.length),
        effects: [sharedStepEffect.of(step)],
      },
    ]).state;
  }

  /** The authority has every edit of the editor. */
  confirm(): void {
    const own = sendableUpdates(this.state);
    if (own.length > 0) {
      this.state = receiveUpdates(this.state, own).state;
      assert.equal(sendableUpdates(this.state).length, 0);
      assert.ok(getSyncedVersion(this.state) >= own.length);
    }
  }

  run(command: typeof undo): boolean {
    return command({
      state: this.state,
      dispatch: (tr) => {
        this.state = tr.state;
        for (const effect of tr.effects) {
          if (effect.is(sharedStepEffect)) {
            this.steps.push(effect.value);
          }
        }
      },
    });
  }

  /** Every text that an undo until nothing is left goes through. */
  undoAll(): string[] {
    const texts: string[] = [];
    while (this.run(undo)) {
      texts.push(this.text);
    }
    return texts;
  }
}

const DEFINITION = "# One {#sec:one}\n\nSee @sec:one.\n";
const KEY_END = DEFINITION.indexOf("one}") + 3;

/** The places of a word in a text, changed to another one. */
function replaced(text: string, word: string, by: string): ChangeSpec[] {
  return [...text.matchAll(new RegExp(`${word}\\b`, "g"))].map(({ index }) => ({
    from: index,
    to: index + word.length,
    insert: by,
  }));
}

describe("An edit of several documents in the undo history (#339)", function () {
  it("is one step after the key that the author typed, and no text comes that was not there", function () {
    const editor = new Editor(DEFINITION);
    editor.type(KEY_END, "q");
    const typed = editor.text;
    editor.receive(
      { id: "r", change: "apply", kind: "workspace-edit" },
      replaced(typed, "@sec:one", "@sec:oneq"),
    );
    const renamed = editor.text;
    assert.equal(renamed, "# One {#sec:oneq}\n\nSee @sec:oneq.\n");

    assert.deepEqual(editor.undoAll(), [typed, DEFINITION]);
    assert.deepEqual(editor.steps, [{ id: "r", change: "undo", kind: "workspace-edit" }]);
    editor.run(redo);
    editor.run(redo);
    assert.equal(editor.text, renamed);
    assert.deepEqual(editor.steps.at(-1), { id: "r", change: "redo", kind: "workspace-edit" });
  });

  it("is a step of a document that has no place of its own", function () {
    const text = "# One {#sec:one}\n";
    const editor = new Editor(text);
    editor.type(KEY_END, "q");
    editor.receive({ id: "r", change: "apply", kind: "workspace-edit" }, []);

    editor.run(undo);
    assert.equal(editor.text, "# One {#sec:oneq}\n");
    assert.deepEqual(editor.steps, [{ id: "r", change: "undo", kind: "workspace-edit" }]);
    editor.run(undo);
    assert.equal(editor.text, text);
  });

  it("leaves the history when another editor takes it back, and comes back with its redo", function () {
    const editor = new Editor("See @a.\n");
    editor.receive(
      { id: "r", change: "apply", kind: "workspace-edit" },
      replaced("See @a.\n", "@a", "@bb"),
    );
    editor.type(editor.text.length, "More.");

    editor.receive(
      { id: "r", change: "undo", kind: "workspace-edit" },
      replaced(editor.text, "@bb", "@a"),
    );
    assert.equal(editor.text, "See @a.\nMore.");
    assert.equal(undoDepth(editor.state), 1, "only the typing is left to undo");

    editor.receive(
      { id: "r", change: "redo", kind: "workspace-edit" },
      replaced(editor.text, "@a", "@bb"),
    );
    assert.equal(editor.text, "See @bb.\nMore.");
    assert.deepEqual([undoDepth(editor.state), redoDepth(editor.state)], [2, 0]);
    assert.deepEqual(editor.undoAll(), ["See @a.\nMore.", "See @a.\n"]);
    assert.deepEqual(editor.steps, [{ id: "r", change: "undo", kind: "workspace-edit" }]);
  });

  it("is not in the typing around it", function () {
    const editor = new Editor("@a");
    editor.type(2, "x");
    editor.receive(
      { id: "r", change: "apply", kind: "workspace-edit" },
      { from: 0, to: 2, insert: "@b" },
    );
    editor.type(3, "y");
    assert.deepEqual(editor.undoAll(), ["@bx", "@ax", "@a"]);
  });

  it("an undo until nothing is left gives the first text, whatever the other editors did", function () {
    let seed = 7;
    const random = (below: number): number => {
      seed = (seed * 48271) % 2147483647;
      return seed % below;
    };
    for (let round = 0; round < 300; round++) {
      const first = "aa @k bb @k cc @k dd";
      const editor = new Editor(first);
      let isApplied: boolean | undefined;
      for (let act = 0; act < 14; act++) {
        const kind = random(7);
        if (kind < 3) {
          // Typing and deletion outside the places of the rename
          const places = [...editor.text.matchAll(/[a-z ]/g)]
            .map(({ index }) => index)
            .filter((index) => !/@|k|l/.test(editor.text.slice(Math.max(0, index - 2), index + 1)));
          const at = places[random(places.length)];
          editor.type(at, random(3) === 0 ? "" : "xyz"[random(3)], at + random(2));
        } else if (kind === 3) {
          editor.run(undo);
        } else if (kind === 4) {
          editor.run(redo);
        } else if (isApplied === undefined) {
          editor.receive(
            { id: "r", change: "apply", kind: "workspace-edit" },
            replaced(editor.text, "@k", "@lll"),
          );
          isApplied = true;
        } else {
          const undoes = editor.text.includes("@lll");
          editor.receive(
            { id: "r", change: undoes ? "undo" : "redo", kind: "workspace-edit" },
            undoes ? replaced(editor.text, "@lll", "@k") : replaced(editor.text, "@k", "@lll"),
          );
        }
      }
      editor.undoAll();
      assert.equal(editor.text, first, `round ${round}`);
    }
  });
});
