/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ReferenceChipRenderer
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Renders every RESOLVED workspace reference occurrence as
 *                  an independent compact numbered chip.
 *
 *                  CONTRACT (locked by test/editor-reference-chips.spec.ts):
 *
 *                  - The renderer handles a Citation syntax node only when
 *                    EVERY item in the cluster carries a supported reference
 *                    family key (CROSSREF_FAMILIES plus the theorem-div
 *                    prefixes). Pure bibliography clusters stay with
 *                    render-citations byte-identically; mixed
 *                    bibliography/reference clusters are handled by NEITHER
 *                    renderer — they stay raw and receive an advisory
 *                    diagnostic from the standalone Flowmark reference rules.
 *                  - Each resolved item renders as one independent chip
 *                    (span.reference-chip with data-reference-key and
 *                    data-reference-family) whose text is the word and the
 *                    number that an export prints for the key, for example
 *                    `Theorem 1A.1` or `fig. 1`; a key with a suppressed
 *                    author (`-@key`) shows the number alone, as there.
 *                  - Authored cluster punctuation, prefixes, suffixes, and
 *                    locators are preserved verbatim around the chips: the
 *                    widget text is the authored cluster text with each
 *                    `@key` or `@{key}` token replaced by its chip and the enclosing
 *                    brackets dropped.
 *                  - An occurrence whose key is missing or duplicate renders
 *                    NO chip: the authored source stays raw (diagnostics own
 *                    those states; duplicates never select one definition
 *                    silently).
 *                  - An occurrence whose definition has no number (a
 *                    heading that the template does not number) renders no
 *                    chip either: an export prints no number for it.
 *                  - The numbers and the term forms come exclusively from
 *                    documentReferencesField: the language server answers
 *                    them for the labels that the document cites.
 *
 *                  TAKEOVER DESIGN (green step): render-citations declines a
 *                  cluster at createWidget time whenever the state carries
 *                  documentReferencesField AND any item is supported-family
 *                  (states without the field keep the legacy textual
 *                  crossref branch, which test/pandoc-quick-help.spec.ts
 *                  locks). This renderer takes exactly the all-supported,
 *                  all-resolved clusters; partially or fully unresolved
 *                  clusters and mixed clusters stay raw. Bibliography-only
 *                  clusters keep byte-identical decoration DOM (the parity
 *                  MUST-assert of the spec).
 *
 * END HEADER
 */

