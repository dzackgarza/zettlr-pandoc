/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        CitationRenderer
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This renderer can display and pre-render citations.
 *
 * END HEADER
 */

import { type EditorState, type Extension, StateEffect, StateField } from "@codemirror/state";
import { type EditorView, WidgetType } from "@codemirror/view";
import type { CitationReading } from "@common/language-server/document-references";
import { reportError } from "@common/util/error-reporting";
import {
  currentCitationDataRevision,
  requestRenderedCitation,
} from "@common/util/rendered-citations";
import { syntaxTree } from "@dzack/pandoc-editor/language";
import { NODES, nodeToCiteItem } from "@dzack/pandoc-editor/parser/citation-parser";
import type { CitationDatabase } from "@dzack/pandoc-editor/references/citation-database";
import { CITEPROC_MAIN_DB } from "@dzack/pandoc-editor/references/citation-database";
import { isSupportedPandocCrossref } from "@dzack/pandoc-editor/references/pandoc-quick-reference";
import { semanticTerm } from "@dzack/pandoc-editor/references/semantic-term";
import { referenceFamilyOf } from "@dzack/pandoc-editor/references/types";
import {
  type RendererOutsideValues,
  type RowJoinedWidget,
  renderBlockWidgets,
} from "@dzack/pandoc-editor/renderers/base-renderer";
import clickAndSelect from "@dzack/pandoc-editor/renderers/click-and-select";
import { changedKeys } from "@dzack/pandoc-editor/util/changed-keys";
import { setSanitizedHTML } from "@dzack/pandoc-editor/util/sanitize-html";
import { type SyntaxNodeRef } from "@lezer/common";
import { citationMenu } from "../context-menu/citation-menu";
import { documentReferencesField, sameReading } from "../plugins/document-references-field";
import type { EditorDocument } from "../plugins/editor-document";
import { configField } from "../util/configuration";

const citationDataRevisionEffect = StateEffect.define<number>();

/** The count of citation database changes at which the editor drew its citations. */
const citationDataRevisionField = StateField.define<number>({
  create: () => currentCitationDataRevision(),
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(citationDataRevisionEffect)) {
        return effect.value;
      }
    }
    return value;
  },
});

/**
 * Draws the citations of an editor again when the citation database changed
 * after the editor drew them.
 */
export function syncCitationData(document: EditorDocument): void {
  const shown = document.state.field(citationDataRevisionField, false);
  const current = currentCitationDataRevision();
  if (shown !== undefined && shown !== current) {
    document.dispatch({ effects: citationDataRevisionEffect.of(current) });
  }
}

function sameLibrary(a: CitationDatabase, b: CitationDatabase): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** What the citation engine answered for one citation of the text. */
interface CitationAnswer {
  rawCitation: string;
  /** What the engine was asked: a citation that asks something else is stale. */
  citation: CitationReading;
  library: CitationDatabase;
  dataRevision: number;
  /** Undefined when the bibliography does not have the citation, or on an error. */
  html?: string;
  error?: string;
}

const citationAnswered = StateEffect.define<CitationAnswer>();
type CitationAnswers = ReadonlyMap<string, CitationAnswer>;
const NO_ANSWERS: CitationAnswers = new Map();

function sameQuestion(a: CitationAnswer, b: CitationAnswer): boolean {
  return (
    a.dataRevision === b.dataRevision &&
    sameLibrary(a.library, b.library) &&
    a.citation.composite === b.citation.composite &&
    JSON.stringify(a.citation.items) === JSON.stringify(b.citation.items)
  );
}

/**
 * The answers of the citation engine, by the text of the citation. The answer
 * of a citation has another width than its source. CodeMirror measures the
 * caret, the selection and the lines after a transaction that changed the
 * drawing; it does not see a widget that changes its own element. So the
 * answer comes into the state, and the widget is drawn from the state.
 */
const citationAnswersField = StateField.define<CitationAnswers>({
  create: () => NO_ANSWERS,
  update(answers, { effects }) {
    for (const effect of effects) {
      if (!effect.is(citationAnswered)) {
        continue;
      }
      const answer = effect.value;
      const known = answers.get(answer.rawCitation);
      if (
        known === undefined ||
        known.html !== answer.html ||
        known.error !== answer.error ||
        !sameQuestion(known, answer)
      ) {
        answers = new Map(answers).set(answer.rawCitation, answer);
      }
    }
    return answers;
  },
});

class CitationWidget extends WidgetType implements RowJoinedWidget {
  readonly rowJoin = "text";

