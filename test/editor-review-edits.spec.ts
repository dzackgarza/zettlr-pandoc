/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The review of a document that the author edits
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     The editor maps the pending review changes through each
 *                  edit, and the provider maps them on its side. The edited
 *                  editor shows what a new editor shows for the suggestions
 *                  of the provider.
 *
 * END HEADER
 */

import "./provision-renderer-window-seams";
import { type ChangeSpec, EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { ReviewSuggestionView } from "@dzack/pandoc-editor/types/review-diff";
import { rangeInPreviewSuppression } from "@dzack/pandoc-editor/util/range-in-preview-suppression";
import { revealingSelectionField } from "@dzack/pandoc-editor/util/revealing-selection";
import { strict as assert } from "assert";
import { collaborationControls } from "source/common/modules/markdown-editor/plugins/collaboration-controls";
import {
  getReviewChunks,
  reviewChunksExtension,
  reviewSuggestionsInRange,
} from "source/common/modules/markdown-editor/plugins/review-chunks";
import { mapSuggestionThroughChanges } from "source/common/util/review-suggestion-anchors";

const noHost = (_dom: HTMLElement): (() => void) => {
  return () => {};
};

describe("A review after a sequence of edits", function () {
  const WORKING = [
    "# Review",
    "",
    "alpha proposed text",
    "",
    "bravo proposed first half",
    "bravo proposed second half",
    "",
    "charlie keeps its words",
    "",
    "delta end",
  ].join("\n");

  function at(text: string, occurrence = 0): number {
    let from = -1;
    for (let i = 0; i <= occurrence; i++) {
      from = WORKING.indexOf(text, from + 1);
    }
    assert.notEqual(from, -1, `fixture text not found: ${text}`);
    return from;
  }

  function suggestions(): ReviewSuggestionView[] {
    const alpha = at("proposed");
    const bravo = at("proposed", 1);
    const charlie = at("keeps");
    const delta = at("end");
    return [
      {
        suggestionId: "alpha",
        removedText: "old",
        anchors: [{ from: alpha, to: alpha + "proposed".length }],
        seam: alpha,
        description: "alpha",
      },
      {
        suggestionId: "bravo",
        removedText: "",
        anchors: [{ from: bravo, to: at("second half") + "second half".length }],
        seam: bravo,
        description: "bravo",
      },
      {
        suggestionId: "charlie",
        removedText: "removed words ",
        anchors: [],
        seam: charlie,
        description: "charlie",
      },
      {
        suggestionId: "delta",
        removedText: "",
        anchors: [{ from: delta, to: delta + "end".length }],
        seam: delta,
        description: "delta",
      },
    ];
  }

  function extensions(review: ReviewSuggestionView[]): Extension[] {
    return [
      revealingSelectionField,
      reviewChunksExtension({ suggestions: review }),
      collaborationControls(noHost),
    ];
  }

  function shown(state: EditorState): unknown {
    const marks: string[] = [];
    for (const source of state.facet(EditorView.decorations)) {
      if (typeof source === "function") {
        continue;
      }
      const cursor = source.iter();
      while (cursor.value !== null) {
        const spec = cursor.value.spec;
        const kind = spec.widget !== undefined ? spec.widget.constructor.name : String(spec.class);
        marks.push(`${cursor.from}-${cursor.to}:${kind}`);
        cursor.next();
      }
    }
    const lines: boolean[] = [];
    const touching: string[][] = [];
    for (let number = 1; number <= state.doc.lines; number++) {
      const line = state.doc.line(number);
      lines.push(rangeInPreviewSuppression(state, line.from, line.to));
      touching.push(
        reviewSuggestionsInRange(state, line.from, line.to).map(
          (suggestion) => suggestion.suggestionId,
        ),
      );
    }
    return { chunks: getReviewChunks(state), marks: marks.sort(), lines, touching };
  }

  it("shows what a new editor shows for the suggestions that the provider maps", function () {
    const edits: Array<(doc: string) => ChangeSpec> = [
      (doc) => ({ from: doc.indexOf("Review"), insert: "A " }),
      (doc) => ({ from: doc.indexOf("proposed") + 4, insert: "OWNER" }),
      (doc) => ({ from: doc.indexOf("bravo"), insert: "\n" }),
      (doc) => ({
        from: doc.indexOf("end"),
        to: doc.indexOf("end") + "end".length,
        insert: "stop",
      }),
      (doc) => ({ from: doc.indexOf("text"), to: doc.indexOf("first") }),
      (doc) => ({ from: doc.indexOf("keeps"), insert: "now " }),
    ];
    let state = EditorState.create({ doc: WORKING, extensions: extensions(suggestions()) });
    let provider = suggestions();
    for (const edit of edits) {
      const changes = state.changes(edit(state.doc.toString()));
      state = state.update({ changes }).state;
      provider = provider.flatMap((suggestion) => {
        const mapped = mapSuggestionThroughChanges(suggestion, changes);
        return mapped.destroyed
          ? []
          : [{ ...suggestion, anchors: mapped.anchors, seam: mapped.seam }];
      });
      const fresh = EditorState.create({
        doc: state.doc,
        extensions: extensions(provider),
      });
      assert.deepEqual(shown(state), shown(fresh));
    }
  });
});
