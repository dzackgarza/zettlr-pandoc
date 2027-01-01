/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The offer to rename an edited label in all documents
 * CVM-Role:        CodeMirror Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     When the author changes the label of a definition that
 *                  other places cite, the editor offers to change it there
 *                  too. The offer follows the suggested refactorings of the
 *                  IDEs of JetBrains: a mark at the line, which takes no
 *                  keyboard and stands in no way, and which a press of the
 *                  mouse or a key with no meaning in the text takes (#340).
 *                  It stands from when the caret left the label until the
 *                  author takes it, undoes the edit or deletes the label.
 *
 *                  The badges of the definition carry the offer
 *                  (`render-reference-definitions.ts`), and the end of the
 *                  line does in an editor without badges.
 *
 *                  The edited labels are a state field, so they stay with the
 *                  state of a hidden tab. An edit reads the attribute lists
 *                  that it touches, in the syntax tree of the editor, never
 *                  the blocks that they belong to (#270) nor the document
 *                  (#262).
 *
 * END HEADER
 */

import {
  type EditorState,
  type Extension,
  Facet,
  RangeSet,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import { type Command, Decoration, EditorView, WidgetType } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { sharedStepEffect } from "@common/util/serialize-change-set";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { definitionInAttributeList } from "@dzack/pandoc-editor/references/extract-references";
import type { SourceRange } from "@dzack/pandoc-editor/references/types";
import { scanPandocAttributeList } from "@lezer/markdown";
import { documentReferencesField } from "./document-references-field";

/** The rename that an offer stands for. */
export interface ReferenceRenameIntent {
  documentPath: string;
  /** The key of the definition before the edit */
  oldKey: string;
  /** The key that the author wrote in its place */
  newKey: string;
  /** The identifier attribute of the definition in the present text */
  range: SourceRange;
}

export type ReferenceRenameOffer = Omit<ReferenceRenameIntent, "documentPath">;

export interface ReferenceRenameOfferConfig {
  /** The path of the edited document */
  documentPath: string;
  /** Called when the author takes an offer */
  onRename: (intent: ReferenceRenameIntent) => void;
  /** The key that takes an offer, for its title */
  shortcut?: (state: EditorState) => string | undefined;
}

interface DefinitionId {
  key: string;
  from: number;
  to: number;
}

/** A label that the author edits or has edited. */
interface EditedId {
  /** The key before the first edit; none for a label that the author writes. */
  oldKey: string | undefined;
  /** The key in the present text, or undefined while the text holds none. */
  newKey: string | undefined;
  from: number;
  to: number;
  /** Whether the head of the main selection is in the label. */
  headInside: boolean;
}

interface EditedIds {
  edited: readonly EditedId[];
  /** What the editor shows: the changed labels that the caret left. */
  offers: readonly ReferenceRenameOffer[];
  /** The old key of each rename that an offer became, by the id of its step. */
  renamed: ReadonlyMap<string, string>;
}

const NONE: EditedIds = { edited: [], offers: [], renamed: new Map() };

/** The rename of an offer is done: the step that undoes it has this id. */
const renamedEffect = StateEffect.define<{ oldKey: string; step: string }>();

/** Whether Pandoc reads all of a text as one attribute list. */
function isAttributeList(text: string): boolean {
  const scanned = scanPandocAttributeList(text, 0);
  return scanned.status === "match" && scanned.value.to === text.length;
}

/** The definition ids of the attribute lists that touch a range. */
function definitionIds(state: EditorState, from: number, to: number): DefinitionId[] {
  const ids: DefinitionId[] = [];
  syntaxTree(state).iterate({
    from,
    to,
    enter: ({ name, node }) => {
      if (name !== "PandocAttribute" && name !== "CodeInfo") {
        return;
      }
      const source = state.sliceDoc(node.from, node.to);
      // The info string of a fenced code block can be an attribute list.
      if (name === "CodeInfo" && !isAttributeList(source)) {
        return;
      }
      const definition = definitionInAttributeList(source, node.parent?.name === "PandocDiv");
      if (definition !== undefined) {
        const id = {
          key: definition.key,
          from: node.from + definition.range.from,
          to: node.from + definition.range.to,
        };
        if (id.from <= to && id.to >= from) {
          ids.push(id);
        }
      }
    },
  });
  return ids;
}

function contains(range: SourceRange, position: number): boolean {
  return range.from <= position && position <= range.to;
}

/** Whether a place cites the key of a definition, as far as the editor knows. */
function isCited(state: EditorState, key: string): boolean {
  const definitions = state.field(documentReferencesField, false)?.definitions;
  return definitions?.find((definition) => definition.key === key)?.citations !== 0;
}

/**
 * The labels that an edit of the author begins to change. An edit of another
 * window, an undo, and a replacement elsewhere than at the caret begin none.
 */
function begunEdits(edited: readonly EditedId[], transaction: Transaction): EditedId[] {
  const { changes, startState, state } = transaction;
  if (transaction.annotation(Transaction.remote) === true || transaction.isUserEvent("undo")) {
    return [];
  }
  // The labels are read at the two places of the caret, not at each change: a
  // replacement of a word in all of the document changes thousands of places.
  const back = changes.invertedDesc;
  const before = startState.selection.main.head;
  const after = state.selection.main.head;
  const atCaret = [
    ...definitionIds(startState, before, before),
    ...definitionIds(startState, back.mapPos(after, -1), back.mapPos(after, 1)),
  ].filter(
    (range) =>
      contains(range, before) ||
      contains({ from: changes.mapPos(range.from, -1), to: changes.mapPos(range.to, 1) }, after),
  );
  const begun: EditedId[] = [];
  for (const { key, ...range } of atCaret) {
    const known = [...edited, ...begun].some(
      (other) => other.from <= range.to && other.to >= range.from,
    );
    if (
      !known &&
      changes.touchesRange(range.from, range.to) !== false &&
      isCited(startState, key)
    ) {
      begun.push({ oldKey: key, newKey: key, ...range, headInside: true });
    }
  }
  return begun;
}

/** The labels under edit in the text after a transaction. */
function followEdits(edited: readonly EditedId[], transaction: Transaction): EditedId[] {
  const { changes, docChanged, state } = transaction;
  const { head } = state.selection.main;
  if (!docChanged) {
    return edited.map((id) => {
      const headInside = contains(id, head);
      return headInside === id.headInside ? id : { ...id, headInside };
    });
  }

  const followed = [...edited, ...begunEdits(edited, transaction)].map((id) => {
    // Both ends go behind an insertion, so that characters typed at the end of
    // the label belong to it.
    const range = { from: changes.mapPos(id.from, 1), to: changes.mapPos(id.to, 1) };
    const touched = changes.touchesRange(id.from, id.to) !== false;
    if (!touched) {
      return { ...id, ...range, headInside: contains(range, head) };
    }
    const definition = definitionIds(state, range.from, range.to).at(0);
    const place = definition ?? range;
    return {
      oldKey: id.oldKey,
      newKey: definition?.key,
      from: place.from,
      to: place.to,
      headInside: contains(place, head),
    };
  });

  // A label that the author writes has no key that another place can cite.
  if (
    transaction.annotation(Transaction.remote) !== true &&
    !transaction.isUserEvent("undo") &&
    !followed.some((id) => contains(id, head))
  ) {
    for (const { key, from, to } of definitionIds(state, head, head)) {
      followed.push({ oldKey: undefined, newKey: key, from, to, headInside: true });
    }
  }
  return followed;
}

/** Whether the author has changed the key of a label that had one. */
function isChanged(id: EditedId): id is EditedId & { oldKey: string; newKey: string } {
  return id.oldKey !== undefined && id.newKey !== undefined && id.newKey !== id.oldKey;
}

const asOffer = ({
  oldKey,
  newKey,
  from,
  to,
}: {
  oldKey: string;
  newKey: string;
  from: number;
  to: number;
}): ReferenceRenameOffer => ({ oldKey, newKey, range: { from, to } });

function sameOffers(
  a: readonly ReferenceRenameOffer[],
  b: readonly ReferenceRenameOffer[],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      ({ oldKey, newKey, range }, index) =>
        oldKey === b[index].oldKey &&
        newKey === b[index].newKey &&
        range.from === b[index].range.from &&
        range.to === b[index].range.to,
    )
  );
}

const editedIdsField = StateField.define<EditedIds>({
  create: () => NONE,
  update(value, transaction) {
    let { renamed } = value;
    const done = new Set<string>();
    for (const effect of transaction.effects) {
      if (effect.is(renamedEffect)) {
        renamed = new Map(renamed).set(effect.value.step, effect.value.oldKey);
        done.add(effect.value.oldKey);
      } else if (effect.is(sharedStepEffect) && effect.value.change !== "undo") {
        const oldKey = renamed.get(effect.value.id);
        if (oldKey !== undefined) {
          done.add(oldKey);
        }
      }
    }
    if (value.edited.length === 0 && !transaction.docChanged && renamed === value.renamed) {
      return value;
    }

    const edited = followEdits(value.edited, transaction).filter(
      (id) => (id.headInside || isChanged(id)) && !(id.oldKey !== undefined && done.has(id.oldKey)),
    );
    if (edited.length === 0 && value.edited.length === 0 && renamed === value.renamed) {
      return value;
    }
    const offers = edited
      .filter((id) => !id.headInside)
      .filter(isChanged)
      .map(asOffer);
    return {
      edited,
      offers: sameOffers(offers, value.offers) ? value.offers : offers,
      renamed,
    };
  },
});

const offerConfig = Facet.define<
  ReferenceRenameOfferConfig,
  ReferenceRenameOfferConfig | undefined
>({
  combine: (configs) => configs.at(0),
});

/** Whether the badges of the definitions carry the offers. */
export const badgesCarryOffers = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
});