  /** `library` is the document's bibliography setting; '' names the main database. */
  constructor(
    readonly citation: CitationReading,
    readonly rawCitation: string,
    readonly library: CitationDatabase,
    readonly dataRevision: number,
    readonly answer: CitationAnswer | undefined,
    readonly error?: string,
  ) {
    super();
  }

  eq(other: CitationWidget): boolean {
    return (
      sameLibrary(other.library, this.library) &&
      other.dataRevision === this.dataRevision &&
      other.answer === this.answer &&
      other.rawCitation === this.rawCitation &&
      other.error === this.error &&
      other.citation.composite === this.citation.composite &&
      JSON.stringify(other.citation.items) === JSON.stringify(this.citation.items)
    );
  }

  toDOM(view: EditorView): HTMLElement {
    if (this.error !== undefined) {
      const elem = document.createElement("span");
      elem.classList.add("citeproc-citation", "error");
      elem.textContent = this.rawCitation;
      elem.title = this.error;
      elem.addEventListener("mousedown", clickAndSelect(view));
      return elem;
    }
    // PREDICATE SPLIT (review B5, deliberate): createWidget's takeover gate
    // uses referenceFamilyOf — a key counts as a workspace reference only
    // with a supported family AND a non-empty slug, because those are the
    // keys the chips renderer can resolve. THIS branch uses the looser
    // prefix predicate isSupportedPandocCrossref (empty slugs included) so
    // that every all-prefix-shaped cluster renders as crossref TEXT instead
    // of being sent to citeproc as a fake bibliography lookup. The branch is
    // production-reachable: a bracketed empty-slug cluster such as
    // `[-@fig:]` parses to the item id 'fig:', which referenceFamilyOf
    // rejects (no slug) but isSupportedPandocCrossref accepts — with the
    // documentReferencesField present, such clusters land exactly here.
    // Field-less harness states additionally exercise it for full keys.
    if (this.isCrossref) {
      // We're not dealing with a citation, but rather with a crossref-style
      // cross-reference. So we can render it directly. NOTE: We're only
      // supporting all-crossref citations here, not mixed.
      const elem = document.createElement("span");
      elem.classList.add("citeproc-citation");
      const citationTexts = [];
      for (const item of this.citation.items) {
        const separatorMatch = /^([a-zA-Z0-9]+)([:-])(.*)$/.exec(item.id);
        const type = separatorMatch !== null ? separatorMatch[1] : item.id;
        const label = separatorMatch !== null ? separatorMatch[3] : item.id;
        if (item.prefix !== undefined) {
          citationTexts.push(`${item.prefix.trimEnd()} #${label}`);
        } else if (item["suppress-author"] === true) {
          citationTexts.push(`#${label}`);
        } else {
          citationTexts.push(`${type}. ${label}`);
        }
      }

      elem.textContent = citationTexts.join("; ");
      elem.addEventListener("mousedown", clickAndSelect(view));

      return elem;
    }

    const elem = document.createElement("span");
    elem.classList.add("citeproc-citation");
    this.show(elem);
    // A failure can have gone away since: a new element asks again.
    if (!this.answered || this.answer?.html === undefined) {
      this.ask(view);
    }
    elem.addEventListener("mousedown", clickAndSelect(view));

    elem.addEventListener("contextmenu", (event) => {
      const coords = { x: event.clientX, y: event.clientY };
      let node = syntaxTree(view.state).resolveInner(view.posAtDOM(elem), 1);
      while (node.type.name !== NODES.CITATION && node.parent !== null) node = node.parent;
      if (node.type.name === NODES.CITATION) citationMenu(view, coords, node);
    });

    return elem;
  }

  /** A citation keeps its text until the changed bibliography has answered. */
  updateDOM(dom: HTMLElement, view: EditorView, from: CitationWidget): boolean {
    if (
      from.rawCitation !== this.rawCitation ||
      from.error !== undefined ||
      this.error !== undefined ||
      from.isCrossref ||
      this.isCrossref
    ) {
      return false;
    }
    this.show(dom);
    if (!this.answered) {
      this.ask(view);
    }
    return true;
  }

  private get isCrossref(): boolean {
    return this.citation.items.every((item) => isSupportedPandocCrossref(item.id));
  }

  /** What the widget asks the citation engine. */
  private get question(): CitationAnswer {
    const { rawCitation, citation, library, dataRevision } = this;
    return { rawCitation, citation, library, dataRevision };
  }

