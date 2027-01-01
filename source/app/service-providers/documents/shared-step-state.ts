/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        What a shared step of the undo history changed
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A load of the file and a decision on a proposed change are
 *                  steps of the undo history of the editor (`SharedStep`).
 *                  The history holds their text. What else they changed, the
 *                  states of the proposed changes, the anchors of the
 *                  annotations and the file that the document was compared
 *                  with, is here: the state before the step and the state
 *                  after it. An undo goes to the first, a redo to the second.
 *
 *                  Edits that the author made after the step stay, as in the
 *                  history: what the step changed is moved over them, and
 *                  what the author decided in another way since is kept.
 *
 *                  Nothing here changes what it is given.
 *
 * END HEADER
 */

import type { ChangeSet, Text } from "@codemirror/state";
import { mapAnnotationThroughChanges } from "@common/util/annotation-anchors";
import { boundedChangesBetween } from "@common/util/text-changes";
import type { ActiveReviewState, ReviewSuggestion } from "@dts/common/review-domain";
import type {
  AnnotationAnchor,
  AnnotationSet,
  TextAnnotation,
} from "@dzack/pandoc-editor/types/annotation-domain";
import { prepareAnnotationMappingThroughOwnerEdit } from "./annotation-transitions";
import {
  type AgentEventDraft,
  cloneReview,
  mapSuggestionAnchors,
  reviewAfterOwnerEdit,
} from "./review-transitions";

/** The state of a document that its text does not hold, and the text that its anchors index. */
export interface StepState {
  text: Text;
  review: ActiveReviewState | undefined;
  annotations: AnnotationSet;
  /** The hash of the text of the file that the document was last compared with. */
  diskFenceSha256: string | undefined;
}

export interface StepRecord {
  before: StepState;
  after: StepState;
}

/** The state after an undo or a redo of a step, and what the agents are told of it. */
export interface SteppedState extends StepState {
  events: AgentEventDraft[];
}

/** The change from one text to another: none when they are equal, as they mostly are. */
function changesFrom(text: Text, next: Text): ChangeSet | undefined {
  return text.eq(next) ? undefined : boundedChangesBetween(text.toString(), next.toString());
}

function proposedSuggestions(review: ActiveReviewState): number {
  return review.suggestions.filter(({ state }) => state === "proposed").length;
}

/** A suggestion with its anchors in the text that `changes` gives. */
function movedSuggestion(
  suggestion: ReviewSuggestion,
  changes: ChangeSet | undefined,
): ReviewSuggestion {
  const moved = [{ ...suggestion }];
  if (changes !== undefined) {
    mapSuggestionAnchors(moved, changes);
  }
  return moved[0];
}

/**
 * The review after the step. Each suggestion whose state the step changed, and
 * nothing since, has the state that the step takes it to. Answers undefined
 * when there is none: the step is then an edit of the author for the review.
 */
function steppedReview(
  review: ActiveReviewState,
  from: StepState,
  to: StepState,
  changes: ChangeSet,
  nextText: Text,
): ActiveReviewState | undefined {
  if (from.review?.reviewId !== review.reviewId || to.review?.reviewId !== review.reviewId) {
    return undefined;
  }
  const left = new Map(from.review.suggestions.map((item) => [item.suggestionId, item.state]));
  const wanted = new Map(
    to.review.suggestions
      .filter(
        ({ suggestionId, state }) => left.has(suggestionId) && left.get(suggestionId) !== state,
      )
      .map((suggestion) => [suggestion.suggestionId, suggestion]),
  );
  const isWanted = ({ suggestionId, state }: ReviewSuggestion): boolean =>
    wanted.has(suggestionId) && left.get(suggestionId) === state;
  if (!review.suggestions.some(isWanted)) {
    return undefined;
  }

  const sinceStep = changesFrom(to.text, nextText);
  // The anchors of a frozen review index its own text, which becomes the
  // text after the step.
  const sinceReview = review.invalidated
    ? boundedChangesBetween(review.frozenText, nextText.toString())
    : changes;
  const next = cloneReview(review);
  next.suggestions = next.suggestions.map((suggestion) =>
    isWanted(suggestion)
      ? movedSuggestion(wanted.get(suggestion.suggestionId)!, sinceStep)
      : movedSuggestion(suggestion, sinceReview),
  );
  next.generation += 1;
  return next.invalidated ? { ...next, frozenText: nextText.toString() } : next;
}

/**
 * The review that a save ended after the step, open again, because the step
 * leaves it a suggestion to decide on. Writer gives a change back in the same
 * way when the document was saved after the decision.
 */
function reopenedReview(
  ended: ActiveReviewState,
  from: StepState,
  to: StepState,
  changes: ChangeSet,
  nextText: Text,
  diskFenceSha256: string,
): ActiveReviewState | undefined {
  const { frozenText: _frozenText, ...fields } = { frozenText: "", ...ended };
  const live: ActiveReviewState = { ...fields, invalidated: false, diskFenceSha256 };
  const next = steppedReview(live, from, to, changes, nextText);
  return next === undefined || proposedSuggestions(next) === 0 ? undefined : next;
}

function sameAnchor(a: AnnotationAnchor, b: AnnotationAnchor): boolean {
  if (a.state === "range") {
    return b.state === "range" && a.from === b.from && a.to === b.to;
  }
  return a.state === "point" ? b.state === "point" && a.at === b.at : b.state === a.state;
}

/**
 * The annotations after the step. An anchor that the step changed, and that
 * the author did not set again since, is the one that the step takes it to;
 * each other anchor moves with the edit.
 */
