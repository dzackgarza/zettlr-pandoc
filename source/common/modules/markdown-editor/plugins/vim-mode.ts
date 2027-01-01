/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        CodeMirror Vim
 * CVM-Role:        Extension
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file is responsible for extending the Vim mode API, and
 *                  providing an extension that can be used in the input
 *                  compartments. NOTE that this only works in MainEditor
 *                  instances, not code editors, since the latter don't provide
 *                  the required state fields.
 *
 * END HEADER
 */

import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import { type CodeMirror, type ExParams, Vim, vim } from "@replit/codemirror-vim";
import { turnPagesByKey } from "../commands/page-moves";
import { configField } from "../util/configuration";
import { saveBuffer } from "../util/save-buffer";
import { documentOf, type EditorDocument } from "./editor-document";
import { editorMetadataFacet } from "./editor-metadata";
import { windowEdits } from "./remote-doc";
import { vimInCells } from "./vim-cells";
import { vimUndoSteps } from "./vim-undo-steps";

const ipcRenderer = window.ipc;

/**
 * Sends a save-request to the main process.
 *
 * Resolves with whether the file is now on disk, so `:wq` can decide whether
 * closing is safe. A refused save must not be reported as `true`: the provider
 * refuses precisely in the states where closing would lose the buffer.
 *
 * @param   {CodeMirror}       cm       Replit's CodeMirror object
 * @param   {ExParams}         _params  Any params to the command
 *
 * @return  {Promise<boolean>}          Whether the save landed
 */
async function write(cm: CodeMirror, _params: ExParams): Promise<boolean> {
  // No probe around the field read: a missing configField means this editor was
  // built without the MainEditor state fields, which is a wiring error, not a
  // save outcome. Reporting it as "did not save" would let `:wq` treat a broken
  // editor the same as a refused write. `quit` reads the field the same way.
  const filePath = cm.cm6.state.field(configField).metadata.path;

  // `:w` is a save request like any other: it goes through the same path as
  // the Save shortcut in MainEditor.
  return await saveBuffer(documentOf(cm.cm6), filePath);
}

/**
 * Sends a close-file command to the main process.
 *
 * @param   {EditorDocument}  document  The document to close
 *
 * @return  {Promise<void>}             Returns the IPC promise
 */
async function quit(document: EditorDocument): Promise<void> {
  // Grab the required information from the editor state
  const filePath = document.state.field(configField).metadata.path;
  const { leafId, windowId } = document.state.facet(editorMetadataFacet);

  if (leafId === undefined || windowId === undefined) {
    throw new Error("Cannot close file: Leaf or Window ID were empty!");
  }

  // Request closing of the editor with main
  await changeDocuments(() =>
    ipcRenderer.invoke("documents-provider", {
      command: "close-file",
      payload: {
        path: filePath,
        windowId: windowId,
        leafId: leafId,
        edits: windowEdits(filePath),
      },
    }),
  ).catch((e) => reportError(e));
}

// replit's API seems a bit less elegant than the CodeMirror one, but I think
// this is because they also need to support older CM5 setups.
// defineEx expects a void-returning command, so the promise is explicitly
// discarded here: both functions already surface their own failures.
Vim.defineEx("quit", "q", (cm: CodeMirror) => {
  void quit(documentOf(cm.cm6));
});
Vim.defineEx("write", "w", (cm: CodeMirror, params: ExParams) => {
  void write(cm, params);
});
Vim.defineEx("wq", "wq", (cm: CodeMirror, params: ExParams) => {
  // To prevent closing a file before it is written (and, thus, risking a prompt
  // to the user), we wait until the invocation is done and only then request a
  // close of the file. A refused save leaves the file open: the provider refuses
  // when the buffer holds an unresolved review, a report the pane never
  // delivered, or an external edit — in every one of those states, closing the
  // file is how the unsaved buffer gets lost. `write` has already surfaced the
  // reason on a toast, so the user sees why `:wq` stopped at `:w`.
  const document = documentOf(cm.cm6);
  write(cm, params)
    .then((saved) => {
      if (!saved) {
        return;
      }
      quit(document).catch((err) => reportError(err));
    })
    .catch((err) => reportError(err));
});

// Remap movement keys to account for line wraps. Not after an operator: `dj`
// removes two lines, and `dgj` a part of them.
for (const mode of ["normal", "visual"]) {
  Vim.map("j", "gj", mode);
  Vim.map("k", "gk", mode);
}

// Map s and S, which "should" work out of the box with CM-vim.
// See https://github.com/Zettlr/Zettlr/issues/6431-4892471526
// @ts-expect-error The types are not properly updated
Vim.map("s", "cl"); // Add missing substitute-character command
// @ts-expect-error The types are not properly updated
Vim.map("S", "cc"); // Add missing substitute-line command

/**
 * Turns pages as the page keys of the editor do, so that what the caret comes
 * to stays drawn. For the Vim package the editor makes this selection, as it
 * makes that of the mouse: the package takes it over, and does not scroll.
 */
function turnPages(
  cm: Parameters<Parameters<typeof Vim.defineAction>[1]>[0],
  pages: number,
  extend: boolean,
): void {
  if (cm.curOp) {
    cm.curOp.isVimOp = false;
  }
  turnPagesByKey(cm.cm6, pages, extend);
}

// In Vim the page keys are no motions either: no operator takes them. A count
// before Ctrl+D and Ctrl+U is one of lines.
Vim.defineAction("turnPages", (cm, { forward, repeat }, vim) => {
  turnPages(cm, forward === true ? repeat : -repeat, vim.visualMode);
});
Vim.defineAction("turnHalfPage", (cm, { forward, repeat, repeatIsExplicit }, vim) => {
  const view: EditorView = cm.cm6;
  const lines = (repeat * view.defaultLineHeight) / view.scrollDOM.clientHeight;
  const pages = repeatIsExplicit === true ? lines : 0.5;
  turnPages(cm, forward === true ? pages : -pages, vim.visualMode);
});
Vim.mapCommand("<PageDown>", "action", "turnPages", { forward: true }, {});
Vim.mapCommand("<PageUp>", "action", "turnPages", { forward: false }, {});
for (const context of ["normal", "visual"]) {
  Vim.mapCommand("<C-b>", "action", "turnPages", { forward: false }, { context });
  Vim.mapCommand("<C-d>", "action", "turnHalfPage", { forward: true }, { context });
  Vim.mapCommand("<C-u>", "action", "turnHalfPage", { forward: false }, { context });
}

// Unmap bindings to restore default editor behavior
// @ts-expect-error The types are not properly updated
Vim.unmap("<C-f>"); // Allow invoking Ctrl+F search from all modes
Vim.unmap("<C-t>", "insert"); // Allow task item shortcut in Insert mode
Vim.unmap("<C-c>", "insert"); // Allow using Ctrl+C without exiting Insert mode

// Why do we do this, even though it seems somewhat pointless? Well, first to
// ensure that we have a central place where we modify the Vim extension, and
// two, in case we can actually provide extensions inside the state here, we
// have everything set up. Also, this prevents registering multiple Ex's here.
export function vimPlugin(): Extension {
  return [vim(), vimInCells(), vimUndoSteps()];
}
