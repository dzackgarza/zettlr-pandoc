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

function applyRenderedCitation(
  elem: HTMLElement,
  rawCitation: string,
  renderedCitation: string | undefined,
): void {
  elem.classList.remove("citeproc-pending");
  if (renderedCitation !== undefined) {
    elem.classList.remove("error");
    setSanitizedHTML(elem, renderedCitation, "document");
  } else {
    elem.textContent = rawCitation;
    elem.classList.add("error");
  }
}

function sameLibrary(a: CitationDatabase, b: CitationDatabase): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The widget whose citation an element shows. */
const shownCitation = new WeakMap<HTMLElement, WidgetType>();

class CitationWidget extends WidgetType implements RowJoinedWidget {
  readonly rowJoin = "text";

  /** `library` is the document's bibliography setting; '' names the main database. */
  constructor(
    readonly citation: CitationReading,
    readonly rawCitation: string,
    readonly library: CitationDatabase,
    readonly dataRevision: number,
    readonly error?: string,
  ) {
    super();
  }

  eq(other: CitationWidget): boolean {
    return (
      sameLibrary(other.library, this.library) &&
      other.dataRevision === this.dataRevision &&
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
    elem.classList.add("citeproc-citation", "citeproc-pending");
    elem.textContent = this.rawCitation;
    this.render(elem);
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
  updateDOM(dom: HTMLElement, _view: EditorView, from: CitationWidget): boolean {
    if (
      from.rawCitation !== this.rawCitation ||
      from.error !== undefined ||
      this.error !== undefined ||
      from.isCrossref ||
      this.isCrossref
    ) {
      return false;
    }
    this.render(dom);
    return true;
  }

  private get isCrossref(): boolean {
    return this.citation.items.every((item) => isSupportedPandocCrossref(item.id));
  }

  /** Asks for the text of the citation and shows it when it is here. */
  private render(elem: HTMLElement): void {
    const library = this.library === "" ? CITEPROC_MAIN_DB : this.library;
    shownCitation.set(elem, this);

    // An answer for a widget that the element no longer shows is dropped.
    const show = (rendered: string | undefined, error = ""): void => {
      if (shownCitation.get(elem) === this) {
        applyRenderedCitation(elem, this.rawCitation, rendered);
        elem.title = error;
      }
    };
    void requestRenderedCitation(library, this.citation).then(
      (rendered) => show(rendered),
      (err: unknown) => {
        reportError("Citation preview IPC failed", err);
        show(undefined, err instanceof Error ? err.message : String(err));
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
  const authored = nodeToCiteItem(node.node, rawCitation, node.from);
  // A state without the field has no Pandoc reading; the
  // editor's own reading of the node stands in.
  const references = state.field(documentReferencesField, false);
  if (references === undefined) {
    return new CitationWidget(authored, rawCitation, library, dataRevision);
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
      references.citationError,
    );
  }
  const reading = references.citations?.get(rawCitation);
  return reading === undefined
    ? undefined
    : new CitationWidget(reading, rawCitation, library, dataRevision);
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
    return changed;
  },
};

export const renderCitations: Extension = [
  citationDataRevisionField,
  renderBlockWidgets([NODES.CITATION], shouldHandleNode, createWidget, citedValues),
];