  /** Whether the answer in the state is one to the present question. */
  private get answered(): boolean {
    return this.answer !== undefined && sameQuestion(this.answer, this.question);
  }

  private show(elem: HTMLElement): void {
    elem.classList.toggle("citeproc-pending", !this.answered);
    elem.classList.toggle("error", this.answer !== undefined && this.answer.html === undefined);
    elem.title = this.answer?.error ?? "";
    if (this.answer?.html === undefined) {
      elem.textContent = this.rawCitation;
    } else {
      setSanitizedHTML(elem, this.answer.html, "document");
    }
  }

  /** Asks for the text of the citation and gives it to the state. */
  private ask(view: EditorView): void {
    const library = this.library === "" ? CITEPROC_MAIN_DB : this.library;
    const receive = (answer: Pick<CitationAnswer, "html" | "error">): void => {
      view.dispatch({ effects: citationAnswered.of({ ...this.question, ...answer }) });
    };
    void requestRenderedCitation(library, this.citation).then(
      (html) => receive({ html }),
      (err: unknown) => {
        reportError("Citation preview IPC failed", err);
        receive({ error: err instanceof Error ? err.message : String(err) });
      },
    );
  }

  ignoreEvent(event: Event): boolean {
    return event instanceof MouseEvent;
  }
}

function shouldHandleNode(node: SyntaxNodeRef): boolean {
  return node.type.name === NODES.CITATION;
}

function createWidget(state: EditorState, node: SyntaxNodeRef): CitationWidget | undefined {
  const rawCitation = state.sliceDoc(node.from, node.to);
  if (semanticTerm(rawCitation)) return undefined;
  const library = state.field(configField).metadata.library;
  const dataRevision = state.field(citationDataRevisionField);
  const answer = state.field(citationAnswersField).get(rawCitation);
  const authored = nodeToCiteItem(node.node, rawCitation, node.from);
  // A state without the field has no Pandoc reading; the
  // editor's own reading of the node stands in.
  const references = state.field(documentReferencesField, false);
  if (references === undefined) {
    return new CitationWidget(authored, rawCitation, library, dataRevision, answer);
  }

  // Workspace references belong to reference chips; mixed clusters remain authored text.
  if (
    authored.items.some((item) => semanticTerm(item.id) || referenceFamilyOf(item.id) !== undefined)
  )
    return undefined;
  if (references.citationError !== undefined) {
    return new CitationWidget(
      authored,
      rawCitation,
      library,
      dataRevision,
      undefined,
      references.citationError,
    );
  }
  const reading = references.citations?.get(rawCitation);
  return reading === undefined
    ? undefined
    : new CitationWidget(reading, rawCitation, library, dataRevision, answer);
}

/** The bibliography that a document cites, and the data that it had. */
const BIBLIOGRAPHY = "bibliography";
/** The error of Pandoc's last reading of the document. */
const READING_ERROR = "citation-error";
const NO_READINGS: ReadonlyMap<string, CitationReading> = new Map();

/** Pandoc's reading of a citation, and the bibliography that renders it. */
const citedValues: RendererOutsideValues = {
  shownBy: (state, node) => [
    BIBLIOGRAPHY,
    READING_ERROR,
    `citation:${state.sliceDoc(node.from, node.to)}`,
    `answer:${state.sliceDoc(node.from, node.to)}`,
  ],
  changed(before, after) {
    const changed: string[] = [];
    if (
      before.field(citationDataRevisionField) !== after.field(citationDataRevisionField) ||
      !sameLibrary(
        before.field(configField).metadata.library,
        after.field(configField).metadata.library,
      )
    ) {
      changed.push(BIBLIOGRAPHY);
    }
    const previous = before.field(documentReferencesField, false);
    const references = after.field(documentReferencesField, false);
    if (previous !== references) {
      if (previous?.citationError !== references?.citationError) {
        changed.push(READING_ERROR);
      }
      const readings = changedKeys(
        previous?.citations ?? NO_READINGS,
        references?.citations ?? NO_READINGS,
        sameReading,
      );
      changed.push(...readings.map((source) => `citation:${source}`));
    }
    const answers = changedKeys(
      before.field(citationAnswersField, false) ?? NO_ANSWERS,
      after.field(citationAnswersField, false) ?? NO_ANSWERS,
      Object.is,
    );
    changed.push(...answers.map((source) => `answer:${source}`));
    return changed;
  },
};

export const renderCitations: Extension = [
  citationDataRevisionField,
  citationAnswersField,
  renderBlockWidgets([NODES.CITATION], shouldHandleNode, createWidget, citedValues),
];