import { type EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import { NODES } from "@dzack/pandoc-editor/parser/citation-parser";
import { semanticTerm } from "@dzack/pandoc-editor/references/semantic-term";
import {
  type ReferenceFamily,
  referenceFamilyOf,
  type SourceRange,
} from "@dzack/pandoc-editor/references/types";
import {
  ATOMIC_INLINE_JOINT_CLASS,
  type RendererOutsideValues,
  type RowJoinedWidget,
  renderBlockWidgets,
} from "@dzack/pandoc-editor/renderers/base-renderer";
import clickToEdit from "@dzack/pandoc-editor/renderers/click-to-edit";
import { changedKeys } from "@dzack/pandoc-editor/util/changed-keys";
import {
  changedTexCommands,
  documentTexCommands,
  texCommandKeys,
  texCommandsAt,
} from "@dzack/pandoc-editor/util/document-tex-commands";
import { type SyntaxNodeRef } from "@lezer/common";
import { documentReferencesField, samePrinted } from "../plugins/document-references-field";
import { linkModifier } from "../plugins/link-modifier";
import { citedKeys } from "../util/cited-labels";
import { followReferenceAt } from "../util/reference-navigation";
import { appendTextWithMath } from "../util/text-with-math";

/**
 * One chip of a cluster widget: the authored key, its family, and the
 * editor-local display text (`Type N.N.N`, or a term with its math).
 */
interface ChipSpec {
  key: string;
  family: ReferenceFamily;
  label: string;
  /** The document's definitions of the commands in the label, as TeX. */
  texDefinitions: string;
  /** The range of the authored token in the cluster */
  range: SourceRange;
}

/** A term can hold math, which the export prints as such. */
function showLabel(view: EditorView, chip: HTMLElement, { label, texDefinitions }: ChipSpec): void {
  appendTextWithMath(view, chip, label, texDefinitions);
}

class ReferenceChipClusterWidget extends WidgetType implements RowJoinedWidget {
  readonly rowJoin = "text";

  constructor(
    readonly rawCluster: string,
    readonly chips: ChipSpec[],
  ) {
    super();
  }

  eq(other: ReferenceChipClusterWidget): boolean {
    return (
      other.rawCluster === this.rawCluster &&
      JSON.stringify(other.chips) === JSON.stringify(this.chips)
    );
  }

  /** Another number of the same reference changes the text of its chip only. */
  updateDOM(dom: HTMLElement, view: EditorView, from: ReferenceChipClusterWidget): boolean {
    if (from.rawCluster !== this.rawCluster || from.chips.length !== this.chips.length) {
      return false;
    }
    for (const [index, chip] of dom.querySelectorAll<HTMLElement>(".reference-chip").entries()) {
      chip.replaceChildren();
      showLabel(view, chip, this.chips[index]);
    }
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const elem = document.createElement("span");
    elem.classList.add("reference-chip-cluster");

    // The widget text is the authored cluster text with the enclosing
    // brackets dropped and each `@key` token replaced by its chip; every
    // other authored character (prefixes, separators, locators, suffixes)
    // is preserved verbatim.
    const bracketed = this.rawCluster.startsWith("[") && this.rawCluster.endsWith("]");
    const end = bracketed ? this.rawCluster.length - 1 : this.rawCluster.length;

    let cursor = bracketed ? 1 : 0;
    for (const chip of this.chips) {
      if (chip.range.from > cursor) {
        elem.appendChild(document.createTextNode(this.rawCluster.slice(cursor, chip.range.from)));
      }

      const chipElem = document.createElement("span");
      chipElem.classList.add("reference-chip");
      chipElem.dataset.referenceKey = chip.key;
      chipElem.dataset.referenceFamily = chip.family;
      showLabel(view, chipElem, chip);
      // The pill stays on the row of the characters of the cluster that
      // touch it: a bracket, a separator, a locator.
      const joint = document.createElement("span");
      joint.classList.add(ATOMIC_INLINE_JOINT_CLASS);
      joint.appendChild(chipElem);
      elem.appendChild(joint);

      cursor = chip.range.to;
    }

    if (cursor < end) {
      elem.appendChild(document.createTextNode(this.rawCluster.slice(cursor, end)));
    }

    // Ordinary clicks reveal the authored source (edit-first parity). A
    // platform Mod-click instead follows the clicked chip's reference to its
    // definition (issue #1 Phase 5). Widget mouse events never reach the
    // clickListeners() mousedown path (ignoreEvent below), so the navigation
    // branch lives on the widget listener itself. Both branches run on
    // mousedown: the browser's default mousedown puts the caret beside the
    // cluster, which un-renders this widget before any click event could
    // reach it (#131).
    const revealAuthoredSource = clickToEdit(view);
    elem.addEventListener("mousedown", (event) => {
      const cmd = event.metaKey && process.platform === "darwin";
      const ctrl = event.ctrlKey && process.platform !== "darwin";
      if (!cmd && !ctrl) {
        revealAuthoredSource(event);
        return;
      }
      const chip =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>(".reference-chip")
          : null;
      if (followReferenceAt(view, view.posAtDOM(elem), chip?.dataset.referenceKey)) {
        event.preventDefault();
      } else {
        revealAuthoredSource(event);
      }
    });

    return elem;
  }

  ignoreEvent(event: Event): boolean {
    return event instanceof MouseEvent;
  }
}

function shouldHandleNode(node: SyntaxNodeRef): boolean {
  return node.type.name === NODES.CITATION;
}

function createWidget(state: EditorState, node: SyntaxNodeRef): WidgetType | undefined {
  const references = state.field(documentReferencesField, false);
  if (references === undefined) {
    return undefined;
  }

  const rawCluster = state.sliceDoc(node.from, node.to);
  const term = semanticTerm(rawCluster);
  if (term) {
    const family = referenceFamilyOf(term.owner);
    const label = references.terms.get(`${term.owner}/${term.selector}`);
    if (!family || !label) return undefined;
    return new ReferenceChipClusterWidget(rawCluster, [
      {
        key: term.owner,
        family,
        label,
        texDefinitions: texCommandsAt(state, node.from).usedBy(label),
        range: { from: 0, to: rawCluster.length },
      },
    ]);
  }

  const chips: ChipSpec[] = [];
  for (const { key, family, range } of citedKeys(state, node.node)) {
    if (family === undefined) {
      // A bibliography key: this is a pure bibliography or mixed cluster,
      // and neither renders through the chips renderer.
      return undefined;
    }

    // Only a uniquely resolved key has a number. A missing or duplicate key
    // stays raw: diagnostics own those states, and a duplicate never selects
    // one definition silently. So does a label on something without a number.
    const { word, number } = references.numbers.get(key) ?? { word: "", number: "" };
    if (word === "" && number === "") {
      return undefined;
    }
    // Pandoc prints the number alone for `-@key`.
    const from = range.from - node.from;
    const numberOnly = rawCluster.charAt(from - 1) === "-";
    chips.push({
      key,
      family,
      label: numberOnly ? number : `${word} ${number}`.trim(),
      texDefinitions: "",
      range: { from: numberOnly ? from - 1 : from, to: range.to - node.from },
    });
  }

  return chips.length === 0 ? undefined : new ReferenceChipClusterWidget(rawCluster, chips);
}

const sameText = (a: string, b: string): boolean => a === b;

/** The numbers and the term forms that the chips of a cluster show. */
const presentedReferences: RendererOutsideValues = {
  shownBy(state, node) {
    const rawCluster = state.sliceDoc(node.from, node.to);
    const term = semanticTerm(rawCluster);
    if (term) {
      const form = `${term.owner}/${term.selector}`;
      const label = state.field(documentReferencesField, false)?.terms.get(form) ?? "";
      return [`term:${form}`, ...texCommandKeys(label)];
    }
    return citedKeys(state, node.node).map(({ key }) => `number:${key}`);
  },
  changed(before, after) {
    const commands = changedTexCommands(before, after);
    const previous = before.field(documentReferencesField, false);
    const references = after.field(documentReferencesField, false);
    if (previous === references || previous === undefined || references === undefined) {
      return commands;
    }
    return [
      ...commands,
      ...changedKeys(previous.terms, references.terms, sameText).map((key) => `term:${key}`),
      ...changedKeys(previous.numbers, references.numbers, samePrinted).map(
        (key) => `number:${key}`,
      ),
    ];
  },
};

/**
 * Base styling for the chip presentation: compact pills that stay legible in
 * both light and dark themes without ever displaying a computed number.
 */
const chipTheme = EditorView.baseTheme({
  ".reference-chip": {
    display: "inline-block",
    padding: "0 0.4em",
    margin: "0 0.05em",
    borderRadius: "4px",
    fontSize: "90%",
    whiteSpace: "nowrap",
    cursor: "pointer",
  },
  "&light .reference-chip": {
    backgroundColor: "rgba(28, 120, 176, 0.12)",
    border: "1px solid rgba(28, 120, 176, 0.35)",
    color: "#1c5f8a",
  },
  "&dark .reference-chip": {
    backgroundColor: "rgba(93, 173, 226, 0.18)",
    border: "1px solid rgba(93, 173, 226, 0.4)",
    color: "#9ecbe8",
  },
  // A chip under the pointer has a stronger tint. While the Mod key is
  // held, a click follows the reference, and the label has the look of a link.
  "&light .reference-chip:hover": { backgroundColor: "rgba(28, 120, 176, 0.24)" },
  "&dark .reference-chip:hover": { backgroundColor: "rgba(93, 173, 226, 0.32)" },
  "&.cm-link-modifier .reference-chip:hover": {
    color: "var(--zettlr-editor-primary-color)",
    textDecoration: "underline",
  },
});

export const renderReferenceChips = [
  documentTexCommands,
  renderBlockWidgets([NODES.CITATION], shouldHandleNode, createWidget, presentedReferences),
  chipTheme,
  linkModifier,
];
