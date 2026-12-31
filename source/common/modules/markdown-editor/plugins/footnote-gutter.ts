/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Footnote Gutter
 * CVM-Role:        CodeMirror Extension
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file defines an extension that displays a gutter for
 *                  adding small buttons (icons) next to footnote bodies to
 *                  allow users to go to the corresponding footnote reference in
 *                  the text.
 *
 * END HEADER
 */

import { SearchCursor } from "@codemirror/search";
import { type Extension } from "@codemirror/state";
import { type BlockInfo, EditorView, GutterMarker, gutter } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";

/**
 * A footnote gutter marker: Basically only a large circle arrow CDS icon
 */
class FootnoteGutterMarker extends GutterMarker {
  eq(_other: FootnoteGutterMarker): boolean {
    return true;
  }

  toDOM(_view: EditorView): Node {
    const icon = document.createElement("cds-icon");
    icon.setAttribute("shape", "circle-arrow");
    icon.setAttribute("solid", "true");
    icon.setAttribute("size", "md");
    icon.title = trans("Go to footnote reference");
    return icon;
  }
}

/**
 * This regular expression matches footnote bodies. It includes a capturing body
 * to extract the footnote reference associated with the body.
 *
 * @var {RegExp}
 */
const fnBodyRE = /^(\[\^.+?\]):/;

// Export the footnote gutter extension
export const footnoteGutter: Extension[] = [
  gutter({
    class: "cm-footnote-gutter",
    // A document without a footnote body has no marker: the gutter then takes
    // no width, which a narrow pane gives to the text.
    renderEmptyElements: false,
    // For each line that contains a footnote reference body, add an icon to the gutter
    lineMarker(
      view: EditorView,
      line: BlockInfo,
      _otherMarkers: readonly GutterMarker[],
    ): GutterMarker | null {
      const lineText = view.state.sliceDoc(line.from, line.to);
      return fnBodyRE.test(lineText) ? new FootnoteGutterMarker() : null;
    },
    // When the user clicks on the gutter (specifically, on one of the icons),
    // go to the corresponding footnote reference (if applicable)
    domEventHandlers: {
      click(view, line, event) {
        const lineText = view.state.sliceDoc(line.from, line.to);
        const match = fnBodyRE.exec(lineText);
        if (match === null) {
          return false;
        }

        // We have a footnote ref body. Now we need to find the corresponding
        // footnote reference's from and to positions.
        const reference = new SearchCursor(view.state.doc, match[1]).next();
        if (reference.done) {
          return false; // Corresponding ref not found
        }

        view.dispatch({
          selection: { anchor: reference.value.from, head: reference.value.to },
          scrollIntoView: true,
        });
        return true;
      },
    },
  }),
  EditorView.baseTheme({
    ".cm-footnote-gutter .cm-gutterElement": {
      cursor: "pointer",
      fontFamily: "monospace",
    },
  }),
];
