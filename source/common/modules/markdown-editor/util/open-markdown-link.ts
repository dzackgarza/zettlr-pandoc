/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        openMarkdownLink function
 * CVM-Role:        Utility function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This function opens a Markdown link, performing necessary
 *                  transformations where applicable.
 *
 * END HEADER
 */

import { EditorView } from "@codemirror/view";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import { mainWindowId } from "@common/util/main-window-id";
import makeValidUri from "@common/util/make-valid-uri";
import { isAbsolutePath, pathDirname } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { documentOf } from "../plugins/editor-document";
import { languageDocument } from "../plugins/language-document";
import { configField } from "./configuration";

const ipcRenderer = window.ipc;

/**
 * Selects the heading that has this identifier, if the document has one.
 *
 * @param   {string}      headingId  The heading ID to search for
 * @param   {EditorView}  view       The view that shows the document
 */
async function jumpToHeading(headingId: string, view: EditorView): Promise<void> {
  const document = documentOf(view);
  const headings = await document.state.facet(languageDocument)()?.tableOfContents();
  const heading = headings?.find(({ id }) => id.toLowerCase() === headingId.toLowerCase());
  if (heading === undefined || documentOf(view) !== document) {
    return;
  }
  const { from, to } = view.state.doc.line(heading.line);
  view.dispatch({
    selection: { anchor: from, head: to },
    effects: EditorView.scrollIntoView(from, { y: "center" }),
  });
}

/**
 * Resolves and opens a link safely (= not inside Zettlr, except it's a local MD file)
 *
 * @param   {string}      url  The URL to open
 * @param   {CodeMirror.Editor}  cm   The instance to use if it's a heading link
 */
export default function (url: string, view: EditorView): void {
  if (url.startsWith("#")) {
    // We should open an internal link, i.e. "jump to line".
    jumpToHeading(url.substring(1), view).catch((failure: Error) => reportError(failure));
  } else {
    const windowId = mainWindowId();
    const base = pathDirname(view.state.field(configField).metadata.path);
    const validURI = makeValidUri(url, base);

    if (validURI.startsWith("safe-file://") && /^#page=[1-9]\d*$/.test(new URL(validURI).hash)) {
      window.location.assign(validURI);
      return;
    }

    // Create a path from the URL by stripping the protocol and decoding any
    // potential encoded characters.
    let localPath = decodeURIComponent(validURI.replace("safe-file://", ""));
    // Due to the colons in the drive letters on Windows, the pathname will
    // look like this: /C:/Users/Documents/test.jpg
    // See: https://github.com/Zettlr/Zettlr/issues/5489
    if (/^\/[A-Z]:/i.test(localPath)) {
      localPath = localPath.slice(1);
    }

    // It's a valid file we can open if it's an absolute path to a Markdown or
    // code file
    if (validURI.startsWith("safe-file://") && isAbsolutePath(localPath)) {
      changeDocuments(() =>
        ipcRenderer.invoke("documents-provider", {
          command: "open-file",
          payload: { path: localPath, newTab: false, windowId },
        }),
      ).catch((e) => reportError(e));
    } else {
      // Handled by the event listener in the main process
      window.location.assign(validURI);
    }
  }
}
