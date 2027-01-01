import type { TabManagerJSON } from "source/app/service-providers/documents/document-tree/tab-manager";

/**
 * A descriptor for some metadata that is associated to opened documents, such
 * as pinning status, or an icon.
 */
export interface OpenDocument {
  /**
   * The full path to the document
   */
  path: string;
  /**
   * Indicates whether this document should be handled as pinned
   */
  pinned: boolean;
  /**
   * An icon that will allow us to save space by associating icons to documents
   * instead of the filenames
   */
  icon?: string;
}

/**
 * This enum describes supported file types that can be opened in an editor.
 */
export enum DocumentType {
  Markdown = 1,
  LaTeX,
  YAML,
  JSON,
}

/**
 * A JSON serializable representation of a document tree leaf
 */
export interface LeafNodeJSON extends TabManagerJSON {
  /**
   * Indicates that this is a leaf
   */
  type: "leaf";
  /**
   * The ID for this leaf (UUID)
   */
  id: string;
}

/**
 * A JSON serializable representation of a document tree branch
 */
export interface BranchNodeJSON {
  /**
   * Indicates that this is a branch
   */
  type: "branch";
  /**
   * The ID for this branch (UUID)
   */
  id: string;
  /**
   * The direction into which this branch splits the tree
   */
  direction: "horizontal" | "vertical";
  /**
   * A list of all child nodes for this branch
   */
  nodes: Array<LeafNodeJSON | BranchNodeJSON>;
  /**
   * The sizes (in percent) of the individual child nodes
   */
  sizes: number[];
}

/**
 * This enumeration contains events emitted by the DocumentsProvider across main
 * and renderer processes
 */
export enum DP_EVENTS {
  // Opening/closing of files
  OPEN_FILE = "file-opened",
  CLOSE_FILE = "file-closed",
  /** Another program changed the file of a document, and the document took the text of the file. */
  FILE_REMOTELY_CHANGED = "file-remotely-changed",
  FILE_REMOTE_CHANGE_ERROR = "file-remote-change-error",
  FILES_SORTED = "files-sorted",
  FILE_PINNED = "file-pinned",
  /** A loaded document has a new version of its text. */
  TEXT_CHANGED = "document-text-changed",
  /** A document got its first unsaved change, or it has none any more. */
  MODIFIED_CHANGED = "document-modified-changed",
  /** Another program changed or removed the file of an open document, or that is over. */
  DISK_STATE_CHANGED = "document-disk-state-changed",
  /** The encoding of the file of a loaded document is known, or it changed. */
  ENCODING_CHANGED = "document-encoding-changed",
  FILE_SAVED = "file-saved",
  ACTIVE_FILE = "active-file-changed",
  /**
   * One document's whole collaboration state — its annotations and its
   * review, if any — as one snapshot. The renderer's document-collaboration
   * Pinia store is the only listener that reads this event; every pane and
   * the annotations panel read the store, never this event directly.
   */
  DOCUMENT_COLLABORATION = "document-collaboration",
  // Leafs (editor panes)
  NEW_LEAF = "leaf-created",
  LEAF_CLOSED = "leaf-deleted",
  // Windows
  NEW_WINDOW = "window-created",
  WINDOW_CLOSED = "window-deleted",
}

/**
 * A collab update in the form it actually crosses IPC.
 *
 * `changes` is the output of `ChangeSet.toJSON()`, not a `ChangeSet`. Both the
 * provider's update history and the push/pull IPC payloads hold this form: a
 * live `ChangeSet` sent through structured clone arrives as a plain object that
 * `ChangeSet.fromJSON` rejects with "Invalid JSON representation of ChangeSet",
 * which breaks the pull loop and strands the renderer at a stale version.
 *
 * This type exists because `@codemirror/collab`'s `Update.changes` is a
 * `ChangeSet` and `ChangeSet.toJSON()` returns `any`, so annotating the wire as
 * `Update[]` type-checked while being wrong in both directions — and allowed a
 * real `ChangeSet` to be pushed into the history undetected.
 */
/**
 * Why the provider refused to write a file. These live here, not in the
 * documents provider, because they cross IPC in both directions and the
 * renderer must be able to name them: importing a runtime value from the
 * provider module drags i18n-main (and gettext-parser's Node code) into the
 * renderer bundle, which fails the webpack build outright.
 */
export type SaveRefusalReason =
  // Another program changed the file, and the author did not decide which of
  // the two texts stays. Nothing was written.
  | "disk-changed"
  // The same for a document with a review, which the author ends or reapplies.
  | "disk-changed-under-review"
  // The file could not be read, so the save could not tell whether another
  // program changed it. Nothing was written.
  | "disk-unreadable"
  // The provider holds no text of the document. Nothing was written.
  | "not-loaded"
  // The provider has no history from the version of the editor on, so it
  // cannot apply the edits of the editor. Nothing was written, and the editor
  // loads the document again.
  | "session-lost"
  // The disk write itself failed (permissions, a full disk, a removed
  // directory). The buffer keeps the text, and the document stays modified.
  | "write-failed"
  // The encoding of the file has no character for one in the text. Nothing
  // was written.
  | "not-encodable"
  // The file has the text. The application could not read the file or its
  // citation libraries again after the write.
  | "saved-not-refreshed"
  // The review could not be written through, so the close was aborted and
  // the document is still open with its review intact.
  | "review-not-persisted"
  // The author answered a close prompt with "discard" and the discard
  // failed. The close was aborted and the document keeps its text.
  | "discard-failed";

