/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        useDocumentTreeStore
 * CVM-Role:        Model
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This model manages the window's document tree
 *
 * END HEADER
 */

import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import { onWindowShortcut } from "@common/util/window-shortcuts";
import type { FileEncoding } from "@dts/common/fsal";
import type { SourceRange } from "@dzack/pandoc-editor/references/types";
import {
  innermostRoot,
  isInsideRoot,
  pathDirname,
} from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import type { DocumentsUpdateBroadcast, DocumentsUpdateContext } from "@providers/documents";
import { defineStore } from "pinia";
import { useConfigStore, useWindowStateStore } from "source/pinia";
import {
  type BranchNodeJSON,
  type DiskState,
  DP_EVENTS,
  type LeafNodeJSON,
  type OpenDocument,
} from "source/types/common/documents";
import { computed, type Ref, ref, shallowRef } from "vue";

const ipcRenderer = window.ipc;
type DocumentTree = BranchNodeJSON | LeafNodeJSON;

/**
 * Extracts only the (data holding) leafs from a document tree
 *
 * @param   {DocumentTree}    tree  The input tree
 *
 * @return  {LeafNodeJSON[]}        Only the nodes from the tree
 */
function extractLeafs(tree: DocumentTree): LeafNodeJSON[] {
  let arr: LeafNodeJSON[] = [];

  if (tree.type === "leaf") {
    return [tree];
  } else {
    for (const node of tree.nodes) {
      if (node.type === "leaf") {
        arr.push(node);
      } else {
        arr = arr.concat(extractLeafs(node));
      }
    }
  }

  return arr;
}

/**
 * Recovers the full pane data and structure. NOTE: Since any state update can
 * remove and/or add multiple branches and leaves, we always have to recover the
 * full state, which may lead to visible flickering. However, because we store
 * all document content in the main process, this will not lead to data loss.
 *
 * @param   {ZettlrState}   state     The store state
 * @param   {DocumentTree}  treedata  The new treedata to apply
 */
function recoverState(
  paneStructure: Ref<BranchNodeJSON | LeafNodeJSON | undefined>,
  paneData: Ref<LeafNodeJSON[]>,
  lastLeafId: Ref<string | undefined>,
  treedata: DocumentTree,
): void {
  // By cloning one of the objects, we make sure that paneData and paneStructure
  // never share any pointers and hence cannot influence the respective other.
  paneData.value = extractLeafs(structuredClone(treedata));
  paneStructure.value = treedata;
  const lastLeafExists = paneData.value.find((pane) => pane.id === lastLeafId.value) !== undefined;
  if (!lastLeafExists) {
    lastLeafId.value = undefined;
  }

  // Here we also need to set the last leaf ID so that the user can
  // immediately begin opening files. If this is not set, the user must first
  // focus any of the leafs before clicking on a file does something, which
  // is unwanted behavior.
  if (paneData.value.length > 0 && lastLeafId.value === undefined) {
    lastLeafId.value = paneData.value[0].id;
  }
}

/**
 * If applicable, this function uncollapses all directories between the file's
 * containing workspace root and the file. This is not applicable for, e.g.,
 * root files since there are no folders in the UI in need of uncollapsing.
 *
 * @param   {string}  filePath  The file path
 */
function maybeUncollapseDirectories(filePath: string): void {
  const windowStateStore = useWindowStateStore();
  // The configuration has the workspaces when the window starts, before the
  // window reads its panes.
  const containingWs = innermostRoot(filePath, useConfigStore().config.app.openWorkspaces);

  if (containingWs === undefined) {
    return; // File path is not part of a workspace, uncollapsing not applicable
  }

  // Extract all intermediary directories between the workspace root and the file

  let dir = filePath;

  while (isInsideRoot(dir, containingWs)) {
    dir = pathDirname(dir);
    if (!windowStateStore.uncollapsedDirectories.includes(dir)) {
      windowStateStore.uncollapsedDirectories.push(dir);
    }
  }
}

