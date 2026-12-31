/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        IPC API
 * CVM-Role:        Utility Function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file specifies the API to communicate with the central
 *                  document authority via an IPC bridge (used for Electron).
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import {
  type DocumentType,
  DP_EVENTS,
  type EditorEdits,
  type SerializedUpdate,
} from "@dts/common/documents";
import type { DocumentLocation } from "@dzack/pandoc-editor/references/types";
import { type DocumentAuthorityAPI } from "..";

const ipcRenderer = window.ipc;

async function pullUpdates(filePath: string, version: number): Promise<false | SerializedUpdate[]> {
  // Requests new updates from the authority. It may be that the returned
  // promise pends for minutes or even hours -- until new changes are available.
  // The authority can take an update between two pulls. Its broadcast has gone
  // out then, so a pull first asks for the updates since its version.
  // Notice how we're not returning the promise from the IPC channel. The reason
  // is mainly to prevent pollution -- I don't want to try out what happens if
  // a dozen IPC calls are hanging in the air with no resolution in sight.
  return await new Promise((resolve, reject) => {
    const ask = async (): Promise<false | SerializedUpdate[]> =>
      await ipcRenderer.invoke("documents-authority", {
        command: "pull-updates",
        payload: { filePath, version },
      });

    // Begin listening for the correct event
    const stopListening = ipcRenderer.on("documents-update", (evt, payload) => {
      const { event, context } = payload;
      if (event !== DP_EVENTS.TEXT_CHANGED || context.filePath !== filePath) {
        return;
      }

      ask()
        .then((result) => {
          // Clean up to not pollute the event listener with millions of callbacks
          stopListening();
          resolve(result);
        })
        .catch((err) => reject(err));
    });

    ask()
      .then((result) => {
        if (result === false || result.length > 0) {
          stopListening();
          resolve(result);
        }
      })
      .catch((err) => reject(err));
  });
}

function pushUpdates(edits: EditorEdits): Promise<boolean> {
  // Submits new updates to the authority, returns true if successful
  return ipcRenderer.invoke("documents-authority", {
    command: "push-updates",
    payload: edits,
  });
}

function fetchDoc(
  filePath: string,
): Promise<{ content: string; type: DocumentType; startVersion: number }> {
  // Fetches a fresh document
  return ipcRenderer.invoke("documents-authority", {
    command: "get-document",
    payload: { filePath },
  });
}

async function fetchPlace(filePath: string, leafId: string): Promise<DocumentLocation | undefined> {
  return await ipcRenderer.invoke("documents-provider", {
    command: "get-document-place",
    payload: { path: filePath, leafId },
  });
}

function keepPlace(location: DocumentLocation, leafId: string): void {
  ipcRenderer
    .invoke("documents-provider", {
      command: "set-document-place",
      payload: { leafId, location },
    })
    .catch((err) => reportError("Could not keep the place in the document", err));
}

function leavePlace(
  location: DocumentLocation,
  pane: { windowId: string; leafId: string },
  jump: boolean,
): void {
  ipcRenderer
    .invoke("documents-provider", {
      command: "leave-place",
      payload: { ...pane, location, jump },
    })
    .catch((err) => reportError("Could not keep the place for Back", err));
}

/**
 * This API can be passed in to an instance of MainEditor to allow it to
 * communicate with the central document authority via an IPC bridge.
 *
 * @var {DocumentAuthorityAPI}
 */
export const documentAuthorityIPCAPI: DocumentAuthorityAPI = {
  fetchDoc,
  fetchPlace,
  keepPlace,
  leavePlace,
  pushUpdates,
  pullUpdates,
};