/**
 * What another program did to the file of an open document: it wrote another
 * text and the document kept its own, or the file is gone from its path
 * (removed or renamed). A pane shows this for as long as it holds.
 */
export type DiskState = "changed" | "removed";

export interface SaveRefusal {
  reason: SaveRefusalReason;
  message: string;
}

/**
 * A save either wrote the file or refused with a reason. Deliberately not a bare
 * boolean: `false` is what let the save gate fail silently at the IPC boundary,
 * leaving the renderer to log "falsy result" with no cause. Each refusal has
 * a reason and a message that names the cause.
 */
export type SaveFileResult = { ok: true } | { ok: false; refusal: SaveRefusal };

/**
 * An open document that a workspace edit changed and whose save was
 * refused. The document holds the edit; its file does not.
 */
export interface UnsavedDocument {
  documentPath: string;
  refusal: SaveRefusal;
}

/**
 * The action of the author that a refusal stopped: the close of a document
 * or of a window, a reload of a document from disk, or a quit.
 */
export type RefusedAction = "close" | "reload" | "quit";

/**
 * Broadcast on SAVE_REFUSED_CHANNEL when a save the user did not initiate from
 * the editor is refused — the close-and-save prompts, which run in main and have
 * no renderer promise to hand the result back to. Without this the prompt simply
 * closes and the window stays open with nothing explaining why.
 */
export type SaveRefusedBroadcast = {
  filePath: string;
  refusal: SaveRefusal;
  /**
   * Set when the refusal stopped a close, a reload or a quit: the document
   * whose collaboration state could not be written or whose unsaved text
   * could not be discarded, and the action that was stopped. The window
   * offers the `close-without-review` command for the document, which
   * repeats that action without the state.
   */
  refused?: { documentId: string; action: RefusedAction };
};

export const SAVE_REFUSED_CHANNEL = "save-refused";

/**
 * Broadcast on REMOTE_CHANGE_KEPT_CHANNEL when a loaded file changed on disk
 * and the editor kept its own contents. The renderer offers to load the disk
 * version; the provider never asks with a modal dialog. `frozenReview` is
 * true when the document has a review, which the change froze: a save is
 * refused until the author decides on the review, so the renderer also
 * offers the review and a copy of the text.
 */
export type RemoteChangeKeptBroadcast = {
  filePath: string;
  unsavedChanges: boolean;
  frozenReview: boolean;
};

export const REMOTE_CHANGE_KEPT_CHANNEL = "remote-change-kept";

/**
 * Broadcast on FILE_REMOVED_KEPT_CHANNEL when another program removed or
 * renamed the file of a loaded document, which stays open with its text. `saveWritesFile` is false for a document with a review: its save
 * compares the file with the review and is refused while no file is there.
 */
export type FileRemovedKeptBroadcast = { filePath: string; saveWritesFile: boolean };

export const FILE_REMOVED_KEPT_CHANNEL = "file-removed-kept";

/** Opaque `ChangeSet.toJSON()` payload; only `ChangeSet.fromJSON` reads it. */
export type SerializedChanges = readonly (number | readonly (number | string)[])[];

/**
 * The step of the undo history that an update is, when the change is of more
 * than one editor: its id, and whether the update makes the change, takes it
 * back or makes it again. Each editor of each document that the step names has
 * it in its history, so an undo in one of them takes it back in all.
 *
 * - `workspace-edit`: an edit of several documents, such as a rename.
 * - `file`: the document took the text of its file.
 * - `review`: a decision on proposed changes, also one that changes no text.
 *
 * An undo of the last two changes more than the text: the document authority
 * gives back the state of the file and of the review too.
 */
export interface SharedStep {
  id: string;
  change: "apply" | "undo" | "redo";
  kind: "workspace-edit" | "file" | "review";
}

export interface SerializedUpdate {
  changes: SerializedChanges;
  clientID: string;
  step?: SharedStep;
}

/**
 * The edits of one editor that the document authority has not confirmed to it:
 * the message of a push in the CodeMirror collaboration protocol. A request
 * that acts on the text the author sees (a save, a rename preview, a close)
 * holds them too, because the author can ask for it before a push is answered.
 */
export interface EditorEdits {
  filePath: string;
  /** The version up to which the editor has the updates of the authority. */
  version: number;
  /** Each update of the editor after that version. */
  updates: SerializedUpdate[];
}

/**
 * The text of each Markdown document with unsaved text, by its path. The
 * workspace service works on what the author has, which the file does not have
 * before a save.
 */
export type UnsavedTexts = Record<string, string>;