export const useDocumentTreeStore = defineStore("document-tree", () => {
  const windowStateStore = useWindowStateStore();
  const searchParams = new URLSearchParams(window.location.search);
  const windowId = searchParams.get("window_id");

  if (windowId === null) {
    console.warn(
      "Could not instantiate documentTreeStore properly: Required search param window_id not present. The store will not update properly. This can happen if another store requires this store.",
    );
  }

  /**
   * Contains a full document tree managed by this window
   */
  const paneStructure = ref<BranchNodeJSON | LeafNodeJSON>(); // TODO
  /**
   * Contains just the data points of the document tree
   */
  const paneData = ref<LeafNodeJSON[]>([]);

  /**
   * Modified files are stored here (only the paths, though)
   */
  const modifiedDocuments = ref<string[]>([]);

  /** What another program did to the files of open documents, by path. */
  const diskStates = ref<Record<string, DiskState>>({});
  /** The encodings of the files of loaded documents, by path. */
  const fileEncodings = ref<Record<string, FileEncoding>>({});

  const lastLeafId = ref<undefined | string>(undefined);
  /**
   * The document that the pane shows which has or last had the keyboard. A
   * window shows documents before one of its panes gets the keyboard, so this
   * follows the panes and waits for no focus, as the active editor of VS Code
   * is the one of its active group.
   */
  const lastLeafActiveFile = computed<OpenDocument | undefined>(
    () => paneData.value.find(({ id }) => id === lastLeafId.value)?.activeFile ?? undefined,
  );
  /** The place of a document that a pane goes to as soon as it shows it. */
  const pendingTarget = ref<{
    leafId: string;
    filePath: string;
    targetRange?: SourceRange;
    targetLine?: number;
  }>();

  /**
   * The pane that the author turned to, with the element that had the keyboard
   * at that moment. The editor of the pane takes the keyboard as soon as it
   * shows its document, and then the request ends.
   */
  const focusRequest = shallowRef<{ leafId: string; from: Element | null }>();

  /**
   * Gives the keyboard to a pane, as VS Code does for the group whose tab or
   * tab bar the author clicks, into which the author drops a tab, or in which
   * the author opens a document.
   */
  function focusPane(leafId: string): void {
    focusRequest.value = { leafId, from: document.activeElement };
  }

  function captureTarget(context: DocumentsUpdateContext): void {
    const { filePath, leafId, targetRange, targetLine } = context;
    const hasTarget = targetRange !== undefined || targetLine !== undefined;
    if (leafId !== undefined && filePath !== undefined && hasTarget) {
      pendingTarget.value = { leafId, filePath, targetRange, targetLine };
    }
  }

  /** The pane that has the focus changed, or the document that it shows. */
  function followActivePane(leaf: LeafNodeJSON, filePath: string | undefined): void {
    lastLeafId.value = leaf.id;
    if (leaf.activeFile !== null && filePath !== undefined) {
      // If applicable, uncollapse the parent directory(s).
      maybeUncollapseDirectories(leaf.activeFile.path);
    } else {
      // The editor that published these values closed: no document is active,
      // so the window shows none.
      windowStateStore.activeDocumentInfo = undefined;
      windowStateStore.tableOfContents = undefined;
      windowStateStore.citationSource = undefined;
    }
  }

  /** Applies one message of the documents provider. It has all that changed. */
  function applyUpdate({ event, context }: DocumentsUpdateBroadcast): void {
    const { diskState, encoding, filePath, leafId, modified, panes, tabs } = context;
    if (event === DP_EVENTS.MODIFIED_CHANGED && filePath !== undefined) {
      const others = modifiedDocuments.value.filter((path) => path !== filePath);
      modifiedDocuments.value = modified === true ? [...others, filePath] : others;
    }
    if (event === DP_EVENTS.DISK_STATE_CHANGED && filePath !== undefined) {
      const { [filePath]: _previous, ...others } = diskStates.value;
      diskStates.value = diskState === undefined ? others : { ...others, [filePath]: diskState };
    }
    if (event === DP_EVENTS.ENCODING_CHANGED && filePath !== undefined && encoding !== undefined) {
      fileEncodings.value = { ...fileEncodings.value, [filePath]: encoding };
    }
    if (context.windowId !== windowId) {
      return; // The tabs of another window, or no change of tabs
    }
    // A leaf came or went: the structure of the panes changed.
    if (panes !== undefined) {
      const usedLeafId = lastLeafId.value;
      recoverState(paneStructure, paneData, lastLeafId, panes);
      // The pane that the author used closed, and the keyboard was in it: the
      // pane that takes its place gets the keyboard.
      const closed = usedLeafId !== undefined && lastLeafId.value !== usedLeafId;
      const pane = document.activeElement?.closest<HTMLElement>("[data-leaf-id]");
      const keyboardFree =
        document.activeElement === document.body || pane?.dataset.leafId === usedLeafId;
      if (closed && keyboardFree && lastLeafId.value !== undefined) {
        focusPane(lastLeafId.value);
      }
    }
    const leaf = paneData.value.find(({ id }) => id === leafId);
    if (tabs !== undefined && leaf !== undefined) {
      leaf.activeFile = tabs.activeFile;
      leaf.openFiles = tabs.openFiles;
      if (event === DP_EVENTS.ACTIVE_FILE) {
        captureTarget(context);
        followActivePane(leaf, filePath);
        if (context.takesKeyboard === true) {
          focusPane(leaf.id);
        }
      }
    }
  }

  // The window reads its panes and the states of the documents one time. A message
  // that arrives before the answers waits for them: the answers can be older
  // than it.
  let waitingUpdates: DocumentsUpdateBroadcast[] | undefined = [];
  ipcRenderer.on("documents-update", (_event, update) => {
    if (waitingUpdates !== undefined) {
      waitingUpdates.push(update);
    } else {
      applyUpdate(update);
    }
  });

  const readPanes = async (): Promise<void> => {
    if (windowId !== null) {
      const panes: DocumentTree = await ipcRenderer.invoke("documents-provider", {
        command: "retrieve-tab-config",
        payload: { windowId },
      });
      recoverState(paneStructure, paneData, lastLeafId, panes);
      if (lastLeafActiveFile.value !== undefined) {
        maybeUncollapseDirectories(lastLeafActiveFile.value.path);
      }
    }
  };
  const readModifiedDocuments = async (): Promise<void> => {
    modifiedDocuments.value = await ipcRenderer.invoke("documents-provider", {
      command: "get-file-modification-status",
    });
  };
  const readDiskStates = async (): Promise<void> => {
    diskStates.value = await ipcRenderer.invoke("documents-provider", {
      command: "get-disk-states",
    });
  };
  const readFileEncodings = async (): Promise<void> => {
    fileEncodings.value = await ipcRenderer.invoke("documents-provider", {
      command: "get-file-encodings",
    });
  };
  Promise.all([readPanes(), readModifiedDocuments(), readDiskStates(), readFileEncodings()])
    .catch((err) => reportError(err))
    .finally(() => {
      const updates = waitingUpdates ?? [];
      waitingUpdates = undefined;
      updates.forEach(applyUpdate);
    });

  onWindowShortcut((command) => {
    if (command === "toggle-distraction-free") {
      if (windowStateStore.distractionFreeMode === undefined && lastLeafId.value !== undefined) {
        windowStateStore.distractionFreeMode = lastLeafId.value;
      } else if (
        windowStateStore.distractionFreeMode !== undefined &&
        lastLeafId.value === windowStateStore.distractionFreeMode
      ) {
        windowStateStore.distractionFreeMode = undefined;
      } else if (
        windowStateStore.distractionFreeMode !== undefined &&
        lastLeafId.value !== windowStateStore.distractionFreeMode
      ) {
        windowStateStore.distractionFreeMode = lastLeafId.value;
      }
    } else if (command === "delete-file" && lastLeafActiveFile.value !== undefined) {
      const { path } = lastLeafActiveFile.value;
      changeDocuments(() =>
        ipcRenderer.invoke("application", {
          command: "file-delete",
          payload: { path },
        }),
      ).catch((err) => reportError(err));
    }
  });

  return {
    paneStructure,
    paneData,
    modifiedDocuments,
    diskStates,
    fileEncodings,
    lastLeafId,
    lastLeafActiveFile,
    pendingTarget,
    focusRequest,
    focusPane,
  };
});
