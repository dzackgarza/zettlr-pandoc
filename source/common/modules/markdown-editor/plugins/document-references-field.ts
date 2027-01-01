/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Document reference state field
 * CVM-Role:        CodeMirror Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The labels that the document defines, the numbers and the
 *                  term forms of the labels that it cites, and Pandoc's
 *                  reading of its citations. A ServerAnswer brings the answer
 *                  of the language server here. The chips, the badges and the
 *                  citations draw these values, and the editor resolves
 *                  nothing itself. The definition of a label is no part of
 *                  it: the hover and the navigation ask for the one that they
 *                  show or open.
 *
 * END HEADER
 */

import { StateEffect, StateField } from "@codemirror/state";
import type { CitationReading } from "@common/language-server/document-references";
import type { EditorReferences } from "@common/modules/language-client/document-workspace";
import type { PrintedReference } from "@dzack/pandoc-editor/references/reference-numbering";
import { changedKeys } from "@dzack/pandoc-editor/util/changed-keys";
import type { EditorDocument } from "./editor-document";

const documentReferencesUpdate = StateEffect.define<EditorReferences>();

export const NO_REFERENCES: EditorReferences = {
  definitions: [],
  numbers: new Map(),
  terms: new Map(),
  misnamed: new Map(),
};

const sameText = (a: string, b: string): boolean => a === b;

export function samePrinted(a: PrintedReference, b: PrintedReference): boolean {
  return a.word === b.word && a.number === b.number;
}

export function sameReading(a: CitationReading, b: CitationReading): boolean {
  return a.composite === b.composite && JSON.stringify(a.items) === JSON.stringify(b.items);
}

function sameDefinitions(
  a: EditorReferences["definitions"],
  b: EditorReferences["definitions"],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      ({ key, range, citations }, index) =>
        key === b[index].key &&
        citations === b[index].citations &&
        range.from === b[index].range.from &&
        range.to === b[index].range.to,
    )
  );
}

/**
 * The value that shows an answer. Each part whose content is the same keeps
 * its object, so a renderer looks for changed entries in the other parts only.
 */
function withAnswer(shown: EditorReferences, answer: EditorReferences): EditorReferences {
  const kept = <Value>(
    before: ReadonlyMap<string, Value>,
    after: ReadonlyMap<string, Value>,
    same: (a: Value, b: Value) => boolean,
  ): ReadonlyMap<string, Value> => (changedKeys(before, after, same).length === 0 ? before : after);

  const next: EditorReferences = {
    definitions: sameDefinitions(shown.definitions, answer.definitions)
      ? shown.definitions
      : answer.definitions,
    numbers: kept(shown.numbers, answer.numbers, samePrinted),
    terms: kept(shown.terms, answer.terms, sameText),
    misnamed: kept(shown.misnamed, answer.misnamed, sameText),
    // An answer has no labels while LaTeX makes them, and no citations while
    // one of them lacks its label or its reading by Pandoc. The last ones stay.
    labels:
      shown.labels === undefined || answer.labels === undefined
        ? (answer.labels ?? shown.labels)
        : kept(shown.labels, answer.labels, sameText),
    citations: shown.citations,
    citationError: answer.citationError ?? shown.citationError,
  };
  if (answer.citations !== undefined) {
    next.citations =
      shown.citations === undefined
        ? answer.citations
        : kept(shown.citations, answer.citations, sameReading);
    next.citationError = undefined;
  }
  return next.definitions === shown.definitions &&
    next.numbers === shown.numbers &&
    next.terms === shown.terms &&
    next.misnamed === shown.misnamed &&
    next.labels === shown.labels &&
    next.citations === shown.citations &&
    next.citationError === shown.citationError
    ? shown
    : next;
}

/** Holds nothing until the first answer arrives. */
export const documentReferencesField = StateField.define<EditorReferences>({
  create() {
    return NO_REFERENCES;
  },
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(documentReferencesUpdate)) {
        return effect.value;
      }
    }
    if (!transaction.docChanged || value.definitions.length === 0) {
      return value;
    }
    // The definitions keep their places in the text until the next answer. One
    // whose text is deleted is gone.
    const { changes } = transaction;
    return {
      ...value,
      definitions: value.definitions
        .filter(({ range }) => changes.mapPos(range.from, -1) < changes.mapPos(range.to, 1))
        .map((definition) => ({
          ...definition,
          range: {
            from: changes.mapPos(definition.range.from),
            to: changes.mapPos(definition.range.to),
          },
        })),
    };
  },
});

/** Shows the answer of the language server for the present text of a document. */
export function showDocumentReferences(document: EditorDocument, answer: EditorReferences): void {
  const shown = document.state.field(documentReferencesField);
  const next = withAnswer(shown, answer);
  if (next !== shown) {
    document.dispatch({ effects: documentReferencesUpdate.of(next) });
  }
}