function steppedAnnotations(
  now: StepState,
  from: StepState,
  to: StepState,
  changes: ChangeSet,
  nextText: Text,
  reopened: ActiveReviewState | undefined,
): { annotations: AnnotationSet; events: AgentEventDraft[] } {
  const plan = prepareAnnotationMappingThroughOwnerEdit(now.annotations, changes);
  const moved = plan?.nextAnnotations ?? now.annotations;
  const left = new Map(from.annotations.items.map((item) => [item.annotationId, item]));
  const wanted = new Map(to.annotations.items.map((item) => [item.annotationId, item]));
  const untilNow = changesFrom(from.text, now.text);
  const untilNext = changesFrom(to.text, nextText);
  const through = (anchor: AnnotationAnchor, edit: ChangeSet | undefined): AnnotationAnchor =>
    edit === undefined ? anchor : mapAnnotationThroughChanges(anchor, edit).anchor;

  let changed = false;
  const items = moved.items.map((item, index): TextAnnotation => {
    const a = left.get(item.annotationId)?.anchor;
    const b = wanted.get(item.annotationId);
    let next = item;
    if (
      a !== undefined &&
      b !== undefined &&
      !sameAnchor(a, b.anchor) &&
      sameAnchor(now.annotations.items[index].anchor, through(a, untilNow))
    ) {
      const anchor = through(b.anchor, untilNext);
      next = sameAnchor(anchor, item.anchor) ? item : { ...item, anchor };
    }
    // The outcome that the end of the review gave to a proposal of it is open
    // again with the review.
    if (reopened !== undefined && b !== undefined) {
      const proposalActions = next.proposalActions.map((action) => {
        const before = b.proposalActions.find(({ packetId }) => packetId === action.packetId);
        if (
          action.reviewId !== reopened.reviewId ||
          action.terminalOutcome === undefined ||
          before?.terminalOutcome !== undefined
        ) {
          return action;
        }
        const { terminalOutcome: _outcome, ...open } = action;
        return open;
      });
      if (proposalActions.some((action, i) => action !== next.proposalActions[i])) {
        next = { ...next, proposalActions };
      }
    }
    changed ||= next !== item;
    return next;
  });
  if (!changed) {
    return { annotations: moved, events: plan?.events ?? [] };
  }

  const generation = now.annotations.generation + 1;
  return {
    annotations: { generation, items },
    events: items.flatMap((item, index): AgentEventDraft[] =>
      item === now.annotations.items[index]
        ? []
        : [
            {
              event: "annotation.target-changed",
              payload: {
                documentId: item.documentId,
                annotationId: item.annotationId,
                annotationGeneration: generation,
              },
            },
          ],
    ),
  };
}

/** The state after an edit of the author. */
export function stateAfterOwnerEdit(
  now: StepState,
  changes: ChangeSet,
  nextText: Text,
): SteppedState {
  const plan = prepareAnnotationMappingThroughOwnerEdit(now.annotations, changes);
  return {
    text: nextText,
    review: now.review === undefined ? undefined : reviewAfterOwnerEdit(now.review, changes),
    annotations: plan?.nextAnnotations ?? now.annotations,
    diskFenceSha256: now.diskFenceSha256,
    events: plan?.events ?? [],
  };
}

/**
 * The state after an undo or a redo of a step.
 *
 * @param  {StepState}  now      The state of the document
 * @param  {ChangeSet}  changes  What the undo or redo changes in the text
 * @param  {Text}       nextText The text after that
 * @param  {StepState}  from     The state that the step left: after an undo of it, the
 *                               state after the step
 * @param  {StepState}  to       The state that it goes back to
 * @param  {ActiveReviewState | undefined} ended  The review of the step, when a save or a
 *                               load ended it since
 */
export function stateAfterStep(
  now: StepState,
  changes: ChangeSet,
  nextText: Text,
  from: StepState,
  to: StepState,
  ended: ActiveReviewState | undefined,
): SteppedState {
  const diskFenceSha256 =
    now.diskFenceSha256 === from.diskFenceSha256 ? to.diskFenceSha256 : now.diskFenceSha256;
  const events: AgentEventDraft[] = [];
  let review = now.review;
  let reopened: ActiveReviewState | undefined;
  if (now.review !== undefined) {
    const stepped = steppedReview(now.review, from, to, changes, nextText);
    review = stepped ?? reviewAfterOwnerEdit(now.review, changes);
    if (stepped !== undefined) {
      events.push(reviewChanged(stepped));
    }
  } else if (ended !== undefined && diskFenceSha256 !== undefined) {
    reopened = reopenedReview(ended, from, to, changes, nextText, diskFenceSha256);
    review = reopened;
    if (reopened !== undefined) {
      events.push(reviewChanged(reopened));
    }
  }
  if (review !== undefined && diskFenceSha256 !== now.diskFenceSha256) {
    review = { ...review, diskFenceSha256: diskFenceSha256! };
  }
  const { annotations, events: annotationEvents } = steppedAnnotations(
    now,
    from,
    to,
    changes,
    nextText,
    reopened,
  );
  return {
    text: nextText,
    review,
    annotations,
    diskFenceSha256,
    events: [...events, ...annotationEvents],
  };
}

function reviewChanged(review: ActiveReviewState): AgentEventDraft {
  return {
    event: "review.changed",
    payload: {
      reviewId: review.reviewId,
      documentId: review.documentId,
      generation: review.generation,
      unresolvedChunks: proposedSuggestions(review),
    },
  };
}