/** The offers that the editor shows. The same offers are the same object. */
export function renameOffers(state: EditorState): readonly ReferenceRenameOffer[] {
  return state.field(editedIdsField, false)?.offers ?? NONE.offers;
}

function take(state: EditorState, offer: ReferenceRenameOffer): void {
  const config = state.facet(offerConfig);
  config?.onRename({ documentPath: config.documentPath, ...offer });
}

/**
 * Takes the offer of the label at the caret, or of the line of the caret, or
 * else the last one. False when the editor has no offer.
 */
export const takeRenameOffer: Command = ({ state }) => {
  const { head } = state.selection.main;
  const line = state.doc.lineAt(head);
  const changed = (state.field(editedIdsField, false)?.edited ?? []).filter(isChanged);
  const chosen =
    changed.find((id) => id.headInside) ??
    changed.find((id) => id.from <= line.to && id.to >= line.from) ??
    changed.at(-1);
  if (chosen === undefined) {
    return false;
  }
  take(state, asOffer(chosen));
  return true;
};

/** The button of an offer. A press of it leaves the keyboard in the text. */
export function renameOfferButton(view: EditorView, offer: ReferenceRenameOffer): HTMLElement {
  const button = document.createElement("button");
  button.type = "button";
  button.tabIndex = -1;
  button.classList.add("reference-rename-offer");
  button.textContent = trans("Rename everywhere");
  const shortcut = view.state.facet(offerConfig)?.shortcut?.(view.state);
  const title = trans(
    'Rename "%s" to "%s" in every place that names it',
    offer.oldKey,
    offer.newKey,
  );
  button.title = shortcut === undefined ? title : `${title} (${shortcut})`;
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
  });
  button.addEventListener("click", () => {
    // The label can have moved since the button was made.
    const shown = renameOffers(view.state).find(
      ({ oldKey, newKey }) => oldKey === offer.oldKey && newKey === offer.newKey,
    );
    if (shown !== undefined) {
      take(view.state, shown);
    }
  });
  return button;
}

