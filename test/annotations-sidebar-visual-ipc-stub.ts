/**
 * Installs the fixture responses this capture serves onto the shared
 * preload-bridge double (document-collaboration-ipc-double.ts), rather than
 * re-implementing the bridge itself. The double already normalizes both the
 * `documents-provider` multiplexer and the typed `documents:*` operation
 * channels into one `{ command, payload }` shape and counts calls by
 * operation; this module only supplies what THIS capture's fixtures answer
 * with, and what it must record for the driver to inspect.
 *
 * It also records what the page asked for. For the review controls and the
 * annotation thread the editor carries, the claim that matters is that a
 * click raises the provider's fenced request instead of deciding locally —
 * which is only observable at this bridge.
 */

import type {
  DocumentCollaborationSession,
  UnreadableCollaborationFile,
} from "@dts/common/document-collaboration";
import type { LeafNodeJSON } from "@dts/common/documents";
import { SCENE_DOCUMENT_PATH } from "./annotations-sidebar-scene-fixture";
import { documentCollaborationIpcDouble } from "./document-collaboration-ipc-double";
import editorConfig from "./fixtures/editor-config.json";
import { provideWindowConfig } from "./window-config-double";

/**
 * One request the page raised, as it reached the preload bridge: the
 * channel name (the typed `documents:*` channel, or the multiplexer's own
 * inner command) and the raw request the caller sent on it.
 */
export interface RecordedRequest {
  channel: string;
  message: unknown;
}

let sceneSession: DocumentCollaborationSession | undefined;
let sceneUnreadableFiles: UnreadableCollaborationFile[] = [];
let sceneOwnerlessState: string[] = [];
const recorded: RecordedRequest[] = [];

// The capture page carries a window_id search param (see
// annotations-sidebar-visual-capture.mjs's page() query), which makes
// documentTreeStore request this leaf on construction. One pane, holding the
// scene document, is enough for the mounted panel to settle.
const sceneLeaf: LeafNodeJSON = {
  type: "leaf",
  id: "scene-leaf",
  openFiles: [{ path: SCENE_DOCUMENT_PATH, pinned: false }],
  activeFile: { path: SCENE_DOCUMENT_PATH, pinned: false },
};

documentCollaborationIpcDouble.setInvokeResponder(async (message) => {
  recorded.push({ channel: message.command, message: message.payload });
  switch (message.command) {
    case "get-collaboration-session":
      return sceneSession;
    case "get-workspace-collaboration-sessions":
      return {
        sessions: sceneSession === undefined ? [] : [sceneSession],
        unreadable: sceneUnreadableFiles,
        ownerless: sceneOwnerlessState,
        unsaved: [],
      };
    case "set-aside-collaboration-file": {
      // The provider renames the file: it is in no later listing.
      const { file } = message.payload as { file: string };
      sceneUnreadableFiles = sceneUnreadableFiles.filter((entry) => entry.file !== file);
      return `${file}.set-aside-${Date.now()}`;
    }
    case "set-aside-collaboration-state": {
      const { documentPath } = message.payload as { documentPath: string };
      sceneOwnerlessState = sceneOwnerlessState.filter((entry) => entry !== documentPath);
      return undefined;
    }
    case "get-file-modification-status":
      return [];
    case "get-disk-states":
    case "get-file-encodings":
      return {};
    case "retrieve-tab-config":
      return sceneLeaf;
    default:
      // Every typed documents:* mutation channel answers with the
      // provider's success shape, so the controls' busy state settles
      // the way it does in the app.
      return message.command.startsWith("documents:") ? { ok: true } : undefined;
  }
});

// The window-state and config stores read the config at construction, as
// they do in a real window; the capture serves the same snapshot the tab
// persistence harness uses, with the scene document in a workspace.
provideWindowConfig({
  ...editorConfig,
  app: { openFiles: [], openWorkspaces: ["/tmp"] },
});

export function setAnnotationsSceneSession(session: DocumentCollaborationSession): void {
  sceneSession = session;
}

/** The files of collaboration state that the provider reports as unreadable. */
export function setAnnotationsSceneUnreadableFiles(files: UnreadableCollaborationFile[]): void {
  sceneUnreadableFiles = files;
}

/** The document paths whose state has no file, as the provider reports them. */
export function setAnnotationsSceneOwnerlessState(documentPaths: string[]): void {
  sceneOwnerlessState = documentPaths;
}

/** Every request the page raised, in order. */
export function recordedRequests(): RecordedRequest[] {
  return recorded;
}