class RenameOfferWidget extends WidgetType {
  constructor(private readonly offer: ReferenceRenameOffer) {
    super();
  }

  eq({ offer }: RenameOfferWidget): boolean {
    return offer.oldKey === this.offer.oldKey && offer.newKey === this.offer.newKey;
  }

  toDOM(view: EditorView): HTMLElement {
    return renameOfferButton(view, this.offer);
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** The offers at the ends of their lines, in an editor without badges. */
const offersAtLineEnds = EditorView.decorations.compute(
  [editedIdsField, badgesCarryOffers],
  (state) =>
    state.facet(badgesCarryOffers)
      ? RangeSet.empty
      : Decoration.set(
          renameOffers(state).map((offer) =>
            Decoration.widget({ widget: new RenameOfferWidget(offer), side: 1 }).range(
              state.doc.lineAt(offer.range.to).to,
            ),
          ),
          true,
        ),
);

const offerTheme = EditorView.baseTheme({
  ".reference-rename-offer": {
    font: "inherit",
    fontSize: "75%",
    padding: "0 0.35em",
    borderRadius: "3px",
    whiteSpace: "nowrap",
    cursor: "pointer",
    pointerEvents: "auto",
  },
  ".cm-line > .reference-rename-offer": { marginLeft: "0.75em" },
  "&light .reference-rename-offer": {
    backgroundColor: "rgba(28, 120, 176, 0.18)",
    border: "1px solid rgba(28, 120, 176, 0.6)",
    color: "#154a6c",
  },
  "&dark .reference-rename-offer": {
    backgroundColor: "rgba(93, 173, 226, 0.28)",
    border: "1px solid rgba(93, 173, 226, 0.65)",
    color: "#c6e2f5",
  },
});

/** The rename of an offer is done in all documents: its offer goes. */
export function renameOfferDone(oldKey: string, step: string): StateEffect<unknown> {
  return renamedEffect.of({ oldKey, step });
}

/** The offers to rename the edited labels of one document. */
export default function referenceRenameOffer(config: ReferenceRenameOfferConfig): Extension {
  return [editedIdsField, offerConfig.of(config), offersAtLineEnds, offerTheme];
}
