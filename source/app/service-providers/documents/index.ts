/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DocumentManager
 * CVM-Role:        Controller
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This controller represents all open files that are displayed
 *                  in the app. It will stay in sync with the configuration's
 *                  open files setting and emit events as necessary. The
 *                  renderer's equivalent is the editor and the tabs.
 *
 * END HEADER
 */

import { rebaseUpdates, type Update } from "@codemirror/collab";
import { ChangeSet, Text } from "@codemirror/state";
import { trans } from "@common/i18n-main";
import PersistentDataContainer from "@common/modules/persistent-data-container";
import broadcastIpcMessage from "@common/util/broadcast-ipc-message";
import { ENCODING_NAMES } from "@common/util/encoding-names";
import errorToString from "@common/util/error-to-string";
import { hasErrnoCode } from "@common/util/is-errno-exception";
import isFile from "@common/util/is-file";
import serializeChangeSet, {
  deserializeUpdate,
  serializeUpdate,
  sharedStepOf,
} from "@common/util/serialize-change-set";
import { boundedChangesBetween } from "@common/util/text-changes";
import { recordUndoStep } from "@common/util/undo-steps";
import type {
  AgentErrorCode,
  AgentEvent,
  AgentEventType,
  ProposalClaim,
} from "@dts/common/agent-api";
import {
  BACKUP_FAILED_CHANNEL,
  type BackupFailedBroadcast,
  COLLABORATION_FILE_UNREADABLE_CHANNEL,
  COLLABORATION_FILE_UNWRITABLE_CHANNEL,
  type CollaborationFileUnreadableBroadcast,
  type CollaborationFileUnwritableBroadcast,
  type DocumentCollaborationSession,
  type UnreadableCollaborationFile,
  type WorkspaceCollaborationListing,
} from "@dts/common/document-collaboration";
import {
  type BranchNodeJSON,
  type DiskState,
  DocumentType,
  DP_EVENTS,
  type EditorEdits,
  FILE_REMOVED_KEPT_CHANNEL,
  type FileRemovedKeptBroadcast,
  type LeafNodeJSON,
  type OpenDocument,
  REMOTE_CHANGE_KEPT_CHANNEL,
  type RefusedAction,
  type RemoteChangeKeptBroadcast,
  SAVE_REFUSED_CHANNEL,
  type SaveFileResult,
  type SaveRefusal,
  type SaveRefusalReason,
  type SaveRefusedBroadcast,
  type SerializedUpdate,
  type SharedStep,
} from "@dts/common/documents";
import type { FileEncoding, FileFormat, FolderNotListed } from "@dts/common/fsal";
import type { IpcBroadcastContracts } from "@dts/renderer/ipc-bridge";
import type {
  DocumentLocation,
  SourceRange,
  WorkspaceTextEdit,
} from "@dzack/pandoc-editor/references/types";
import type {
  AnnotationActor,
  AnnotationMessage,
  TextAnnotation,
} from "@dzack/pandoc-editor/types/annotation-domain";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import {
  innermostRoot,
  isAtOrInsideRoot,
  isInsideRoot,
} from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { IpcListener } from "@electron-toolkit/typed-ipc/main";
import type { ConfigOptions } from "@providers/config/get-config-template";
import type {
  HistoryEntry,
  TabManager,
  TabManagerJSON,
} from "@providers/documents/document-tree/tab-manager";
import { type DocumentFile, readDocumentFile } from "@providers/fsal/util/document-file";
import {
  encodeFile,
  NEW_FILE_FORMAT,
  UnencodableTextError,
} from "@providers/fsal/util/file-format";
import ProviderContract, { type IPCMessage } from "@providers/provider-contract";
import type { SharedWorkspaceEdit } from "@providers/workspace-edits/workspace-edit-transaction";
import { strict as assert } from "assert";
import { randomUUID } from "crypto";
import { app, type BrowserWindow, dialog, type MessageBoxOptions } from "electron";
import EventEmitter from "events";
import { existsSync, constants as FSConstants } from "fs";
import { access } from "fs/promises";
import path from "path";
import { handleInvokeChannel } from "source/app/util/handle-ipc-channel";
import { openPath } from "source/app/util/open-path";
import { canonicalPath } from "source/app/util/real-path";
import { runEachStep, throwFailures } from "source/app/util/run-each-step";
import { type RefusalTarget, showRefusalInWindow } from "source/app/util/show-refusal-in-window";
import { showStoreWriteFailure } from "source/app/util/show-store-write-failure";
import { isSqliteError } from "source/app/util/sqlite-database";
import {
  getDocumentTypeForExtension,
  hasImageExt,
  hasMdOrCodeExt,
  hasPDFExt,
} from "source/common/util/file-extention-checks";
import isDir from "source/common/util/is-dir";
import { isInWorkspaces, isWorkspaceDocument } from "source/common/util/workspace-membership";
import { v4 as uuid4 } from "uuid";
import { type AppServiceContainer } from "../../app-service-container";
import { CollaborationStateUnreadableError } from "./collaboration-store";
import {
  type AgentEventPayload,
  type AnnotationFailure,
  CollaborationApplicationService,
  type CollaborationDocumentAuthority,
  type PreparedDocumentMutation,
  type ReviewFailure,
  type ReviewMutationPrecondition,
  type ReviewQueryPort,
  type ReviewRecoveryInput,
  type ReviewSavePreparation,
  type SubmittedProposal,
} from "./document-collaboration-application-service";
import { DocumentPlaces } from "./document-places";
import { DocumentTree, type DTLeaf } from "./document-tree";
import {
  collaborationSessionFor,
  normalizeText,
  type ReviewStatus,
  reviewFromSidecar,
} from "./review-diff-store";
import { ReviewStateNotMovedError } from "./review-state-not-moved-error";
import {
  type AcceptAllChunksResponse,
  type AddReviewCommentResponse,
  type ChunkCommentResponse,
  type ChunkDecision,
  type ChunkDecisionResponse,
  type ClearReviewResponse,
  type DiscardReviewResponse,
  type ProposalNotFound,
  type ProposalRefusal,
  type ReapplyReviewResponse,
  type RetractProposalResponse,
} from "./review-transitions";

type DocumentWindows = Record<string, DocumentTree>;
type DocumentWindowsJSON = Record<string, BranchNodeJSON | LeafNodeJSON>;

interface DocumentWatchdog {
  on(event: "change", listener: (event: unknown, filePath: unknown) => void): void;
  watchOnly(filePaths: ReadonlySet<string>): void;
  shutdown(): Promise<void>;
}

type DocumentManagerConfig = {
  get(): {
    app: Pick<ConfigOptions["app"], "openFiles" | "openWorkspaces">;
    editor: Pick<ConfigOptions["editor"], "autoSave">;
    system: Pick<ConfigOptions["system"], "avoidNewTabs">;
    appLang: ConfigOptions["appLang"];
    files: {
      images: Pick<ConfigOptions["files"]["images"], "openWith">;
      pdf: Pick<ConfigOptions["files"]["pdf"], "openWith">;
    };
    alwaysReloadFiles: ConfigOptions["alwaysReloadFiles"];
  };
  addPath: AppServiceContainer["config"]["addPath"];
  set: AppServiceContainer["config"]["set"];
};

/** The words and characters of a Markdown file. */
interface TextCounts {
  words: number;
  chars: number;
}

type DocumentManagerApp = {
  config: DocumentManagerConfig;
  fsal: {
    getWatchdog(): DocumentWatchdog;
    getFilesystemMetadata(filePath: string): Promise<{ modtime: number }>;
  } & Pick<
    AppServiceContainer["fsal"],
    | "getAnyDirectoryDescriptor"
    | "loadAnySupportedFile"
    | "readDocument"
    | "testAccess"
    | "writeTextFile"
  >;
  log: Pick<AppServiceContainer["log"], "error" | "info" | "verbose" | "warning">;
  recentDocs: Pick<AppServiceContainer["recentDocs"], "add" | "markEdited">;
  workspaceService: Pick<AppServiceContainer["workspaceService"], "invoke" | "on">;
  windows: Pick<
    AppServiceContainer["windows"],
    | "askSaveChanges"
    | "getFirstMainWindow"
    | "getMainWindowKey"
    | "saveFile"
    | "showErrorMessage"
    | "tellMainWindows"
  >;
};

/** The channels on which the provider tells the author about one document (_tellAbout). */
type DocumentMessageChannel =
  | typeof SAVE_REFUSED_CHANNEL
  | typeof FILE_REMOVED_KEPT_CHANNEL
  | typeof REMOTE_CHANGE_KEPT_CHANNEL
  | typeof COLLABORATION_FILE_UNREADABLE_CHANNEL
  | typeof COLLABORATION_FILE_UNWRITABLE_CHANNEL
  | typeof BACKUP_FAILED_CHANNEL;

// Keep no more than this many updates.
const MAX_VERSION_HISTORY = 100;
/**
 * What each autosave mode means: the time from the last change to the save.
 * "immediately" still waits half a second, so that a save does not race the
 * next change on a slow system.
 */
const autoSaveDelayMs: Record<Exclude<ConfigOptions["editor"]["autoSave"], "off">, number> = {
  immediately: 500,
  delayed: 5000,
};

export type DocumentsUpdateContext = {
  windowId?: string;
  leafId?: string;
  filePath?: string;
  direction?: "horizontal" | "vertical";
  insertion?: "after" | "before";
  newLeaf?: string;
  originLeaf?: string;
  key?: string;
  /**
   * The tabs of the leaf after the change. Each event about the tabs of one
   * leaf has them (`_broadcastTabs`), so a window that shows the leaf asks
   * for nothing.
   */
  tabs?: TabManagerJSON;
  /**
   * The panes of the window after the change. Each event about a new or a
   * closed leaf has them (`_broadcastPanes`).
   */
  panes?: BranchNodeJSON | LeafNodeJSON;
  /** Whether the document has unsaved text: MODIFIED_CHANGED events only. */
  modified?: boolean;
  /** What another program did to the file: DISK_STATE_CHANGED events only. */
  diskState?: DiskState;
  /** The encoding of the file: ENCODING_CHANGED events only. */
  encoding?: FileEncoding;
  /**
   * Additive (issue #1 Phase 5): the exact DocumentLocation to restore in
   * the renderer when a Back/Forward navigation restored a stamped history
   * entry. Only ever present on ACTIVE_FILE events.
   */
  location?: DocumentLocation;
  /**
   * Additive (issue #1 Phase 5): the definition range to land on after a
   * cross-file reference jump. Only ever present on ACTIVE_FILE events.
   */
  targetRange?: SourceRange;
  /** The line to go to, counted from 1: that of a heading, or of an outline. */
  targetLine?: number;
  /**
   * The author opened the document or went to it, so its pane takes the
   * keyboard, as the group in which VS Code opens an editor. A document that
   * becomes the active one because another one closed or lost its file has
   * not this (`preserveFocus` of VS Code). Only on ACTIVE_FILE events.
   */
  takesKeyboard?: true;
  /**
   * A document's whole collaboration state — its annotations, and its
   * review if one is active — as one snapshot. Broadcast on every
   * annotation and review mutation (DP_EVENTS.DOCUMENT_COLLABORATION); the
   * renderer's document-collaboration Pinia store is the only reader.
   */
  collaborationSession?: DocumentCollaborationSession;
  /**
   * The renderer-ready failure payload for FILE_REMOTE_CHANGE_ERROR events.
   * The message is suitable for the visible error surface; diagnostic retains
   * the complete stack or serialized rejection for renderer diagnostics.
   */
  documentLoadError?: {
    message: string;
    diagnostic: string;
  };
};

/** The leaf that an event is about, and what the event says besides its tabs. */
type LeafContext = DocumentsUpdateContext & { windowId: string; leafId: string };

/** A `documents-update` message to the windows: the event and what it concerns. */
export type DocumentsUpdateBroadcast = { event: DP_EVENTS; context: DocumentsUpdateContext };

/** A close that the provider refused, and what the author's answer to it does. */
interface RefusedClose {
  /** Repeats the close that was refused. */
  repeat: () => Promise<void>;
  /**
   * The author answered the prompt of that close with "discard", and the
   * discard failed: the buffer still holds the text that the author threw
   * away.
   */
  textDiscarded: boolean;
}

/**
 * The message of a refusal: what the application did not do and the cause.
 * The message of a refused quit also says what its action does, because the
 * label "Quit anyway" does not name the document that it changes.
 */
type RefusalMessage = (cause: string) => string;

const REVIEW_NOT_SAVED: Record<RefusedAction, RefusalMessage> = {
  close: (cause) => `The review could not be saved, so this document was left open: ${cause}`,
  reload: (cause) => `The review could not be saved, so the disk version was not loaded: ${cause}`,
  quit: (cause) =>
    `The review could not be saved, so the application did not quit: ${cause}\n` +
    '"Quit anyway" quits. The review stays as it was last saved, and it returns when the document is opened.',
};

const CHANGES_NOT_DISCARDED: Record<"close" | "quit", RefusalMessage> = {
  close: (cause) =>
    `The unsaved changes could not be discarded, so this document was left open: ${cause}`,
  quit: (cause) =>
    `The unsaved changes could not be discarded, so the application did not quit: ${cause}\n` +
    '"Quit anyway" closes this document without its unsaved changes and quits.',
};

/**
 * Holds all information associated with a document that is currently loaded
 */
interface Document {
  /**
   * Opaque document identifier. Stable for the lifetime of
   * a loaded document; used as the key for all agent API operations.
   */
  documentId: string;
  /**
   * The absolute path to the file
   */
  filePath: string;
  /**
   * The encoding, the byte order mark and the line ends of the file, which a
   * save gives back to it. The document itself has none of them.
   */
  format: FileFormat;
  /** The modification time of the file when it was last read or saved. */
  modtime: number;
  /**
   * The file type (e.g. Markdown, JSON, YAML)
   */
  type: DocumentType;
  /**
   * The current version of the document in memory
   */
  currentVersion: number;
  /**
   * The last version for which full updates are available. Editors with a
   * version less than minimumVersion will need to reload the document.
   */
  minimumVersion: number;
  /**
   * The text that the file has, as the application last read or wrote it;
   * undefined while the file has a text that the application did not take
   * over. The document has unsaved text when its text differs from this one,
   * so an undo back to the saved text leaves nothing to save.
   */
  savedText: Text | undefined;
  /**
   * This is a duplicate of whatever has been last written to disk. It is used
   * to double check whether a change event actually changed the content of a
   * file or if the file remains the same on disk as in buffer.
   */
  lastSavedContent: string;
  /** The hash of `content`, which `readSavedDiskSha256` took last. */
  savedHash?: { content: string; sha256: string };
  /**
   * Holds all updates between minimumVersion and currentVersion in a granular
   * form.
   */
  updates: SerializedUpdate[];
  /**
   * The actual document text in a CodeMirror format.
   */
  document: Text;
  /**
   * The counts of the text that was last read or saved, for the word count
   * statistics; undefined for a file that is not Markdown, and for one whose
   * counts could not be read. The workspace service counts, so neither a load
   * nor a save waits for them.
   */
  savedCounts: Promise<TextCounts | undefined>;
  /**
   * Holds an optional save timeout. This is for when users have indicated they
   * want autosaving.
   */
  saveTimeout: undefined | NodeJS.Timeout;
  /**
   * The loads of the file that the undo histories of the editors have as a
   * step, by the id of the step: the file that the text before each load was
   * made from, and the file that was loaded.
   */
  fileSteps: Map<string, { before: FileState; after: FileState }>;
}

/** What the document knows of the file that it was last read from or saved to. */
interface FileState {
  text: Text;
  format: FileFormat;
  modtime: number;
}

function fileStateOf(doc: Document): FileState {
  const text = doc.savedText ?? Text.of(doc.lastSavedContent.split("\n"));
  return { text, format: doc.format, modtime: doc.modtime };
}

/**
 * Whether the document has text that its file does not have. An equal text
 * shares nearly all of its nodes with the saved one, and `Text.eq` skips
 * those, so this costs nothing that grows with the document.
 */
function hasUnsavedText(doc: Document): boolean {
  return doc.savedText === undefined || !doc.document.eq(doc.savedText);
}

/**
 * Whether the document has text that the author did not save. It is not so for
 * a document that another program's change left with the text of its last load
 * or save.
 */
function hasTextOfAuthor(doc: Document): boolean {
  return doc.savedText === undefined
    ? !doc.document.eq(Text.of(doc.lastSavedContent.split("\n")))
    : hasUnsavedText(doc);
}

export type DocumentAuthorityIPCContract = {
  "get-document": {
    request: { payload: { filePath: string } };
    response: { content: string; type: DocumentType; startVersion: number };
  };
  "pull-updates": {
    request: { payload: { filePath: string; version: number } };
    response: SerializedUpdate[] | false;
  };
  "push-updates": {
    request: {
      payload: EditorEdits;
    };
    response: boolean;
  };
};

/**
 * Why a save was refused. The provider never presents this itself: a blocking
 * `dialog.showErrorBox` freezes the main process until it is dismissed, which
 * is both hostile to the user and unobservable to any automated driver. The
 * renderer owns presentation and surfaces these as closable toasts, matching
 * the rule recorded in win-main/util/recoverable-reference-errors.ts.
 */
// These cross IPC, so @dts/common/documents owns them; re-exported here
// because callers throughout main import them from the provider.
export type {
  SaveFileResult,
  SaveRefusal,
  SaveRefusalReason,
  SaveRefusedBroadcast,
} from "@dts/common/documents";
export { SAVE_REFUSED_CHANNEL } from "@dts/common/documents";

// Most document manager commands require a leaf location, described by the
// window and leaf IDs.
type LeafLoc = { windowId: string; leafId: string };
export type DocumentManagerIPCContract = {
  "set-pinned": {
    request: { payload: LeafLoc & { path: string; pinned: boolean } };
    response: undefined;
  };
  "retrieve-tab-config": {
    request: { payload: { windowId: string } };
    response: LeafNodeJSON | BranchNodeJSON;
  };
  // targetRange/sourceLocation are additive (issue #1 Phase 5): a reference
  // jump lands on targetRange in the opened document and stamps the origin
  // pane's current history entry with sourceLocation so Back can restore it.
  // windowId/leafId/newTab are optional, exactly like the corresponding
  // openFile() parameters: callers such as the sidebar and renderers open
  // files without naming a pane and let the manager pick one.
  "open-file": {
    request: {
      payload: {
        path: string;
        windowId?: string;
        leafId?: string;
        newTab?: boolean;
        targetRange?: SourceRange;
        targetLine?: number;
        sourceLocation?: DocumentLocation;
      };
    };
    response: boolean;
  };
  // A command that writes, closes or reads the text of open documents holds
  // the edits of the editors of its window that a push did not confirm yet
  // (`windowEdits`), so it acts on the text that the author sees (#237).
  "close-file": {
    request: { payload: LeafLoc & { path: string; edits: EditorEdits[] } };
    response: boolean;
  };
  "reopen-closed-tab": {
    request: { payload: { windowId: string } };
    response: boolean;
  };
  "close-other-tabs": {
    /** Each tab of the pane but the tab of `path` and the pinned tabs. */
    request: { payload: LeafLoc & { path: string; edits: EditorEdits[] } };
    response: boolean;
  };
  "close-all-tabs": {
    /** Without `leafId` each pane of the window; with it that pane only. */
    request: { payload: { windowId: string; leafId?: string; edits: EditorEdits[] } };
    response: boolean;
  };
  "save-all": {
    request: { payload: { windowId: string; edits: EditorEdits[] } };
    response: boolean;
  };
  "save-all-and-close": {
    request: { payload: { windowId: string; edits: EditorEdits[] } };
    response: boolean;
  };
  "close-file-everywhere": {
    request: { payload: { path: string } };
    response: boolean;
  };
  "load-from-disk": {
    request: { payload: { path: string; edits: EditorEdits[] } };
    response: undefined;
  };
  /** Writes the text of the document over what another program wrote. */
  "overwrite-disk-version": {
    request: { payload: { path: string; edits: EditorEdits[] } };
    response: SaveFileResult;
  };
  /** The text of the file and the text of the document, for a comparison. */
  "compare-with-disk": {
    request: { payload: { path: string; edits: EditorEdits[] } };
    response: { disk: string; editor: string };
  };
  "get-disk-states": {
    request: { payload?: undefined };
    response: Record<string, DiskState>;
  };
  /** The encoding of the file of each loaded document. */
  "get-file-encodings": {
    request: { payload?: undefined };
    response: Record<string, FileEncoding>;
  };
  /** Gives the file of a document the encoding UTF-8 and saves the document. */
  "save-as-utf-8": {
    request: { payload: { path: string; edits: EditorEdits[] } };
    response: SaveFileResult;
  };
  "close-without-review": {
    request: { payload: { documentId: string } };
    response: boolean;
  };
  // The path of the copy, or undefined when the author chose no file.
  "save-copy": {
    request: { payload: { path: string } };
    response: string | undefined;
  };
  "sort-open-files": {
    request: { payload: LeafLoc & { newOrder: string[] } };
    response: undefined;
  };
  "get-file-modification-status": {
    request: { payload?: undefined };
    response: string[];
  };
  // The store's hydration pull: one caller resolves it and caches the
  // result, every other pane of the same path reads the cache. Every
  // subsequent update reaches the store through the broadcast alone.
  "get-collaboration-session": {
    request: { payload: { path: string } };
    response: DocumentCollaborationSession | undefined;
  };
  /** The state of the documents of the workspaces, or of one document. */
  "get-workspace-collaboration-sessions": {
    request: { payload: { documentPath?: string } };
    response: WorkspaceCollaborationListing;
  };
  /** Moves a file of collaboration state that cannot be read aside; answers where it is. */
  "set-aside-collaboration-file": {
    request: { payload: { file: string } };
    response: string;
  };
  /** Takes the collaboration state away from a path where no document is. */
  "set-aside-collaboration-state": {
    request: { payload: { documentPath: string } };
    response: undefined;
  };
  "move-file": {
    request: {
      payload: {
        originWindow: string;
        targetWindow: string;
        originLeaf: string;
        targetLeaf: string;
        path: string;
      };
    };
    response: undefined;
  };
  "split-leaf": {
    request: {
      payload: {
        originWindow: string;
        originLeaf: string;
        direction: "horizontal" | "vertical";
        insertion: "before" | "after";
        path?: string;
        fromWindow?: string;
        fromLeaf?: string;
        /** Shows the document in both panes: the tab stays where it is. */
        copy?: boolean;
      };
    };
    /** The new pane, or undefined when the pane to split is gone. */
    response: string | undefined;
  };
  // The place of the author in a document, for the next editor that opens it.
  "get-document-place": {
    request: { payload: { path: string; leafId: string } };
    response: DocumentLocation | undefined;
  };
  "set-document-place": {
    request: { payload: { leafId: string; location: DocumentLocation } };
    response: undefined;
  };
  "close-leaf": { request: { payload: LeafLoc }; response: undefined };
  "focus-leaf": { request: { payload: LeafLoc }; response: undefined };
  "set-branch-sizes": {
    request: {
      payload: { windowId: string; branchId: string; sizes: number[] };
    };
    response: undefined;
  };
  // The author leaves a place of a document: by a command that goes to another
  // place of it (`jump`), or because the pane shows another document.
  // location is additive (issue #1 Phase 5): the current DocumentLocation of
  // the navigating pane, stamped onto the current history entry before the
  // move so the opposite direction can restore it.
  "leave-place": {
    request: { payload: LeafLoc & { location: DocumentLocation; jump: boolean } };
    response: undefined;
  };
  "navigate-forward": {
    request: { payload: LeafLoc & { location?: DocumentLocation } };
    response: undefined;
  };
  "navigate-back": {
    request: { payload: LeafLoc & { location?: DocumentLocation } };
    response: undefined;
  };
  // Additive (issue #1 Phase 5): whether the leaf's session history has
  // entries before/after the pointer (Back/Forward enabled state).
};

export type DocumentManagerIPCAPI = IPCMessage<DocumentManagerIPCContract>;

/** One chunk decision, fenced on the generation and the text it was formed against. */
export type ReviewDecisionInput = {
  reviewId: string;
  chunkId: string;
  decision: ChunkDecision;
} & ReviewMutationPrecondition;

/**
 * A comment attached to one outstanding suggestion without deciding it.
 * The stable suggestion id selects the comment owner.
 */
export type ReviewChunkCommentInput = {
  reviewId: string;
  chunkId: string;
  text: string;
} & ReviewMutationPrecondition;

/** Accepting every remaining chunk, under the same fence one decision uses. */
export type ReviewAcceptAllInput = {
  reviewId: string;
} & ReviewMutationPrecondition;
export type WorkspaceReviewAcceptAllInput = {
  path: string;
  reviewId: string;
} & ReviewMutationPrecondition;

/** Discarding a review, under the same fence one decision uses. */
export type ReviewClearInput = {
  reviewId: string;
} & ReviewMutationPrecondition;

/**
 * A comment adjudicates nothing and moves no text, so it fences on the review
 * generation alone.
 */
export interface ReviewCommentInput {
  reviewId: string;
  text: string;
  expectedReviewGeneration: number;
}

/**
 * The owner comments on a selection. `path` resolves to the loaded
 * document's documentId inside the handler; there is no `actor` field here
 * because the renderer's owner-facing channel is the only caller and the
 * handler hardcodes `'owner'` — an agent has no path to this channel at all.
 */
export interface CreateAnnotationIpcInput {
  path: string;
  from: number;
  to: number;
  instruction: string;
  expectedAnnotationGeneration: number;
  /** The edits of the editor in whose text the range is. */
  edits: EditorEdits;
}

/** One more turn of an annotation thread, posted by the owner. */
export interface AddAnnotationMessageIpcInput {
  path: string;
  annotationId: string;
  text: string;
  expectedAnnotationGeneration: number;
}

/** The shape shared by resolve, reopen, and delete: an id and a fence. */
export interface AnnotationLifecycleIpcInput {
  path: string;
  annotationId: string;
  expectedAnnotationGeneration: number;
}

/** Reattach carries the owner's freshly picked range alongside the id. */
export interface ReattachAnnotationIpcInput {
  path: string;
  annotationId: string;
  from: number;
  to: number;
  expectedAnnotationGeneration: number;
  /** The edits of the editor in whose text the range is. */
  edits: EditorEdits;
}

/**
 * The two bulk owner moves need only the document and the fence of the
 * snapshot the panel rendered: the batch names its targets itself, so
 * neither carries an annotationId. The resolve batch's scope picks acted
 * remediation results ("acted", the default server-side) or every open
 * thread ("open").
 */
export interface BulkAnnotationIpcInput {
  path: string;
  expectedAnnotationGeneration: number;
}

export interface BulkAnnotationResolutionIpcInput extends BulkAnnotationIpcInput {
  /** The open annotations that the batch takes: those an agent marked acted, or all. */
  scope: "acted" | "open";
}

/**
 * The document operations the renderer invokes on their own typed channels,
 * one handler signature each. This provider owns the schema; the renderer
 * bridge composes it, so a wrong payload or a changed return type is a
 * compile error at the call site with no second map to keep in step.
 */
/** A recovery action on a frozen review, from the owner. */
export interface ReviewRecoveryIpcInput {
  reviewId: string;
  expectedReviewGeneration: number;
}

export type DocumentIpcHandlers = {
  "documents:save-file": (edits: EditorEdits) => SaveFileResult;
  "documents:decide-review-chunk": (
    input: ReviewDecisionInput,
  ) => ChunkDecisionResponse | ReviewFailure;
  "documents:comment-review-chunk": (
    input: ReviewChunkCommentInput,
  ) => ChunkCommentResponse | ReviewFailure;
  "documents:accept-all-review-chunks": (
    input: ReviewAcceptAllInput,
  ) => AcceptAllChunksResponse | ReviewFailure;
  "documents:accept-all-workspace-review-chunks": (
    input: WorkspaceReviewAcceptAllInput,
  ) => AcceptAllChunksResponse | ReviewFailure;
  "documents:clear-review": (input: ReviewClearInput) => ClearReviewResponse | ReviewFailure;
  "documents:add-review-comment": (
    input: ReviewCommentInput,
  ) => AddReviewCommentResponse | ReviewFailure;
  "documents:reapply-review": (
    input: ReviewRecoveryIpcInput,
  ) => ReapplyReviewResponse | ReviewFailure;
  "documents:discard-invalidated-review": (
    input: ReviewRecoveryIpcInput,
  ) => DiscardReviewResponse | ReviewFailure;
  "documents:return-invalidated-review": (
    input: ReviewRecoveryIpcInput,
  ) => AddReviewCommentResponse | ReviewFailure;
  "documents:create-annotation": (
    input: CreateAnnotationIpcInput,
  ) => TextAnnotation | AnnotationFailure;
  "documents:add-annotation-message": (
    input: AddAnnotationMessageIpcInput,
  ) => AnnotationMessage | AnnotationFailure;
  "documents:resolve-annotation": (
    input: AnnotationLifecycleIpcInput,
  ) => TextAnnotation | AnnotationFailure;
  "documents:reopen-annotation": (
    input: AnnotationLifecycleIpcInput,
  ) => TextAnnotation | AnnotationFailure;
  "documents:reattach-annotation": (
    input: ReattachAnnotationIpcInput,
  ) => TextAnnotation | AnnotationFailure;
  "documents:delete-annotation": (
    input: AnnotationLifecycleIpcInput,
  ) => TextAnnotation | AnnotationFailure;
  "documents:resolve-acted-annotations": (
    input: BulkAnnotationResolutionIpcInput,
  ) => { resolved: TextAnnotation[] } | AnnotationFailure;
  "documents:clear-resolved-annotations": (
    input: BulkAnnotationIpcInput,
  ) => { deleted: TextAnnotation[] } | AnnotationFailure;
};

export default class DocumentManager
  extends ProviderContract
  implements CollaborationDocumentAuthority
{
  /**
   * This array holds all open windows, here represented as document trees
   *
   * @var {DocumentTree[]}
   */
  private readonly _windows: DocumentWindows;
  private readonly _closedTabs: Map<string, string[]>;
  /**
   * The event emitter helps broadcast events across the main process
   *
   * @var {EventEmitter}
   */
  private readonly _emitter: EventEmitter;
  /**
   * The config file container persists the document tree data to disk so that
   * open editor panes & windows can be restored
   *
   * @var {PersistentDataContainer<DocumentWindowsJSON>}
   */
  private readonly _config: PersistentDataContainer<DocumentWindowsJSON>;

  /** The place of the author in each document. */
  private readonly _places: DocumentPlaces;
  /**
   * The process that watches currently opened files for remote changes
   *
   * @var {chokidar.FSWatcher}
   */
  private readonly _watcher: DocumentWatchdog;
  /** The removers of the listeners on the workspace index. */
  private readonly _removeIndexListeners: (() => void)[];

  /**
   * The files of open documents whose state on disk the author has to know:
   * another program changed the file and the document kept its text, or the
   * file is gone. An entry stays until a save, a load from disk or the disk
   * itself ends that state; until then a changed file is not written over
   * without the author's word.
   */
  private readonly _diskStates: Map<string, DiskState>;
  /**
   * The moves and renames that the application runs now: the path that
   * moves, and each path below it that the watcher reported as removed.
   */
  private readonly _runningMoves: Set<{ from: string; removed: Set<string> }>;

  /**
   * The disk modification time of the last remote change announced for each
   * kept document. A watcher emits several events for one change; the user
   * hears of each disk version once.
   */
  private readonly _announcedRemoteModtime: Map<string, number>;

  /** The documents that the windows show as modified (`_broadcastModifiedStates`). */
  private _announcedModified: ReadonlySet<string>;

  /**
   * Paths whose most recent remote reload failure has already been surfaced.
   * Watchdog duplicate events must not produce duplicate renderer toasts.
   *
   * @var {string[]}
   */
  private readonly _remoteChangeErrorShownFor: string[];

  /**
   * Committed review state. The store owns suggestions, the packet ledger,
   * and the review generation. Every decision about them is a pure
   * transition this provider prepares, persists, and commits.
   */

  /**
   * The agent-visible event bus. The store used to be an EventEmitter and
   * announce its own mutations, which meant a mutation was announced the
   * instant the store changed — before the document had the working text the
   * event described. Emission belongs to whoever commits, so it lives here.
   */
  public readonly agentEvents = new EventEmitter();

  /**
   * The id of each document path, and the path of each document id. The
   * two maps change together (_assignDocumentId, _moveDocumentId,
   * _forgetDocumentId): an id names one path, and a path has one id. An id
   * lasts while the application can name its path: a file on disk in an
   * open workspace, a loaded document, a tab. A listing of the Agent API
   * names each file of a workspace, so the maps follow the files that
   * exist, not each file that a listing ever named (#57).
   */
  private readonly _documentIdByPath: Map<string, string>;
  private readonly _documentPathById: Map<string, string>;

  /**
   * The paths that the index reported as removed while a loaded document or
   * a tab held them. The id of such a path goes when its last holder
   * closes and the file is still absent (syncWatchedFilePaths).
   */
  private readonly _removedHeldPaths: Set<string>;

  /**
   * The closes that the provider refused, by the id of the document that
   * stopped each one: its collaboration state could not be written, or the
   * discard of its unsaved text failed. closeWithoutReview acts on the
   * entry when the author decides to close without that state.
   */
  private readonly _refusedCloses: Map<string, RefusedClose>;

  /** The load of each document that is loading now (getDocument). */
  private readonly _pendingLoads = new Map<
    string,
    Promise<{ content: string; type: DocumentType; startVersion: number }>
  >();

  /**
   * The one owner of a document's collaboration transactions — its review
   * and its annotations: per-document locking, persist-before-commit
   * ordering, and committed-event emission. Every mutation of either half,
   * from every transport, runs through it, and one sidecar per document (in
   * app data, keyed by canonical path) is what it writes through to.
   */
  private readonly _reviewApplication: CollaborationApplicationService;

  /**
   * This holds all currently opened documents somewhere across the app.
   *
   * @var {Document[]}
   */
  private readonly documents: Document[];

  private _shuttingDown: boolean;

  /** True while the before-quit save-or-discard dialog is unanswered. */
  private _quitPromptOpen: boolean;

  private readonly _lastEditor: {
    windowId: string | undefined;
    leafId: string | undefined;
  };

  constructor(private readonly _app: DocumentManagerApp) {
    super();

    const containerPath = path.join(app.getPath("userData"), "documents.yaml");

    this._windows = {};
    this._closedTabs = new Map();
    this._emitter = new EventEmitter();
    this._config = new PersistentDataContainer(containerPath, "yaml", (filePath, failure) => {
      showStoreWriteFailure(this._app.log, this._app.windows, filePath, failure);
    });
    this._places = new DocumentPlaces(
      path.join(app.getPath("userData"), "document-places.json"),
      (leafId) => Object.values(this._windows).some((tree) => tree.findLeaf(leafId) !== undefined),
      (filePath, failure) => {
        showStoreWriteFailure(this._app.log, this._app.windows, filePath, failure);
      },
    );
    this._diskStates = new Map();
    this._runningMoves = new Set();
    this._announcedRemoteModtime = new Map();
    this._remoteChangeErrorShownFor = [];
    this._reviewApplication = new CollaborationApplicationService({
      authority: this,
      databaseFile: path.join(app.getPath("userData"), "collaboration.sqlite"),
      legacySidecarDirectory: path.join(app.getPath("userData"), "review-sidecars"),
      emit: (event, payload) => {
        this.emitAgentEvent(event, payload);
      },
      warn: (message) => {
        this._app.log.warning(`[DocumentManager] ${message}`);
      },
      backupFailed: (filePath, cause) => {
        const payload: BackupFailedBroadcast = { filePath, cause };
        this._tellAbout(filePath, undefined, BACKUP_FAILED_CHANNEL, payload);
      },
    });
    this._documentIdByPath = new Map();
    this._documentPathById = new Map();
    this._removedHeldPaths = new Set();
    this._refusedCloses = new Map();
    this.documents = [];
    this._announcedModified = new Set();
    this._shuttingDown = false;
    this._quitPromptOpen = false;
    this._lastEditor = {
      windowId: undefined,
      leafId: undefined,
    };

    // Start up the chokidar process
    this._watcher = this._app.fsal.getWatchdog();

    this._watcher.on("change", (event, filePath) => {
      const changeEvent: unknown = event;
      const changedPath: unknown = filePath;
      if (typeof changedPath !== "string") {
        this._app.log.warning("[DocumentManager] Ignoring watchdog change with a non-string path.");
        return;
      }
      // A file that was removed and is written again arrives as `add`: the
      // watcher follows the path of a tab through a removal.
      if (changeEvent !== "unlink" && changeEvent !== "change" && changeEvent !== "add") {
        this._app.log.warning(
          `[DocumentManager] Received unexpected event ${String(changeEvent)} for ${changedPath}.`,
        );
        return;
      }
      this._app.log.info(`[DocumentManager] Processing ${changeEvent} for ${changedPath}`);

      if (changeEvent === "unlink") {
        this._handleRemoval(changedPath);
      } else {
        this._handleFileOnDisk(changedPath);
      }
    });

    this._removeIndexListeners = [
      this._app.workspaceService.on("listing-changed", this._onListingChanged),
      this._app.workspaceService.on("workspace-indexed", () => {
        // The Quarto books of the roots are known now, also to a service
        // process that replaced another one and has no bibliographies yet.
        this.startDatabaseSynchronization();
      }),
    ];

    /**
     * Hook the event listener that directly communicates with the editors
     */
    // Loading a document reattaches its sidecar, and an authority update
    // rewrites the reviewed working text: both are review writers, so both
    // take the same per-document lock every other writer takes.
    handleInvokeChannel("documents-authority", {
      "pull-updates": async (_event, { payload }) =>
        await this.pullUpdates(payload.filePath, payload.version),
      "push-updates": async (_event, { payload }) => await this.pushUpdates(payload),
      "get-document": async (_event, { payload }) =>
        await this._reviewApplication.withDocumentLock(
          this.ensureDocumentId(payload.filePath),
          async () => {
            const document = await this.getDocument(payload.filePath);
            // An edit sends no collaboration state, so the window can hold a
            // session from before the version that the editor starts with,
            // and the editor has no updates to map it through.
            this.broadcastCollaborationState(this.ensureDocumentId(payload.filePath));
            return document;
          },
        ),
    });

    // The document operations the renderer drives on their own channels. Each
    // one is a single typed handler, so the payload and the response are the
    // handler's own signature rather than a branch of a multiplexer.
    const operations = new IpcListener<DocumentIpcHandlers>();
    operations.handle("documents:save-file", async (_event, edits) => {
      return await this.saveEditorText(edits);
    });
    operations.handle("documents:decide-review-chunk", async (_event, input) => {
      const { reviewId, chunkId, decision, ...precondition } = input;
      return await this.decideReviewChunk(reviewId, chunkId, decision, precondition);
    });
    operations.handle("documents:comment-review-chunk", async (_event, input) => {
      const { reviewId, chunkId, text, ...precondition } = input;
      return await this.commentReviewChunk(reviewId, chunkId, text, precondition);
    });
    operations.handle("documents:accept-all-review-chunks", async (_event, input) => {
      const { reviewId, ...precondition } = input;
      return await this.acceptAllReviewChunks(reviewId, precondition);
    });
    operations.handle("documents:accept-all-workspace-review-chunks", async (_event, input) => {
      const { path, reviewId, ...precondition } = input;
      return await this._reviewApplication.acceptAllWorkspaceChunks({
        documentId: this.ensureDocumentId(path),
        documentPath: path,
        reviewId,
        precondition,
      });
    });
    operations.handle("documents:clear-review", async (_event, input) => {
      const { reviewId, ...precondition } = input;
      return await this.clearReview(reviewId, precondition);
    });
    operations.handle("documents:add-review-comment", async (_event, input) => {
      return await this.addReviewComment(
        input.reviewId,
        input.text,
        input.expectedReviewGeneration,
      );
    });
    operations.handle("documents:reapply-review", async (_event, input) => {
      return await this.reapplyReview(input.reviewId, input.expectedReviewGeneration);
    });
    operations.handle("documents:discard-invalidated-review", async (_event, input) => {
      return await this.discardInvalidatedReview(input.reviewId, input.expectedReviewGeneration);
    });
    operations.handle("documents:return-invalidated-review", async (_event, input) => {
      const recovery = await this._reviewRecoveryInput(
        input.reviewId,
        input.expectedReviewGeneration,
      );
      return "ok" in recovery
        ? recovery
        : await this._reviewApplication.returnInvalidatedReview(recovery);
    });
    // The owner-facing annotation channels. Each resolves `path` to a
    // documentId before touching the application service, and each
    // hardcodes 'owner' as the actor — the renderer has no field to smuggle
    // a different actor through, since the input types above declare none.
    operations.handle("documents:create-annotation", async (_event, input) => {
      const documentId = this.getDocumentId(input.path);
      if (documentId === undefined) {
        return this._annotationDocumentNotFound(input.path);
      }
      await this.takeEditorEdits(input.edits);
      return await this.createAnnotation(
        documentId,
        "owner",
        input.from,
        input.to,
        input.instruction,
        input.expectedAnnotationGeneration,
        input.edits.version + input.edits.updates.length,
      );
    });
    operations.handle("documents:add-annotation-message", async (_event, input) => {
      const documentId = this.getDocumentId(input.path);
      if (documentId === undefined) {
        return this._annotationDocumentNotFound(input.path);
      }
      return await this.addAnnotationMessage(
        documentId,
        input.annotationId,
        "owner",
        input.text,
        undefined,
        input.expectedAnnotationGeneration,
      );
    });
    operations.handle("documents:resolve-annotation", async (_event, input) => {
      const documentId = this.getDocumentId(input.path);
      if (documentId === undefined) {
        return this._annotationDocumentNotFound(input.path);
      }
      return await this.resolveAnnotation(
        documentId,
        input.annotationId,
        "owner",
        input.expectedAnnotationGeneration,
      );
    });
    operations.handle("documents:reopen-annotation", async (_event, input) => {
      const documentId = this.getDocumentId(input.path);
      if (documentId === undefined) {
        return this._annotationDocumentNotFound(input.path);
      }
      return await this.reopenAnnotation(
        documentId,
        input.annotationId,
        "owner",
        input.expectedAnnotationGeneration,
      );
    });
    operations.handle("documents:reattach-annotation", async (_event, input) => {
      const documentId = this.getDocumentId(input.path);
      if (documentId === undefined) {
        return this._annotationDocumentNotFound(input.path);
      }
      await this.takeEditorEdits(input.edits);
      return await this.reattachAnnotation(
        documentId,
        input.annotationId,
        "owner",
        input.from,
        input.to,
        input.expectedAnnotationGeneration,
        input.edits.version + input.edits.updates.length,
      );
    });
    operations.handle("documents:delete-annotation", async (_event, input) => {
      const documentId = this.getDocumentId(input.path);
      if (documentId === undefined) {
        return this._annotationDocumentNotFound(input.path);
      }
      return await this.deleteAnnotation(
        documentId,
        input.annotationId,
        "owner",
        input.expectedAnnotationGeneration,
      );
    });

    // The bulk owner moves over the annotations panel. They must also reach a
    // document no pane shows: the panel's workspace projection carries closed
    // documents' sidecar state, and the remediation backlog these clear sits
    // on documents the agent touched without ever opening them. So unlike the
    // single-id channels above, the path resolves to a documentId through the
    // collaboration sidecar when the document is not open, and each commit
    // runs on the open-or-closed ordering.
    operations.handle("documents:resolve-acted-annotations", async (_event, input) => {
      const documentId = await this._documentIdForBulkOwnerMutation(input.path);
      if (documentId === undefined) {
        return this._annotationDocumentNotFound(input.path);
      }
      return await this._resolveActedAnnotations(
        documentId,
        input.expectedAnnotationGeneration,
        input.scope,
      );
    });
    operations.handle("documents:clear-resolved-annotations", async (_event, input) => {
      const documentId = await this._documentIdForBulkOwnerMutation(input.path);
      if (documentId === undefined) {
        return this._annotationDocumentNotFound(input.path);
      }
      return await this._deleteResolvedAnnotations(documentId, input.expectedAnnotationGeneration);
    });

    // Finally, listen to events from the renderer
    handleInvokeChannel("documents-provider", {
      // A given tab should be set as pinned
      "set-pinned": (_event, { payload }) => {
        const { windowId, leafId, path, pinned } = payload;
        this.setPinnedStatus(windowId, leafId, path, pinned);
      },
      // Some main window has requested its tab/split view state
      "retrieve-tab-config": (_event, { payload }) => {
        // A window asks when it starts, and it can show the messages of a load.
        void this._loadUnsavedDocuments(payload.windowId);
        return this._windows[payload.windowId].toJSON();
      },
      "open-file": async (event, { payload }) => {
        const { windowId, leafId, path, newTab, targetRange, targetLine, sourceLocation } = payload;
        return await this.openFile(windowId, leafId, path, newTab, {
          targetRange,
          targetLine,
          sourceLocation,
        }).catch((error: unknown) => {
          showRefusalInWindow(event.sender, "open-file", error);
          throw error;
        });
      },
      "close-file": async (event, { payload }) => {
        const { windowId, leafId, path, edits } = payload;
        await this._takeEditsForClose(event.sender, edits);
        return await this.closeFile(windowId, leafId, path);
      },
      "reopen-closed-tab": async (_event, { payload }) =>
        await this.reopenClosedTab(payload.windowId),
      "close-other-tabs": async (event, { payload }) => {
        const { windowId, leafId, path, edits } = payload;
        await this._takeEditsForClose(event.sender, edits);
        return await this.closeOtherTabs(windowId, leafId, path);
      },
      "close-all-tabs": async (event, { payload }) => {
        await this._takeEditsForClose(event.sender, payload.edits);
        return await this.closeAllTabs(payload.windowId, payload.leafId);
      },
      "save-all": async (event, { payload }) => {
        await this._takeEditsForSave(event.sender, payload.edits);
        return await this.saveAll(payload.windowId);
      },
      "save-all-and-close": async (event, { payload }) => {
        await this._takeEditsForSave(event.sender, payload.edits);
        return await this.saveAllAndClose(payload.windowId);
      },
      "close-file-everywhere": async (_event, { payload }) =>
        await this.closeFileEverywhere(payload.path),
      "load-from-disk": async (_event, { payload }) => {
        if (!this.documents.some((doc) => doc.filePath === payload.path)) {
          return; // The document was closed; the next open reads the disk.
        }
        // The text of the file also replaces the last letters, which the author
        // typed and the window had not sent yet.
        await this.takeWindowEdits(payload.edits);
        await this.notifyRemoteChange(payload.path);
      },
      "overwrite-disk-version": async (_event, { payload }) => {
        await this.takeWindowEdits(payload.edits);
        return await this.saveFile(payload.path, { overwriteDiskVersion: true });
      },
      "compare-with-disk": async (_event, { payload }) => {
        await this.takeWindowEdits(payload.edits);
        const doc = this.documents.find((doc) => doc.filePath === payload.path);
        if (doc === undefined) {
          throw new Error(this._notLoadedMessage(payload.path));
        }
        return {
          disk: await this._app.fsal.loadAnySupportedFile(payload.path),
          editor: doc.document.toString(),
        };
      },
      "get-disk-states": () => Object.fromEntries(this._diskStates),
      "get-file-encodings": () =>
        Object.fromEntries(
          this.documents.map(({ filePath, format }) => [filePath, format.encoding]),
        ),
      "save-as-utf-8": async (_event, { payload }) => {
        await this.takeWindowEdits(payload.edits);
        return await this.saveAsUtf8(payload.path);
      },
      "close-without-review": async (_event, { payload }) =>
        await this.closeWithoutReview(payload.documentId),
      "save-copy": async (_event, { payload }) => await this.saveCopy(payload.path),
      "sort-open-files": (_event, { payload }) => {
        const { windowId, leafId, newOrder } = payload;
        this.sortOpenFiles(windowId, leafId, newOrder);
      },
      "get-file-modification-status": () => this.modifiedPaths(),
      "get-collaboration-session": (_event, { payload }) => {
        const docId = this.getDocumentId(payload.path);
        return docId === undefined ? undefined : this._collaborationSessionFor(docId, payload.path);
      },
      "get-workspace-collaboration-sessions": async (_event, { payload }) =>
        await this._workspaceCollaborationSessions(payload.documentPath),
      "set-aside-collaboration-file": async (_event, { payload }) =>
        await this._reviewApplication.setAsideUnreadableFile(payload.file),
      "set-aside-collaboration-state": async (_event, { payload }) => {
        await this._reviewApplication.setAsideDocuments([payload.documentPath]);
        return undefined;
      },
      "move-file": async (_event, { payload }) => {
        const { originWindow, originLeaf, targetWindow, targetLeaf, path } = payload;
        return await this.moveFile(originWindow, targetWindow, originLeaf, targetLeaf, path);
      },
      "split-leaf": async (_event, { payload }) => {
        const { originWindow, originLeaf, direction, insertion, path, fromWindow, fromLeaf, copy } =
          payload;
        return await this.splitLeaf(
          originWindow,
          originLeaf,
          direction,
          insertion,
          path,
          fromWindow,
          fromLeaf,
          copy,
        );
      },
      "get-document-place": (_event, { payload }) => this._places.get(payload.path, payload.leafId),
      "set-document-place": (_event, { payload }) => {
        this._places.set(payload.leafId, payload.location);
        return undefined;
      },
      "close-leaf": (_event, { payload }) => {
        return this.closeLeaf(payload.windowId, payload.leafId);
      },
      "focus-leaf": (_event, { payload }) => {
        return this._updateFocusLeaf(payload.windowId, payload.leafId);
      },
      "set-branch-sizes": (_event, { payload }) => {
        // NOTE that in this particular instance we do not emit an event. The
        // reason is that we need to prevent frequent reloads during resizing.
        // For as long as the window is open, the window will have the correct
        // sizes, and will only update those sizes here in the main process.
        // As soon as the window is closed, however, it will automatically
        // grab the correct sizes again.
        const branch = this._windows[payload.windowId].findBranch(payload.branchId);
        if (branch !== undefined) {
          branch.sizes = payload.sizes;
          this.syncToConfig();
        }
      },
      "leave-place": (_event, { payload: { windowId, leafId, location, jump } }) => {
        // The pane can have closed since.
        const tabs = this._windows[windowId]?.findLeaf(leafId)?.tabMan;
        if (jump) {
          tabs?.jumped(location);
        } else {
          tabs?.leftFile(location);
        }
        return undefined;
      },
      "navigate-forward": (_event, { payload }) => {
        this.navigateForward(payload.windowId, payload.leafId, payload.location);
        return undefined;
      },
      "navigate-back": (_event, { payload }) => {
        this.navigateBack(payload.windowId, payload.leafId, payload.location);
        return undefined;
      },
    });

    // Listen to the before-quit event by which we make sure to only quit the
    // application if the status of possibly modified files has been cleared.
    // We listen to this event, because it will fire *before* the process
    // attempts to close the open windows, including the main window, which
    // would result in a loss of data. NOTE: The exception is the auto-updater
    // which will close the windows before this event. But because we also
    // listen to close-events on the main window, we should be able to handle
    // this, if we ever switched to the auto updater.
    app.on("before-quit", (event) => {
      const parked = this._reviewedDocumentsWithoutPane();
      const unsaved = this._documentsToAskAbout(this.documents);
      if (parked.length === 0 && unsaved.length === 0) {
        this._shuttingDown = true;
        return;
      }
      event.preventDefault();

      // Re-entrancy guard: quit can be requested again while the prompt is
      // open (window-all-closed after the last window dies, the tray, a
      // second Ctrl+Q). Without it, each request stacks another identical
      // dialog over the unanswered first one.
      if (this._quitPromptOpen) {
        return;
      }
      this._quitPromptOpen = true;

      this._settleDocumentsBeforeQuit(parked)
        .then((mayQuit) => {
          this._quitPromptOpen = false;
          if (mayQuit) {
            app.quit();
          }
        })
        .catch((err) => {
          this._quitPromptOpen = false;
          this._app.log.error("[DocumentManager] Cannot ask user to save or omit changes!", err);
        });
    });
  } // END constructor

  /**
   * A document whose review has a proposal that the author did not decide
   * on. Its working text holds that proposal, so a prompt that asks about
   * many documents at one time (a quit, a window close) has no answer for
   * it: a save writes the proposal to the file before the author decided on
   * it, and a discard destroys the review. Each change of such a document
   * writes its sidecar before the buffer takes it, so the sidecar has the
   * working text and the review, and the next load of the document attaches
   * them (#146).
   */
  private _holdsUndecidedProposal(document: Document): boolean {
    return this._reviewApplication.getStatus(document.documentId)?.state === "active";
  }

  /**
   * Of `documents`, the ones whose unsaved text a prompt asks the author to
   * save or discard: a modified document that holds no undecided proposal.
   * A document with a frozen review is asked about only while a pane shows
   * it; `_reviewedDocumentsWithoutPane` parks the others.
   */
  private _documentsToAskAbout(documents: readonly Document[]): Document[] {
    const shown = this._pathsShownInPanes();
    return documents.filter((document) => {
      if (!this.isModified(document.filePath) || this._holdsUndecidedProposal(document)) {
        return false;
      }
      const state = this._reviewApplication.getStatus(document.documentId)?.state;
      return state !== "invalidated" || shown.has(document.filePath);
    });
  }

  /**
   * Resolves when no save of `documents` runs any more. A document reads as
   * modified until its save has ended, also when the file already has its
   * text. A question about unsaved text waits for this and then looks again,
   * so it does not name text that a running save writes. A save that fails
   * leaves its document modified, and the question names it.
   */
  private async _savesEnded(documents: readonly Document[]): Promise<void> {
    await Promise.all(
      documents.map((document) =>
        this._reviewApplication.withDocumentLock(document.documentId, async () => {}),
      ),
    );
  }

  /**
   * An agent proposal loads its document into the authority without a pane,
   * and the review's working text leaves that buffer modified where nobody is
   * looking at it. The sidecar is where a closed document's review lives, so
   * a quit detaches these the way closing their last tab would. A document
   * whose proposals the author all decided on is not here: its unsaved text
   * is text of the author, and the quit asks about it.
   */
  private _reviewedDocumentsWithoutPane(): Document[] {
    const shown = this._pathsShownInPanes();
    const asked = new Set(this._documentsToAskAbout(this.documents));
    return this.documents.filter(
      (document) =>
        !shown.has(document.filePath) &&
        !asked.has(document) &&
        this._reviewApplication.getReview(document.documentId) !== undefined,
    );
  }

  /**
   * Whether a quit has work to do before the process may end: a review to
   * park or a question for the author. The window provider keeps the last
   * window open exactly while this holds.
   */
  public settlesBeforeQuit(): boolean {
    return (
      this._reviewedDocumentsWithoutPane().length > 0 ||
      this._documentsToAskAbout(this.documents).length > 0
    );
  }

  /**
   * Tells the author something about one document, in one place. The window
   * that started the action gets the message. An event that no window
   * started (a quit, a change on disk, an autosave) goes to each window
   * whose panes show the document. The window provider gives the message to
   * the main window that the author used last when none of those can show
   * it.
   */
  private _tellAbout<C extends DocumentMessageChannel>(
    filePath: string,
    startedBy: string | undefined,
    channel: C,
    ...message: IpcBroadcastContracts[C]
  ): void {
    const addressed =
      startedBy !== undefined
        ? [startedBy]
        : Object.entries(this._windows)
            .filter(([, tree]) =>
              tree
                .getAllLeafs()
                .some((leaf) => leaf.tabMan.openFiles.some((file) => file.path === filePath)),
            )
            .map(([windowId]) => windowId);
    this._app.windows.tellMainWindows(addressed, channel, ...message);
  }

  private _pathsShownInPanes(): Set<string> {
    return new Set(
      Object.values(this._windows).flatMap((tree) =>
        tree.getAllLeafs().flatMap((leaf) => leaf.tabMan.openFiles.map((file) => file.path)),
      ),
    );
  }

  /**
   * Park every reviewed document no pane shows, then ask about the rest by
   * name. Resolves true when the quit may proceed. A detach or save that
   * fails keeps the app open and announces why, as a window close does.
   */
  private async _settleDocumentsBeforeQuit(parked: Document[]): Promise<boolean> {
    for (const document of parked) {
      const detached = await this._detachForClose(
        document.documentId,
        document.filePath,
        async () => {
          app.quit();
        },
        "quit",
      );
      if (!detached) {
        return false;
      }
      this._unload(document);
    }
    if (parked.length > 0) {
      this.syncWatchedFilePaths();
    }
    await this._savesEnded(this._documentsToAskAbout(this.documents));
    const unsaved = this._documentsToAskAbout(this.documents);
    if (unsaved.length === 0) {
      return true;
    }

    const opt: MessageBoxOptions = {
      type: "question",
      buttons: [trans("Save changes"), trans("Discard changes"), trans("Cancel")],
      defaultId: 0,
      cancelId: 2,
      title: trans("Unsaved changes"),
      message: trans("There are unsaved changes. Do you want to save or discard them?"),
      detail: this._quitPromptDetail(unsaved),
    };
    const { response } = await dialog.showMessageBox(opt);
    // 0 = Save, 1 = Don't save, 2 = Cancel
    if (response === 2) {
      this._app.log.verbose("User cancelled save-dialog; not quitting.");
      return false;
    }
    for (const document of unsaved) {
      if (response === 0) {
        const saved = await this.saveFile(document.filePath);
        if (!saved.ok) {
          this._announceSaveRefusal(document.filePath, saved);
          return false;
        }
      } else if (
        !(await this._discardForClose(
          document,
          async () => {
            app.quit();
          },
          "quit",
        ))
      ) {
        return false;
      }
    }
    return true;
  }

  /**
   * The documents that the quit prompt asks about, one path for each line.
   * A modified document in a pane that the prompt does not ask about is
   * named after them with the reason, so the author knows where its text is.
   */
  private _quitPromptDetail(unsaved: Document[]): string {
    const shown = this._pathsShownInPanes();
    const kept = this.documents.filter(
      (document) =>
        shown.has(document.filePath) &&
        this.isModified(document.filePath) &&
        this._holdsUndecidedProposal(document),
    );
    const asked = unsaved.map((document) => document.filePath).join("\n");
    if (kept.length === 0) {
      return asked;
    }
    const keptPaths = kept.map((document) => document.filePath).join("\n");
    return `${asked}\n\n${trans("Not saved and not discarded, because a review has open proposals. The text and the review return at the next start:")}\n${keptPaths}`;
  }

  /**
   * Use this method to ask the user whether or not the window identified with
   * the windowId may be closed. If this function returns true, the user agreed
   * to drop all changes, or there were no changes contained in the window.
   *
   * @param   {string}            windowId    The window in question
   * @param   {Function}          closeAgain  Repeats the close of the window (closeWindow)
   *
   * @return  {Promise<boolean>}              Returns false if the window may not be closed
   */
  public async askUserToCloseWindow(
    windowId: string,
    closeAgain: () => Promise<void>,
  ): Promise<boolean> {
    if (this.isClean(windowId)) {
      return true;
    }

    // A document that holds an undecided proposal is neither saved nor
    // discarded here: closeWindow puts its text and its review in the sidecar.
    await this._savesEnded(this._documentsToAskAbout(this._windowExclusiveDocuments(windowId)));
    const asked = this._documentsToAskAbout(this._windowExclusiveDocuments(windowId));
    if (asked.length === 0) {
      return await this.closeWindow(windowId, closeAgain);
    }

    const result = await this._app.windows.askSaveChanges();
    // 0 = Save, 1 = Don't save, 2 = Cancel
    if (result.response === 1) {
      // Discard, which is what the button says: the buffers go back to their
      // disk bytes and every review over the discarded text is destroyed.
      // Marking them clean and keeping the text was the older behaviour; a
      // pane in another window then still showed the omitted edit, and a
      // review's sidecar reattached it after the next restart.
      //
      // Only this window's documents: the prompt named this window's unsaved
      // changes, and a discard that reached every loaded document would throw
      // away edits the user is still holding in another window.
      for (const document of asked) {
        if (!(await this._discardForClose(document, closeAgain, "close", windowId))) {
          return false;
        }
      }

      // If we're not shutting down, this function will only be called for when
      // the user wants to actively close a window for good
      return await this.closeWindow(windowId, closeAgain);
    } else if (result.response === 0) {
      // Save this window's docs — the same set the discard branch throws away.
      for (const document of asked) {
        const saved = await this.saveFile(document.filePath);
        if (!saved.ok) {
          this._announceSaveRefusal(document.filePath, saved, windowId);
          return false;
        }
      }

      // If we're not shutting down, this function will only be called for when
      // the user wants to actively close a window for good
      return await this.closeWindow(windowId, closeAgain);
    } else {
      return false;
    }
  }

  async boot(): Promise<void> {
    // Loads in all openFiles
    this._app.log.verbose("Document Manager starting up ...");

    if (!(await this._config.isInitialized())) {
      this._app.log.info("[Document Manager] Initializing document storage ...");
      const tree = new DocumentTree();
      const key = uuid4();
      await this._config.init({ [key]: tree.toJSON() });
    }

    const unsaved = await this._documentsWithUnsavedText();
    await this._places.boot();
    const treedata = await this._config.get();
    for (const key in treedata) {
      try {
        // Make sure to fish out invalid paths before mounting the tree
        const tree = DocumentTree.fromJSON(treedata[key]);
        for (const leaf of tree.getAllLeafs()) {
          for (const file of leaf.tabMan.openFiles.map((x) => x.path)) {
            // A failed access check gives no answer. The tab stays, and the
            // document reports the error of the file when it loads.
            const gone = await this._app.fsal
              .testAccess(file, FSConstants.F_OK | FSConstants.W_OK | FSConstants.R_OK)
              .then(
                (accessible) => !accessible,
                (err: Error) => {
                  this._app.log.error(
                    `[Document Provider] Could not test the access to ${file}: ${err.message}`,
                    err,
                  );
                  return false;
                },
              );
            if (gone && !unsaved.includes(file)) {
              leaf.tabMan.closeFile(file);
              continue;
            }
            await this._restoreUnderRealPath(leaf, file);
          }
          if (leaf.tabMan.openFiles.length === 0) {
            leaf.parent.removeNode(leaf);
          }
        }
        this._windows[key] = tree;
        this.broadcastEvent(DP_EVENTS.NEW_WINDOW, { key });
      } catch (err: unknown) {
        if (err instanceof Error) {
          this._app.log.error(
            `[Document Provider] Could not instantiate window ${key}: ${err.message}`,
            err,
          );
        } else {
          this._app.log.error(
            `[Document Provider] Could not instantiate window ${key}: Unknown error`,
            err,
          );
        }
      }
    }

    if (Object.keys(treedata).length === 0) {
      this._app.log.warning("[Document Manager] Creating new window since all are closed.");
      const key = uuid4();
      this._windows[key] = new DocumentTree();
      this.broadcastEvent(DP_EVENTS.NEW_WINDOW, { key });
    }

    // The panes are written to disk after they change, so the last session can
    // have ended before the tab of a document with unsaved text was in them.
    const shown = this._pathsShownInPanes();
    const tabs = Object.values(this._windows)[0]?.getAllLeafs()[0]?.tabMan;
    for (const filePath of unsaved) {
      if (tabs !== undefined && !shown.has(filePath)) {
        const active = tabs.activeFile;
        tabs.openFile(filePath, false);
        if (active !== null) {
          tabs.activeFile = active;
        }
      }
    }

    // Sync everything after boot
    this.syncWatchedFilePaths();
    this.startDatabaseSynchronization();
    this.syncToConfig();

    this._app.log.info(`[Document Manager] Restored ${this.windowCount()} open windows.`);
  }

  /**
   * The documents whose text the last session did not save or discard
   * before it ended. State that cannot be read gives none here, and the
   * document reports that error when it loads.
   */
  private async _documentsWithUnsavedText(): Promise<string[]> {
    return await this._reviewApplication.documentsWithUnsavedText().catch((err: unknown) => {
      this._app.log.error("[Document Manager] Could not read the backups of unsaved text", err);
      return [];
    });
  }

  /**
   * Loads each document of a window that has unsaved text of the last
   * session. Any other tab loads its document when an editor shows it; this
   * one is modified before that, so its tab says so and its close asks.
   */
  private async _loadUnsavedDocuments(windowId: string): Promise<void> {
    const shown = new Set(
      this._windows[windowId]
        .getAllLeafs()
        .flatMap((leaf) => leaf.tabMan.openFiles.map((file) => file.path)),
    );
    for (const filePath of await this._documentsWithUnsavedText()) {
      if (shown.has(filePath)) {
        await this.getDocument(filePath).catch((err: unknown) => {
          this._app.log.error(`[Document Manager] Could not load ${filePath}`, err);
        });
      }
    }
  }

  public windowCount(): number {
    return Object.keys(this._windows).length;
  }

  public windowKeys(): string[] {
    return Object.keys(this._windows);
  }

  public leafIds(windowId: string): string[] {
    if (!(windowId in this._windows)) {
      return [];
    }

    return this._windows[windowId].getAllLeafs().map((leaf) => leaf.id);
  }

  public newWindow(): void {
    const newTree = new DocumentTree();
    const existingKeys = Object.keys(this._windows);
    let key = uuid4();
    while (existingKeys.includes(key)) {
      key = uuid4();
    }

    this._windows[key] = newTree;
    this.broadcastEvent(DP_EVENTS.NEW_WINDOW, { key });
    this.syncToConfig();
  }

  /**
   * Removes a window from the provider. Resolves false when the window
   * must stay: the collaboration state of one of its documents could not
   * be written (_detachForClose). `closeAgain` is the request of the
   * window owner that repeats this close.
   */
  public async closeWindow(windowId: string, closeAgain: () => Promise<void>): Promise<boolean> {
    if (this._shuttingDown) {
      return true; // During shutdown only the WindowManager should close windows
    }

    const isLastWindow = Object.values(this._windows).length === 1;

    if (windowId in this._windows && !isLastWindow) {
      // NOTE: By doing this, we always retain the window state of the last and
      // only window that is open. This means that, while additional windows
      // will be forgotten after closing, the last and final one will always
      // retain its state.
      // TODO: If we ever implement workspaces, etc., this safeguard won't be
      // necessary anymore.
      this._app.log.info(`[Documents Manager] Closing window ${windowId}!`);
      // An editor of the window can load a document again while a later
      // document detaches (pullUpdates), so the window goes only when none
      // of its documents is loaded.
      let exclusive = this._windowExclusiveDocuments(windowId);
      while (exclusive.length > 0) {
        for (const document of exclusive) {
          const detached = await this._detachForClose(
            document.documentId,
            document.filePath,
            closeAgain,
            "close",
            windowId,
          );
          if (!detached) {
            return false;
          }
          this._unload(document);
        }
        exclusive = this._windowExclusiveDocuments(windowId);
      }
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete this._windows[windowId];
      this._closedTabs.delete(windowId);
      this.syncToConfig();
      this.syncWatchedFilePaths();
    }
    return true;
  }

  // Enable global event listening to updates of the config
  on(evt: string, callback: (...args: unknown[]) => void): void {
    this._emitter.on(evt, callback);
  }

  once(evt: string, callback: (...args: unknown[]) => void): void {
    this._emitter.once(evt, callback);
  }

  // Also do the same for the removal of listeners
  off(evt: string, callback: (...args: unknown[]) => void): void {
    this._emitter.off(evt, callback);
  }

  async shutdown(): Promise<void> {
    // We MUST under all circumstances properly call the close() function on
    // every chokidar process we utilize. Otherwise, the fsevents dylib will
    // still hold on to some memory after the Electron process itself shuts down
    // which will result in a crash report appearing on macOS.
    for (const remove of this._removeIndexListeners) {
      remove();
    }
    await runEachStep([
      async () => {
        await this._watcher.shutdown();
      },
      async () => {
        this._reviewApplication.close();
      },
      async () => {
        await this._config.shutdown();
      },
      async () => {
        await this._places.shutdown();
      },
    ]);
  }

  /**
   * A removal that the index reports ends the id of each path at or inside
   * it whose file is absent. A path that a loaded document or a tab holds
   * keeps its id until it closes: the document can outlive its file (§14),
   * and its tab shows that the file is gone until the index lists it again.
   * A path that a rule hides is a removal for the index; its file is on
   * disk and keeps its id.
   */
  private readonly _onListingChanged = (change: { added: string[]; removed: string[] }): void => {
    const { added, removed } = change;
    for (const filePath of added) {
      if (this._diskStates.get(filePath) === "removed") {
        this._handleFileOnDisk(filePath);
      }
    }
    if (removed.length === 0) {
      return;
    }
    const held = this._heldPaths();
    for (const filePath of held) {
      if (removed.some((removedPath) => isAtOrInsideRoot(filePath, removedPath))) {
        this._handleRemoval(filePath);
      }
    }
    for (const filePath of [...this._documentIdByPath.keys()]) {
      if (!removed.some((removedPath) => isAtOrInsideRoot(filePath, removedPath))) {
        continue;
      }
      if (held.has(filePath)) {
        this._removedHeldPaths.add(filePath);
      } else if (!existsSync(filePath)) {
        this._forgetDocumentId(filePath);
      }
    }
  };

  /** The paths of the loaded documents and of the tabs of each pane. */
  private _heldPaths(): Set<string> {
    return new Set([...this.documents.map((doc) => doc.filePath), ...this._pathsShownInPanes()]);
  }

  /**
   * Names a restored tab by the real path of its file, as `openFile` names a
   * new one; an earlier version stored the name it was opened under. A tab
   * whose file the pane shows under its real path already is closed. A path
   * that cannot be resolved keeps its tab, and the document reports the
   * error of the file when it loads.
   */
  private async _restoreUnderRealPath(leaf: DTLeaf, file: string): Promise<void> {
    const realPath = await canonicalPath(file).then(
      (resolved) => resolved,
      (err: Error) => {
        this._app.log.error(
          `[Document Provider] Could not resolve the real path of ${file}: ${err.message}`,
          err,
        );
        return file;
      },
    );
    if (realPath === file) {
      return;
    }
    if (leaf.tabMan.openFiles.some((tab) => tab.path === realPath)) {
      leaf.tabMan.closeFile(file);
    } else {
      leaf.tabMan.replaceFilePath(file, realPath);
    }
  }

  private broadcastEvent(event: DP_EVENTS, context: DocumentsUpdateContext): void {
    // Here we blast an event notification across every line of code of the app
    broadcastIpcMessage("documents-update", { event, context });
    this._emitter.emit(event, context);
  }

  /** Tells the windows about a change of the tabs of a leaf, with its tabs. */
  private _broadcastTabs(event: DP_EVENTS, context: LeafContext): void {
    const leaf = this._windows[context.windowId].findLeaf(context.leafId);
    if (leaf === undefined) {
      throw new Error(`Window ${context.windowId} has no leaf ${context.leafId}`);
    }
    this.broadcastEvent(event, { ...context, tabs: leaf.tabMan.toJSON() });
  }

  /** Tells the windows about a new or a closed leaf, with the panes of its window. */
  private _broadcastPanes(
    event: DP_EVENTS.NEW_LEAF | DP_EVENTS.LEAF_CLOSED,
    context: DocumentsUpdateContext & { windowId: string },
  ): void {
    this.broadcastEvent(event, { ...context, panes: this._windows[context.windowId].toJSON() });
  }

  /** The document at the path has a new version of its text. */
  private _broadcastTextChange(filePath: string): void {
    this.broadcastEvent(DP_EVENTS.TEXT_CHANGED, { filePath });
    this._broadcastModifiedStates();
  }

  /**
   * Tells the windows of each document that got its first unsaved change or
   * has none any more. A change of a document that was modified before sends
   * nothing.
   */
  private _broadcastModifiedStates(): void {
    const modified = new Set(this.modifiedPaths());
    const announced = this._announcedModified;
    this._announcedModified = modified;
    for (const filePath of announced) {
      if (!modified.has(filePath)) {
        this.broadcastEvent(DP_EVENTS.MODIFIED_CHANGED, { filePath, modified: false });
      }
    }
    for (const filePath of modified) {
      if (!announced.has(filePath)) {
        this.broadcastEvent(DP_EVENTS.MODIFIED_CHANGED, { filePath, modified: true });
      }
    }
  }

  /** Records what another program did to a file and tells the windows. */
  private _setDiskState(filePath: string, diskState: DiskState | undefined): void {
    if (this._diskStates.get(filePath) === diskState) {
      return;
    }
    if (diskState === undefined) {
      this._diskStates.delete(filePath);
    } else {
      this._diskStates.set(filePath, diskState);
    }
    this.broadcastEvent(DP_EVENTS.DISK_STATE_CHANGED, { filePath, diskState });
  }

  /** The file of a document has this format now, or its next save gives it. */
  private _setFormat(doc: Document, format: FileFormat): void {
    const { encoding } = doc.format;
    doc.format = format;
    if (format.encoding !== encoding) {
      this._broadcastEncoding(doc);
    }
  }

  private _broadcastEncoding({ filePath, format: { encoding } }: Document): void {
    this.broadcastEvent(DP_EVENTS.ENCODING_CHANGED, { filePath, encoding });
  }

  // DOCUMENT AUTHORITY FUNCTIONS

  public async getDocument(
    filePath: string,
  ): Promise<{ content: string; type: DocumentType; startVersion: number }> {
    // A load adds the document before it reattaches the sidecar, so a
    // request during a load waits for that load instead of reading the
    // document half-loaded or loading it a second time.
    const pendingLoad = this._pendingLoads.get(filePath);
    if (pendingLoad !== undefined) {
      await pendingLoad;
    }
    const existingDocument = this.documents.find((doc) => doc.filePath === filePath);
    if (existingDocument !== undefined) {
      return {
        content: existingDocument.document.toString(),
        type: existingDocument.type,
        startVersion: existingDocument.currentVersion,
      };
    }

    const load = this._loadDocument(filePath);
    this._pendingLoads.set(filePath, load);
    try {
      return await load;
    } finally {
      this._pendingLoads.delete(filePath);
    }
  }

  private async _loadDocument(
    filePath: string,
  ): Promise<{ content: string; type: DocumentType; startVersion: number }> {
    // TODO: We also need to be able to load files not present in the file tree!
    // The unsaved text of a document outlives its file (§14).
    const removed =
      !existsSync(filePath) && (await this._documentsWithUnsavedText()).includes(filePath);
    const file = removed
      ? { text: "", format: NEW_FILE_FORMAT, modtime: 0 }
      : await this._app.fsal.readDocument(filePath);
    const content = file.text;
    const type = hasMarkdownExt(filePath)
      ? DocumentType.Markdown
      : (getDocumentTypeForExtension(filePath) ?? DocumentType.Markdown);

    const text = Text.of(content.split("\n"));
    const doc: Document = {
      documentId: this._assignDocumentId(filePath),
      filePath,
      type,
      format: file.format,
      modtime: file.modtime,
      currentVersion: 0,
      minimumVersion: 0,
      lastSavedContent: content,
      updates: [],
      document: text,
      savedText: text,
      savedCounts: this._countsOf(filePath),
      saveTimeout: undefined,
      fileSteps: new Map(),
    };

    this.documents.push(doc);
    this._broadcastEncoding(doc);
    this._setDiskState(filePath, undefined);
    this.syncWatchedFilePaths();

    // Reattachment: a sidecar for this path means a review detached here.
    // On a verified fence this restores the buffer to the review's working
    // text, so the content and version returned must be read AFTER it.
    await this._reattachCollaborationSidecar(doc);

    return {
      content: doc.document.toString(),
      type,
      startVersion: doc.currentVersion,
    };
  }

  /**
   * Load the authority buffer a proposal needs, without opening a pane.
   *
   * A proposal is defined against a live buffer, so submitting one against a
   * closed workspace file has to load it. `getDocument` is the primitive that
   * does exactly that and no more: it populates the authority, reattaches any
   * sidecar the path carries, and creates no renderer view — so the load
   * changes nothing the user can see until the review it carries commits.
   *
   * `wasAlreadyLoaded` is what a refused submission needs: only a buffer this
   * acquisition brought in may be released again. `undefined` means the id
   * names no path at all, which the submission below refuses on its own.
   */
  public async acquireDocument(documentId: string): Promise<{
    documentId: string;
    documentPath: string;
    wasAlreadyLoaded: boolean;
  }> {
    const documentPath = this.getDocumentPath(documentId);
    if (documentPath === undefined) {
      throw new Error(`Cannot acquire document ${documentId}: no path is registered for it`);
    }
    const wasAlreadyLoaded = this.documents.some((doc) => doc.filePath === documentPath);
    if (!wasAlreadyLoaded) {
      await this.getDocument(documentPath);
    }
    return { documentId, documentPath, wasAlreadyLoaded };
  }

  /**
   * Undo an acquisition that a refused proposal no longer justifies.
   *
   * A submission that commits nothing must not leave the editor holding a
   * document nobody opened, so the buffer it acquired goes back out. The
   * unload is non-destructive by construction: a document that gained an
   * editor view, unsaved changes, or a review has an owner beyond this
   * acquisition, and it is left exactly as it is.
   */
  public async releaseTemporaryDocument(documentId: string): Promise<boolean> {
    const filePath = this.getDocumentPath(documentId);
    if (filePath === undefined) {
      return false;
    }
    const doc = this.documents.find((candidate) => candidate.filePath === filePath);
    if (doc === undefined || hasUnsavedText(doc)) {
      return false;
    }
    if (this._reviewApplication.getReview(documentId) !== undefined) {
      return false;
    }

    let hasEditorView = false;
    await this.forEachLeaf(async (tabMan) => {
      if (tabMan.openFiles.some((openFile) => openFile.path === filePath)) {
        hasEditorView = true;
      }
      return false;
    });
    if (hasEditorView) {
      return false;
    }

    this._unload(doc);
    return true;
  }

  private async pullUpdates(
    filePath: string,
    clientVersion: number,
  ): Promise<SerializedUpdate[] | false> {
    const doc = this.documents.find((doc) => doc.filePath === filePath);
    if (doc === undefined) {
      // The editor of a pane gets the document again: the document was
      // unloaded while the pane shows it. An editor whose pane is gone (its
      // window closes) has nothing to get. A load for it would leave a
      // document that no window shows, with the review of its sidecar.
      return this._pathsShownInPanes().has(filePath) ? false : [];
    }

    if (clientVersion < doc.minimumVersion || clientVersion > doc.currentVersion) {
      // The client is completely out of sync and has to reload the document.
      // If this happens because clientVersion < doc.minimumVersion, this means
      // that the lost connection somehow. If it happens because clientVersion
      // > doc.currentVersion, it means that we had to roll over the version in
      // pushUpdates below.
      return false;
    } else if (clientVersion < doc.currentVersion) {
      return doc.updates.slice(clientVersion - doc.minimumVersion);
    } else {
      return []; // No updates available
    }
  }

  /**
   * Accept an editor's collab updates into the authority buffer. Answers
   * whether the document holds them now; false means that the session of the
   * editor is lost (`pushUpdatesLocked`).
   *
   * While a review is open this is a STAGED commit: the incoming changes are
   * applied to a local candidate, suggestion anchors are mapped through the
   * transaction, and the resulting sidecar is written BEFORE the document
   * takes any of it. Persistence failure leaves `doc.document`, the versions,
   * the update history and the review exactly as they were, and rejects the
   * call — the renderer's update stays unsent and is retried.
   *
   * That is what makes an acknowledgment mean something: a `true` answer here
   * says the reviewed buffer is already on disk, not that it will be.
   */
  private async pushUpdates(edits: EditorEdits): Promise<boolean> {
    return this._reviewApplication.withDocumentLock(
      this.ensureDocumentId(edits.filePath),
      async () => await this.pushUpdatesLocked(edits),
    );
  }

  /**
   * Takes the edits that a window sent with a command that acts on the text
   * the author sees. The command runs after this resolves.
   *
   * @throws {Error} If the document cannot take the edits. The command would
   *                 act on other text than the author sees, so it must not run.
   */
  public async takeEditorEdits(edits: EditorEdits): Promise<void> {
    if (!(await this.pushUpdates(edits))) {
      throw new Error(this._sessionLostMessage(edits.filePath));
    }
  }

  /** Takes the edits of the editors of a window (`takeEditorEdits`). */
  public async takeWindowEdits(edits: EditorEdits[]): Promise<void> {
    for (const edit of edits) {
      await this.takeEditorEdits(edit);
    }
  }

  /**
   * Takes the edits of the editors of a window before a save of its
   * documents. The window shows why a document could not take them, and no
   * document is saved.
   */
  private async _takeEditsForSave(window: RefusalTarget, edits: EditorEdits[]): Promise<void> {
    await this.takeWindowEdits(edits).catch((error: unknown) => {
      showRefusalInWindow(window, "save-all", error);
      throw error;
    });
  }

  /**
   * Takes the edits of the editors of a window before a close. A document
   * whose review file cannot be written does not take an edit, and its close
   * writes the same file: the close shows that refusal, with the actions that
   * end it, so it goes on.
   */
  private async _takeEditsForClose(window: RefusalTarget, edits: EditorEdits[]): Promise<void> {
    for (const edit of edits) {
      let taken: boolean;
      try {
        taken = await this.pushUpdates(edit);
      } catch (error: unknown) {
        this._app.log.error(
          `[Document Manager] ${edit.filePath} did not take the last edits before its close.`,
          error,
        );
        continue;
      }
      if (!taken) {
        const lost = new Error(this._sessionLostMessage(edit.filePath));
        showRefusalInWindow(window, "close-file", lost);
        throw lost;
      }
    }
  }

  private _sessionLostMessage(filePath: string): string {
    return trans(
      "The editor lost its connection to the document %s, so the document could not take the last changes of the editor. The editor loads the document again.",
      path.basename(filePath),
    );
  }

  /**
   * The authority of the CodeMirror collaboration protocol
   * (https://codemirror.net/examples/collab/). An editor sends its confirmed
   * version and each update that it has not seen confirmed. When the document
   * has later updates, `rebaseUpdates` moves the updates of the editor over
   * them and drops those that the document took before. The same updates can
   * therefore arrive two times, in a push and in a save, in either order.
   *
   * The caller holds the lock of the document.
   *
   * @return {Promise<boolean>} False when the document has no history from the
   *                            version of the editor on. The editor must load
   *                            the document again.
   */
  private async pushUpdatesLocked({
    filePath,
    version: clientVersion,
    updates: clientUpdates,
  }: EditorEdits): Promise<boolean> {
    const doc = this.documents.find((doc) => doc.filePath === filePath);
    if (doc === undefined) {
      if (!this._pathsShownInPanes().has(filePath)) {
        // The last pane of the document closed, and the author answered for
        // its unsaved text. The editor of that pane sends its updates as it
        // goes, and no document is there to take them.
        return false;
      }
      throw new Error(`Could not receive updates for file ${filePath}: Not found.`);
    }

    if (clientVersion < doc.minimumVersion || clientVersion > doc.currentVersion) {
      return false;
    }

    // The candidate document: everything the updates produce, computed
    // without touching the authority's own state.
    let candidateText = doc.document;
    const candidateChanges: ChangeSet[] = [];
    const updates: readonly Update[] = rebaseUpdates(
      clientUpdates.map(deserializeUpdate),
      doc.updates.slice(clientVersion - doc.minimumVersion).map(deserializeUpdate),
    );
    for (const { changes } of updates) {
      candidateText = changes.apply(candidateText);
      candidateChanges.push(changes);
    }
    if (updates.length === 0) {
      return true; // The document took each of them before
    }

    // Before applying any updates, we have to clear any potential timeout so
    // that it does not interfere with us updating the document. Otherwise, this
    // can lead to a faulty state where the provider cannot save the file
    // anymore.
    clearTimeout(doc.saveTimeout);

    const candidateUpdates = [...doc.updates, ...updates.map(serializeUpdate)];
    let candidateMinimumVersion = doc.minimumVersion;
    let candidateVersion = candidateMinimumVersion + candidateUpdates.length;
    // People are lazy, and hence there is a non-zero chance that in a few
    // instances the currentVersion will get dangerously close to
    // Number.MAX_SAFE_INTEGER. In that case, we need to perform a rollback to
    // version 0 and notify all editors that have the document in question
    // open to simply re-load it. That will cause a screen-flicker, but
    // honestly better like this than otherwise.
    if (candidateVersion >= Number.MAX_SAFE_INTEGER - 1) {
      console.warn(`Document ${filePath} has reached MAX_SAFE_INTEGER. Performing rollback ...`);
      candidateMinimumVersion = 0;
      candidateVersion = candidateUpdates.length;
      // TODO: Broadcast a message so that all editor instances can reload the
      // document.
    }
    // Drop the updates that exceed the amount of updates we allow, but none
    // that this editor has not received: it confirms its own updates by
    // getting them back. Without them it had to load the document again and
    // lost the text that the author typed meanwhile.
    while (
      candidateUpdates.length > MAX_VERSION_HISTORY &&
      candidateMinimumVersion < clientVersion
    ) {
      candidateUpdates.shift();
      candidateMinimumVersion += 1;
    }

    const documentId = this.ensureDocumentId(filePath);
    const steps = updates.map(sharedStepOf);
    const commitDocument = (): void => {
      doc.document = candidateText;
      doc.updates = candidateUpdates;
      doc.minimumVersion = candidateMinimumVersion;
      doc.currentVersion = candidateVersion;
      for (const step of steps) {
        if (step !== undefined) {
          this._stepFileState(doc, step);
        }
      }
      this._broadcastTextChange(filePath);
    };

    // The collaboration service commits the document. For a document with a
    // review or with annotations it stores the changes first, and maps the
    // suggestions and the annotation anchors through them. A document with
    // neither is committed at once.
    this._reviewApplication.applyWorkingTextEditLocked(
      documentId,
      candidateChanges,
      commitDocument,
      steps,
    );
    if (this._reviewApplication.getReview(documentId) !== undefined) {
      // A reviewed document does not autosave: the save gate owns when its
      // bytes reach disk.
      return true;
    }

    const autoSave = this._app.config.get().editor.autoSave;

    // No autosave. A file that another program changed is the author's to
    // decide on, so its document does not autosave until then, as in VS Code.
    if (autoSave === "off" || this._diskStates.get(doc.filePath) === "changed") {
      return true;
    }

    doc.saveTimeout = setTimeout(() => {
      this.saveFile(doc.filePath)
        .then((result) => {
          if (result.ok) {
            return;
          }
          // A refusal resolves; only disk errors reject. Without this branch
          // the autosave timer swallowed refusals entirely. The buffer is
          // preserved either way — this makes the reason findable instead of
          // inventing a silent success. The pane of a document shows that its
          // file changed on disk (`_diskStates`), so that needs no message.
          // A failed disk write leaves the text only in memory, so the user
          // learns of it now, through the same toast as a refused close.
          if (
            result.refusal.reason === "write-failed" ||
            result.refusal.reason === "not-encodable"
          ) {
            const payload: SaveRefusedBroadcast = {
              filePath: doc.filePath,
              refusal: result.refusal,
            };
            this._tellAbout(doc.filePath, undefined, SAVE_REFUSED_CHANNEL, payload);
          }
          const reason = `${result.refusal.reason}: ${result.refusal.message}`;
          this._app.log.warning(
            `[Document Provider] Autosave refused for ${doc.filePath} (${reason}). ` +
              "The buffer is unchanged and still unsaved; the next explicit save will " +
              "surface this to the user.",
          );
        })
        .catch((err: unknown) => {
          const message = err instanceof Error ? err.message : String(err);
          this._app.log.error(
            `[Document Provider] Could not save file ${doc.filePath}: ${message}`,
            err,
          );
        });
    }, autoSaveDelayMs[autoSave]);

    return true;
  }

  // END DOCUMENT AUTHORITY FUNCTIONS

  /**
   * Names the loaded documents to the workspace service, which has the
   * citation engine keep their bibliographies and those of the Quarto books
   * of the loaded roots. Ends when the engine read each of them; a file that
   * does not load is a problem of the engine and rejects nothing here. The
   * last call decides what the engine keeps.
   *
   * A root-management command waits for this after it changed the roots: the
   * bibliographies of a new root are then available to the editors that are
   * open.
   */
  public async synchronizeDatabases(): Promise<void> {
    await this._app.workspaceService.invoke("document-bibliographies", {
      command: "synchronize-databases",
      payload: this.documents.map(({ filePath }) => ({
        documentPath: filePath,
        text: this.unsavedText(filePath),
      })),
    });
  }

  /**
   * Names the bibliographies again and does not wait for the reads. The
   * start, and an open, a close and a save of a document do not wait for a
   * library: the read of a large one takes seconds.
   */
  private startDatabaseSynchronization(): void {
    this.synchronizeDatabases().catch((err: unknown) => {
      this._app.log.error(
        `[Document Manager] Could not name the loaded documents to the citation engine: ${err instanceof Error ? err.message : String(err)}`,
        err,
      );
    });
  }

  /**
   * Opens a file in a specific leaf in a given window. If windowId or leafId is not specified
   * it will open the file in the last focused leaf, in the last focused window.
   *
   * @param  {string|undefined} windowId  The windowId to open the document in
   * @param  {string|undefined} leafId    The leafId of the window to open the document in
   * @param  {string}  filePath   The absolute file path
   * @param  {boolean} newTab Optional. If true, will always prevent exchanging the currently active file.
   *
   * @return {Promise<boolean>} True if it successfully opens the file
   */
  /**
   * Opens a path with the application of the desktop. The open of a
   * document does not wait for that application; a refusal is a message
   * of its own.
   */
  private _openExternally(filePath: string): void {
    openPath(filePath).catch((refusal: Error) => {
      this._app.log.error(refusal.message, refusal);
      this._app.windows.showErrorMessage(trans("Could not open the file"), refusal.message);
    });
  }

  public async openFile(
    windowId: string | undefined,
    leafId: string | undefined,
    requestedPath: string,
    newTab?: boolean,
    navigation?: {
      targetRange?: SourceRange;
      targetLine?: number;
      sourceLocation?: DocumentLocation;
    },
  ): Promise<boolean> {
    // A document is named by the real path of its file: a file that a
    // symbolic link names opens the one document of that file (#57).
    const filePath = await canonicalPath(requestedPath);
    if (!isFile(filePath)) {
      // The renderer process essentially just throws paths at the documents
      // provider when the user intents to open them. Users can also link
      // folders, so we just quickly check for that, and open them (similar to
      // non-Markdown files a few lines below).
      if (isDir(filePath)) {
        this._openExternally(filePath);
        return false;
      }

      // Else: Whatever this is, it was not a proper path.
      throw new Error(`Could not open file ${filePath}: Not an existing file.`);
    }

    // A file that Zettlr cannot or must not open goes to the shell, which
    // opens it externally. NOTE: This check is, to varying
    // degrees, implemented at the sources of opening-requests (read: mostly in
    // the renderers). If you see this comment, and spot a place where we
    // implemented this guard somewhere else, please refactor to simply attempt
    // to open a file path with the documents provider and defer to this check
    // here. Amend with any additional necessary checks from the other guards.
    if (!hasMdOrCodeExt(filePath)) {
      const { files } = this._app.config.get();
      let shouldOpenExternally = true;
      if (hasImageExt(filePath) && files.images.openWith === "zettlr") {
        shouldOpenExternally = false;
      } else if (hasPDFExt(filePath) && files.pdf.openWith === "zettlr") {
        shouldOpenExternally = false;
      }

      if (shouldOpenExternally) {
        this._openExternally(filePath);
        return false;
      }
    }

    // If windowId is not provided, then use the last focused window
    windowId ??= this._firstMainWindowId();

    if (windowId === undefined) {
      this._app.log.warning(`Could not open file ${filePath}: windowId was undefined.`);
      return false;
    }

    let leaf: DTLeaf | undefined;
    if (leafId === undefined) {
      if (this._lastEditor.leafId !== undefined) {
        leaf = this._windows[windowId].findLeaf(this._lastEditor.leafId);
      }
      if (leaf === undefined) {
        leaf = this._windows[windowId].getAllLeafs()[0];
      }
    } else {
      leaf = this._windows[windowId].findLeaf(leafId);
    }

    if (leaf === undefined) {
      this._app.log.warning(`Could not open file ${filePath}: leaf was undefined.`);
      return false;
    }

    // Now we definitely know the leaf ID if it was undefined
    if (leafId === undefined) {
      leafId = leaf.id;
    }

    this._updateFocusLeaf(windowId, leafId);

    // Issue #1 Phase 5: a reference jump carries the origin location captured
    // at jump time. Stamp it onto the pane's current history entry (which
    // corresponds to the currently active file) so Back can restore it.
    if (navigation?.sourceLocation !== undefined) {
      leaf.tabMan.updateCurrentHistoryLocation(navigation.sourceLocation);
    }
    const target = { targetRange: navigation?.targetRange, targetLine: navigation?.targetLine };
    const atTarget = target.targetRange !== undefined || target.targetLine !== undefined;

    // After here, the document will in some way be opened.
    this._app.recentDocs.add(filePath);

    if (!isInWorkspaces(filePath, this._app.config.get().app)) {
      // The file just opened is outside the current opened roots -> add as a
      // standalone root file.
      this._app.config.addPath(filePath);
    }

    if (leaf.tabMan.openFiles.map((x) => x.path).includes(filePath)) {
      // File is already open -> simply set it as active
      // leaf.tabMan.activeFile = filePath
      leaf.tabMan.openFile(filePath, true, atTarget);
      this._broadcastTabs(DP_EVENTS.ACTIVE_FILE, {
        windowId,
        leafId,
        filePath,
        ...target,
        takesKeyboard: true,
      });
      this.syncToConfig();
      return true;
    }

    // NOTE: Since openFile will set filePath as active, we have to retrieve the
    // (previously) active file *before* opening the new one. See bug #5065 for
    // context.
    const activeFile = leaf.tabMan.activeFile;
    const ret = leaf.tabMan.openFile(filePath, true, atTarget);
    if (ret) {
      this._broadcastTabs(DP_EVENTS.OPEN_FILE, { windowId, leafId, filePath });
    }

    // Close the (formerly active) file if we should avoid new tabs and have not
    // gotten a specific request to open it in a *new* tab
    const { avoidNewTabs } = this._app.config.get().system;
    if (
      activeFile !== null &&
      avoidNewTabs &&
      newTab !== true &&
      !this.isModified(activeFile.path)
    ) {
      leaf.tabMan.closeFile(activeFile);
      this.syncWatchedFilePaths();
      this._broadcastTabs(DP_EVENTS.CLOSE_FILE, {
        windowId,
        leafId,
        filePath: activeFile.path,
      });
    }

    this._broadcastTabs(DP_EVENTS.ACTIVE_FILE, {
      windowId,
      leafId,
      filePath: leaf.tabMan.activeFile?.path,
      ...target,
      takesKeyboard: true,
    });
    this.startDatabaseSynchronization();
    this.syncToConfig();
    return ret;
  }

  /**
   * Closes the given file if it's in fact open. This function deals with every
   * potential problem such as retrieving user consent to closing the file if it
   * is modified.
   *
   * @param   {MDFileDescriptor|CodeFileDescriptor}  file  The file to be closed
   *
   * @return  {boolean}                                    Whether or not the file was closed
   */
  public async closeFile(windowId: string, leafId: string, filePath: string): Promise<boolean> {
    const leaf = this._windows[windowId].findLeaf(leafId);
    if (leaf === undefined) {
      this._app.log.error(
        `[Document Manager] Could not close file ${filePath}: Editor pane not found.`,
      );
      return false;
    }
    // The tab manager keeps a pinned tab open. Refuse before the question
    // about unsaved text and before the document unloads, or the tab stays
    // without its document.
    if (leaf.tabMan.openFiles.some((file) => file.path === filePath && file.pinned)) {
      this._app.log.info(`[Document Manager] Not closing ${filePath}: its tab is pinned.`);
      return false;
    }

    let numOpenInstances = 0;
    await this.forEachLeaf(async (tabMan) => {
      const file = tabMan.openFiles.find((f) => f.path === filePath);
      if (file !== undefined) {
        numOpenInstances++;
      }
      return false;
    });

    // If we were to completely remove the file from our buffer, we have to ask
    // first. If there's at least another instance open that means that we won't
    // lose the file. NOTE: openFile will be undefined if the file has not been
    // opened in this session of Zettlr, hence it will not be modified, hence we
    // don't have to do anything.
    const openFile = this.documents.find((doc) => doc.filePath === filePath);
    const repeatClose = async (): Promise<void> => {
      await this.closeFile(windowId, leafId, filePath);
    };
    // The window of the tab shows a refusal of this close.
    const detachForThisClose = async (): Promise<boolean> =>
      openFile !== undefined &&
      (await this._detachForClose(openFile.documentId, filePath, repeatClose, "close", windowId));
    if (openFile !== undefined && this.isModified(filePath) && numOpenInstances === 1) {
      await this._savesEnded([openFile]);
    }
    if (openFile !== undefined && this.isModified(filePath) && numOpenInstances === 1) {
      const detail = trans("File: %s", path.basename(openFile.filePath));
      const result = await this._app.windows.askSaveChanges(detail);
      // 0 = Save, 1 = Don't save, 2 = Cancel
      if (result.response === 1) {
        if (!(await this._discardForClose(openFile, repeatClose, "close", windowId))) {
          return false;
        }
        // A saved review may survive the discard of a later edit. The
        // document is about to leave the live registry, so detach that
        // preserved review before removing its working-text resolver.
        if (!(await detachForThisClose())) {
          return false;
        }
      } else if (result.response === 0) {
        const saved = await this.saveFile(filePath);
        if (!saved.ok) {
          this._announceSaveRefusal(filePath, saved, windowId);
          return false;
        }
        // The save persists the review, but the final pane is leaving the
        // live registry. Detach before the splice so closed-file API reads do
        // not observe a review whose working-text authority is gone.
        if (!(await detachForThisClose())) {
          return false;
        }
      } else {
        // Don't close the file
        this._app.log.info("[Document Manager] Not closing file, as the user did not want that.");
        return false;
      }

      // Remove the file
      this._unload(openFile);
    } else if (openFile !== undefined && numOpenInstances === 1) {
      // The file is not modified, but this is still the last instance, so we
      // can close it without having to ask. Detach before the splice: the
      // sidecar export reads the working text through the live document.
      if (!(await detachForThisClose())) {
        return false;
      }
      this._unload(openFile);
    }

    const ret = leaf.tabMan.closeFile(filePath);
    if (ret) {
      let history = this._closedTabs.get(windowId);
      if (history === undefined) {
        history = [];
        this._closedTabs.set(windowId, history);
      }
      history.push(filePath);
      this.syncToConfig();
      this.syncWatchedFilePaths();
      this._broadcastTabs(DP_EVENTS.CLOSE_FILE, { windowId, leafId, filePath });
      this._broadcastTabs(DP_EVENTS.ACTIVE_FILE, {
        windowId,
        leafId,
        filePath: leaf.tabMan.activeFile?.path,
      });
      if (leaf.tabMan.openFiles.length === 0) {
        // Remove this leaf
        leaf.parent.removeNode(leaf);
        this._broadcastPanes(DP_EVENTS.LEAF_CLOSED, { windowId, leafId });
        this.syncToConfig();
      }

      this.startDatabaseSynchronization();
    }
    return ret;
  }

  public async reopenClosedTab(windowId: string): Promise<boolean> {
    const history = this._closedTabs.get(windowId);
    if (history === undefined || history.length === 0) {
      return false;
    }
    const filePath = history[history.length - 1];
    const reopened = await this.openFile(windowId, undefined, filePath, true);
    if (reopened) {
      history.pop();
    }
    return reopened;
  }

  /**
   * Close each tab of one pane but the tab of `keptPath` and the pinned tabs,
   * one after the other through `closeFile`: one question about unsaved text
   * at a time, and a cancelled or refused close stops the rest (#202).
   */
  public async closeOtherTabs(
    windowId: string,
    leafId: string,
    keptPath: string,
  ): Promise<boolean> {
    const leaf = this._windows[windowId]?.findLeaf(leafId);
    if (leaf === undefined) {
      return false;
    }
    const paths = leaf.tabMan.openFiles
      .filter((file) => file.path !== keptPath && !file.pinned)
      .map((file) => file.path);
    for (const filePath of paths) {
      if (!(await this.closeFile(windowId, leafId, filePath))) {
        return false;
      }
    }
    return true;
  }

  /**
   * Close every tab in one window, or in one pane of it when `leafId` is
   * given, using the ordinary per-document close path. The Window menu and
   * the context menu of a tab are this one action (#202).
   *
   * Modified documents therefore keep the existing Save / Don't save / Cancel
   * semantics. Pinned tabs are included because "all tabs" is explicit, but a
   * refused/cancelled close restores the pin before aborting the bulk action.
   */
  public async closeAllTabs(windowId: string, leafId?: string): Promise<boolean> {
    const tree = this._windows[windowId];
    if (tree === undefined) {
      return false;
    }
    const leafs = tree.getAllLeafs().filter((leaf) => leafId === undefined || leaf.id === leafId);
    const tabs = leafs.flatMap((leaf) =>
      leaf.tabMan.openFiles.map((file) => ({
        leafId: leaf.id,
        path: file.path,
        pinned: file.pinned,
      })),
    );

    for (const tab of tabs) {
      const leaf = this._windows[windowId]?.findLeaf(tab.leafId);
      if (leaf === undefined) {
        continue;
      }
      if (tab.pinned) {
        leaf.tabMan.setPinnedStatus(tab.path, false);
      }
      const closed = await this.closeFile(windowId, tab.leafId, tab.path);
      if (!closed) {
        const currentLeaf = this._windows[windowId]?.findLeaf(tab.leafId);
        if (tab.pinned && currentLeaf !== undefined) {
          currentLeaf.tabMan.setPinnedStatus(tab.path, true);
        }
        return false;
      }
    }
    return true;
  }

  /**
   * Save every modified document represented in a window. The first refused
   * save is announced and stops the run; it returns false.
   */
  public async saveAll(windowId: string): Promise<boolean> {
    if (!(windowId in this._windows)) {
      return false;
    }
    for (const document of this._windowDocuments(windowId)) {
      if (!this.isModified(document.filePath)) {
        continue;
      }
      const saved = await this.saveFile(document.filePath);
      if (!saved.ok) {
        this._announceSaveRefusal(document.filePath, saved, windowId);
        return false;
      }
    }
    return true;
  }

  /**
   * Save every modified document represented in a window, then close all of
   * its tabs. Since the buffers are clean before closing, ordinary unsaved-file
   * prompts are bypassed. A refused save aborts before any tab is closed.
   */
  public async saveAllAndClose(windowId: string): Promise<boolean> {
    if (!(await this.saveAll(windowId))) {
      return false;
    }
    return await this.closeAllTabs(windowId);
  }

  /**
   * Directs every open leaf to close a given file. This function even
   * overwrites potential stati such as modification or pinned to ensure files
   * are definitely closed. This will be called from within the watcher callback
   * on an `unlink` event.
   *
   * Resolves false when the collaboration state could not be written: the
   * document stays loaded and its tabs stay open, so the refusal that the
   * window shows is true and the author still has the buffer. A caller that
   * removes the file afterwards must stop on false.
   *
   * @param   {string}  filePath  The file path in question
   */
  public async closeFileEverywhere(filePath: string): Promise<boolean> {
    // Detach before the tabs close and before the splice: the sidecar export
    // reads the working text through the live document. After an `unlink`
    // the file is gone from disk, so the review in memory and the buffer are
    // the only copy of both.
    const documentId = this.getDocumentId(filePath);
    if (
      documentId !== undefined &&
      !(await this._detachForClose(documentId, filePath, async () => {
        await this.closeFileEverywhere(filePath);
      }))
    ) {
      return false;
    }
    if (documentId === undefined) {
      this._closeDocumentAt(filePath);
      return true;
    }
    // A rename can put another document at the path while the sidecar is
    // written (`hasMovedFile` after a late `unlink` of the file that the
    // rename replaced). The move waits for the lock of this document, so
    // under the lock the path names this document or the move is done; a
    // finished move closed this document already (#210).
    await this._reviewApplication.withDocumentLock(documentId, async () => {
      if (this.getDocumentId(filePath) === documentId) {
        this._closeDocumentAt(filePath);
      }
    });
    return true;
  }

  /**
   * Closes the tabs of a path and unloads its document, in one step: a move
   * can put another document at the path between two steps.
   */
  private _closeDocumentAt(filePath: string): void {
    this._closeTabsEverywhere(filePath);
    const document = this.documents.find((doc) => doc.filePath === filePath);
    if (document !== undefined) {
      this._unload(document);
    }
    this.syncWatchedFilePaths();
  }

  /**
   * Closes each document at or inside `targetPath` before a delete in the
   * application removes its file: each loaded document and each tab. Unsaved
   * text is asked about for each document. Resolves false at the first
   * document that stays open: the author cancelled, or its close was refused.
   */
  public async closeDocumentsForDelete(targetPath: string): Promise<boolean> {
    const paths = new Set([
      ...this.documents.map((document) => document.filePath),
      ...this._pathsShownInPanes(),
    ]);
    for (const filePath of paths) {
      if (isAtOrInsideRoot(filePath, targetPath) && !(await this.closeFileEverywhere(filePath))) {
        return false;
      }
    }
    return true;
  }

  /**
   * Moves aside the collaboration state of each document at or inside
   * `deletedPath`, after the author deleted that path in the application. A
   * new file at the path of a deleted document does not get its annotations
   * or its review; the state stays in the collaboration database. A document
   * that is loaded keeps its state. A file of state that cannot be read is
   * moved aside when it is the one of `deletedPath`; the name of the file of
   * another document is a hash that names no path.
   */
  public async setAsideStateOfDeleted(deletedPath: string): Promise<void> {
    const loaded = new Set(this.documents.map((document) => document.filePath));
    const { unreadable } = await this._reviewApplication.collaborationInventory();
    const ownFile = this._reviewApplication.legacySidecarFileOf(deletedPath);
    if (unreadable.some((entry) => entry.file === ownFile)) {
      await this._reviewApplication.setAsideUnreadableFile(ownFile);
    }
    const deleted = (await this._reviewApplication.documentsWithState()).filter(
      (documentPath) => isAtOrInsideRoot(documentPath, deletedPath) && !loaded.has(documentPath),
    );
    await this._reviewApplication.setAsideDocuments(deleted);
  }

  /**
   * Closes each document at or inside one of `rootPaths` that no other open
   * root holds: each loaded document and each tab, also of a path that the
   * file filters hide. A document of a workspace that stays open stays open
   * with its text. Unsaved text is
   * asked about one time, as at the close of a window; a document with an
   * undecided proposal is not asked about, its close puts the review in the
   * sidecar. Resolves false when a document stays open: the author
   * cancelled, a save was refused, or a close was refused with an action
   * that runs `closeAgain`.
   */
  public async closeDocumentsInside(
    rootPaths: readonly string[],
    closeAgain: () => Promise<void>,
  ): Promise<boolean> {
    const { openFiles, openWorkspaces } = this._app.config.get().app;
    const otherRoots = [...openFiles, ...openWorkspaces].filter(
      (root) => !rootPaths.includes(root),
    );
    const inside = (filePath: string): boolean =>
      rootPaths.some((root) => isAtOrInsideRoot(filePath, root)) &&
      !otherRoots.some((root) => isAtOrInsideRoot(filePath, root));
    const loaded = this.documents.filter((document) => inside(document.filePath));
    await this._savesEnded(this._documentsToAskAbout(loaded));
    const asked = this._documentsToAskAbout(loaded);
    if (asked.length > 0) {
      const detail = asked
        .map((document) => trans("File: %s", path.basename(document.filePath)))
        .join("\n");
      const result = await this._app.windows.askSaveChanges(detail);
      // 0 = Save, 1 = Don't save, 2 = Cancel
      if (result.response === 2) {
        return false;
      }
      for (const document of asked) {
        if (result.response === 1) {
          if (!(await this._discardForClose(document, closeAgain, "close"))) {
            return false;
          }
          continue;
        }
        const saved = await this.saveFile(document.filePath);
        if (!saved.ok) {
          this._announceSaveRefusal(document.filePath, saved);
          return false;
        }
      }
    }
    const paths = new Set([
      ...loaded.map((document) => document.filePath),
      ...[...this._pathsShownInPanes()].filter(inside),
    ]);
    for (const filePath of paths) {
      if (!(await this.closeFileEverywhere(filePath))) {
        return false;
      }
    }
    // The application names no path of a closed workspace.
    const held = this._heldPaths();
    for (const filePath of [...this._documentIdByPath.keys()]) {
      if (inside(filePath) && !held.has(filePath)) {
        this._forgetDocumentId(filePath);
      }
    }
    return true;
  }

  /** Closes the tab of a path in every pane, pinned or not. */
  private _closeTabsEverywhere(filePath: string): void {
    for (const windowId in this._windows) {
      for (const { id: leafId, tabMan } of this._windows[windowId].getAllLeafs()) {
        if (tabMan.openFiles.some((x) => x.path === filePath)) {
          tabMan.setPinnedStatus(filePath, false);
          if (!tabMan.closeFile(filePath)) {
            continue;
          }

          this._broadcastTabs(DP_EVENTS.CLOSE_FILE, { windowId, leafId, filePath });

          if (tabMan.openFiles.length === 0) {
            this.closeLeaf(windowId, leafId);
          }
          this.syncToConfig();
        }
      }
    }
  }

  /**
   * Every Markdown and code file of the workspace at `workspacePath`, by the
   * walk of the workspace index, and each folder whose content that walk does not hold.
   */
  public async getFilesForWorkspace(
    workspacePath: string,
  ): Promise<{ files: string[]; notListed: FolderNotListed[] }> {
    const listing = await this._app.workspaceService.invoke("workspace-index", {
      command: "list-directory",
      payload: workspacePath,
    });
    return {
      files: listing.paths.filter((p) => p !== workspacePath && hasMdOrCodeExt(p) && !isDir(p)),
      notListed: listing.notListed,
    };
  }

  /** Tells the author that the file of a loaded document is gone. */
  private _announceRemovedFileKept(filePath: string): void {
    const documentId = this.getDocumentId(filePath);
    const payload: FileRemovedKeptBroadcast = {
      filePath,
      saveWritesFile:
        documentId === undefined || this._reviewApplication.getReview(documentId) === undefined,
    };
    this._app.log.warning(
      `[DocumentManager] ${filePath} was removed from disk; its document stays open.`,
    );
    this._tellAbout(filePath, undefined, FILE_REMOVED_KEPT_CHANNEL, payload);
  }

  /**
   * This function handles a remote change, i.e. where the watcher has reported
   * that the file has been changed remotely.
   *
   * @param   {string}  filePath  The file in question
   */
  private async handleRemoteChange(filePath: string): Promise<void> {
    // Under the lock of the document, so a save that runs has recorded what
    // it wrote. The text of the file decides whether this is a change of
    // another program: the event of a save of the application finds the text
    // that the save recorded.
    const kept = await this._reviewApplication.withDocumentLock(
      this.ensureDocumentId(filePath),
      async (): Promise<RemoteChangeKeptBroadcast | "announced" | undefined> => {
        const doc = this.documents.find((doc) => doc.filePath === filePath);
        if (doc === undefined) {
          return undefined; // It closed while the event waited.
        }
        const file = await this._app.fsal.readDocument(filePath);
        const { modtime } = await this._app.fsal.getFilesystemMetadata(filePath);
        if (modtime !== file.modtime) {
          // Another program wrote the file during the read, so the text can be
          // a part of it. The watcher reports that write when the file has
          // settled. Visual Studio Code compares the two states of the file
          // too (`reconcileExternalChanges` in textFileEditorModel.ts).
          return undefined;
        }

        // The text decides, and not the time of the file: a program can give a
        // file an older time, and a cloud service can change only the time.
        if (file.text === doc.lastSavedContent) {
          doc.modtime = modtime;
          // The other program can have written the same text in another format.
          this._setFormat(doc, file.format);
          this._fileHasSavedText(doc);
          return undefined;
        }

        // A file that is empty now can be one that a slow program goes on to
        // write, or one that a failed command left. The editor then has the
        // only copy of the text, so the author decides, as Kate asks for each
        // change of a file. The text that the program writes next is taken.
        const isEmptied = file.text === "";
        const isModified = hasTextOfAuthor(doc);
        if (!isModified && !isEmptied && this._app.config.get().alwaysReloadFiles) {
          if (await this._takeFileText(doc, file)) {
            this.broadcastEvent(DP_EVENTS.FILE_REMOTELY_CHANGED, { filePath });
          }
          return undefined;
        }

        // The buffer has unsaved changes, the file has lost its text, or the
        // user does not reload changes automatically. The editor keeps its contents, which now differ from
        // the disk, and the author decides which of the two stays.
        doc.savedText = undefined;
        this._setDiskState(filePath, "changed");
        this._broadcastModifiedStates();
        if (this._announcedRemoteModtime.get(filePath) === modtime) {
          return "announced";
        }
        this._announcedRemoteModtime.set(filePath, modtime);
        return {
          filePath,
          unsavedChanges: isModified,
          frozenReview: this._reviewApplication.getReview(doc.documentId) !== undefined,
        };
      },
    );
    if (kept === undefined) {
      return;
    }

    // Spec section 10: a change on disk ends a review of the document. The
    // review rejects further proposals; both the live editor content and the
    // content on disk are preserved.
    const documentId = this.getDocumentId(filePath);
    if (documentId !== undefined) {
      await this._reviewApplication.invalidateOnDiskDrift(documentId);
    }
    if (kept !== "announced") {
      this._tellAbout(filePath, undefined, REMOTE_CHANGE_KEPT_CHANNEL, kept);
    }
  }

  /**
   * The file has the text that the application last read from it or wrote to
   * it. When another program had changed or removed it, that is over.
   */
  private _fileHasSavedText(doc: Document): void {
    if (!this._diskStates.has(doc.filePath)) {
      return;
    }
    this._setDiskState(doc.filePath, undefined);
    doc.savedText = Text.of(doc.lastSavedContent.split("\n"));
    this._broadcastModifiedStates();
  }

  /**
   * The file of a tab or of a document changed, or it is back at its path
   * after a removal.
   */
  private _handleFileOnDisk(filePath: string): void {
    if (!this.documents.some((doc) => doc.filePath === filePath)) {
      // Every open tab is watched so that its tab shows a removal, but only
      // a tab an editor has shown has a loaded document. An unloaded tab has
      // no buffer to reconcile: it reads the file from disk when shown.
      this._setDiskState(filePath, undefined);
      this._app.log.info(`[DocumentManager] ${filePath} is not loaded; nothing to reload`);
    } else {
      this.handleRemoteChange(filePath).catch((err: unknown) => {
        if (this._remoteChangeErrorShownFor.includes(filePath)) {
          return;
        }
        this._remoteChangeErrorShownFor.push(filePath);
        setTimeout(() => {
          const index = this._remoteChangeErrorShownFor.indexOf(filePath);
          if (index >= 0) {
            this._remoteChangeErrorShownFor.splice(index, 1);
          }
        }, 1000);

        const diagnostic = errorToString(err);
        this._app.log.error(`[DocumentManager] Could not reload changed file ${filePath}`, err);
        this.broadcastEvent(DP_EVENTS.FILE_REMOTE_CHANGE_ERROR, {
          filePath: filePath,
          documentLoadError: {
            message: err instanceof Error ? err.message : diagnostic,
            diagnostic,
          },
        });
      });
    }
  }

  /**
   * The watcher or the workspace index reports that a file is gone from its
   * path. The index sees the removal or the rename of a folder above it, of
   * which a watcher of the file hears nothing.
   */
  private _handleRemoval(filePath: string): void {
    const moves = [...this._runningMoves].filter((move) => isAtOrInsideRoot(filePath, move.from));
    if (moves.length > 0) {
      // The document follows the file to its new path (`duringMove`).
      for (const move of moves) {
        move.removed.add(filePath);
      }
    } else if (
      this._diskStates.get(filePath) !== "removed" &&
      this._heldPaths().has(filePath) &&
      !existsSync(filePath)
    ) {
      // Another program removed or renamed the file. Its tabs and its text
      // stay, as in VS Code: the tab and the pane show that the file is gone,
      // a save writes it again, and a close is the author's. A program that
      // replaces a file has the new one at the path here, and the watcher
      // reports that file next.
      this._setDiskState(filePath, "removed");
      if (this.documents.some((doc) => doc.filePath === filePath)) {
        this._announceRemovedFileKept(filePath);
      }
    }
  }

  /**
   * Runs a move or a rename of the application, from the step on disk to
   * `hasMovedFile` or `hasMovedDir`. Between the two the file is gone from its
   * old path and the document is still there, so a removal that the watcher
   * reports in that time is this move and closes nothing. When the move ends,
   * a reported path that still has no file is a removed file.
   *
   * @param  {string}   oldPath  The path that moves
   * @param  {Function} move     The move
   */
  public async duringMove(oldPath: string, move: () => Promise<void>): Promise<void> {
    const running = { from: oldPath, removed: new Set<string>() };
    this._runningMoves.add(running);
    try {
      await move();
    } finally {
      this._runningMoves.delete(running);
      for (const filePath of running.removed) {
        if (!existsSync(filePath)) {
          this._handleRemoval(filePath);
        }
      }
    }
  }

  /**
   * This function can be called from within the FSAL or programmatically, if a
   * file has been programmatically been moved (either by renaming or moving).
   * This makes it easier for the user to not even notice this inside the open
   * documents.
   *
   * @param  {string}  oldPath  The old path
   * @param  {string}  newPath  The path it'll be afterwards
   */
  public async hasMovedFile(oldPath: string, newPath: string): Promise<void> {
    if (oldPath === newPath) {
      return;
    }
    await this._dropReplacedDocument(newPath);

    // The document keeps its id, loaded or not: its annotations, its review
    // and the agents that hold the id follow it to the new path (#178).
    const documentId = this._assignDocumentId(oldPath);
    await this._reviewApplication.withDocumentLock(documentId, async () => {
      this._movePathOfDocument(documentId, oldPath, newPath);
      // The sidecar goes last. When it cannot be written, the error goes to
      // the caller with the id, the tabs and the state in memory at the new
      // path: the next write of the state lands there.
      await this._reviewApplication
        .renameCollaboration(documentId, oldPath, newPath)
        .catch((failure: Error) => {
          throw ReviewStateNotMovedError.of(newPath, failure);
        });
    });
  }

  /**
   * A move put another file at this path. The document that was there lost
   * its file: its tabs close, and its buffer and its collaboration state in
   * memory go with no write. The move of the sidecar replaces its sidecar.
   */
  private async _dropReplacedDocument(filePath: string): Promise<void> {
    this._closeTabsEverywhere(filePath);
    const replacedId = this.getDocumentId(filePath);
    if (replacedId !== undefined) {
      await this._reviewApplication.withDocumentLock(replacedId, async () => {
        this._reviewApplication.dropCollaboration(replacedId, false);
      });
    }
    const replaced = this.documents.find((doc) => doc.filePath === filePath);
    if (replaced !== undefined) {
      this._unload(replaced);
    }
  }

  /**
   * Every record of the provider that names the path of a document takes
   * the new path, in one synchronous step: the id maps, the loaded
   * document, the tabs and the watcher.
   */
  private _movePathOfDocument(documentId: string, oldPath: string, newPath: string): void {
    this._moveDocumentId(documentId, oldPath, newPath);
    this._places.move(oldPath, newPath);
    this._announcedRemoteModtime.delete(oldPath);
    this._announcedRemoteModtime.delete(newPath);
    // The document has a file at its new path, whatever happened at the old
    // one; a change that the author did not decide on moves with it.
    this._setDiskState(
      newPath,
      this._diskStates.get(oldPath) === "changed" ? "changed" : undefined,
    );
    this._setDiskState(oldPath, undefined);

    const openDoc = this.documents.find((doc) => doc.filePath === oldPath);
    if (openDoc !== undefined) {
      openDoc.filePath = newPath;
      this._broadcastEncoding(openDoc);
      this._broadcastModifiedStates();
    }

    const leafsToNotify: Array<[string, string]> = [];
    let tabsChanged = false;
    for (const [windowId, tree] of Object.entries(this._windows)) {
      for (const leaf of tree.getAllLeafs()) {
        if (leaf.tabMan.replaceFilePath(oldPath, newPath)) {
          leafsToNotify.push([windowId, leaf.id]);
          tabsChanged = true;
        }
      }
    }
    if (tabsChanged) {
      this.syncToConfig();
    }

    this.syncWatchedFilePaths();

    // Emit the necessary events to each window
    for (const [windowId, leafId] of leafsToNotify) {
      this._broadcastTabs(DP_EVENTS.CLOSE_FILE, {
        filePath: oldPath,
        windowId,
        leafId,
      });
      this._broadcastTabs(DP_EVENTS.OPEN_FILE, {
        filePath: newPath,
        windowId,
        leafId,
      });
    }
  }

  /**
   * Convenience function, can be called in case of moving a directory around.
   * Will internally call hasMovedFile for every affected file to ensure a
   * smooth user experience.
   *
   * Each document of the folder moves, also after the move of another
   * failed. The documents whose collaboration state stayed at the old path
   * are one error (ReviewStateNotMovedError).
   *
   * @param  {string}  oldPath  The old path
   * @param  {string}  newPath  The new path
   */
  public async hasMovedDir(oldPath: string, newPath: string): Promise<void> {
    // Similar as hasMovedFile, but triggers the command for every affected
    // file: each loaded document, each path with an id and each tab below
    // the folder, then each document that has only stored state.
    const known = new Set(
      [
        ...this.documents.map((doc) => doc.filePath),
        ...this._documentIdByPath.keys(),
        ...this._pathsShownInPanes(),
      ].filter((filePath) => isInsideRoot(filePath, oldPath)),
    );
    const failures: Error[] = [];
    const move = async (filePath: string): Promise<void> => {
      await this.hasMovedFile(filePath, newPath + filePath.slice(oldPath.length)).catch(
        (failure: Error) => {
          failures.push(failure);
        },
      );
    };
    for (const filePath of known) {
      this._app.log.info(`Replacing file path for doc ${filePath} with one in ${newPath}`);
      await move(filePath);
    }

    // A document of the first loop whose state stayed at the old path is
    // not moved a second time: that move would replace the document.
    for (const documentPath of await this._reviewApplication.documentsWithState()) {
      if (isInsideRoot(documentPath, oldPath) && !known.has(documentPath)) {
        await move(documentPath);
      }
    }

    const stateStayed = failures.filter((failure) => failure instanceof ReviewStateNotMovedError);
    throwFailures([
      ...(stateStayed.length > 1 ? [ReviewStateNotMovedError.merged(stateStayed)] : stateStayed),
      ...failures.filter((failure) => !(failure instanceof ReviewStateNotMovedError)),
    ]);
  }

  /**
   * This function ensures that our watcher keeps watching the correct files
   */
  private syncWatchedFilePaths(): void {
    // The paths of the tabs of each pane and of each loaded document. A
    // review loads a document that no tab shows; its buffer must learn of a
    // change of its file as the buffer of a tab does.
    const held = this._heldPaths();
    this._watcher.watchOnly(held);

    // Nobody has to know about a file that nothing holds.
    for (const filePath of [...this._diskStates.keys()]) {
      if (!held.has(filePath)) {
        this._setDiskState(filePath, undefined);
      }
    }

    // A removed file that nothing holds now has no id (#57). A file
    // that a save wrote again keeps its id.
    for (const removedPath of [...this._removedHeldPaths]) {
      if (held.has(removedPath)) {
        continue;
      }
      if (existsSync(removedPath)) {
        this._removedHeldPaths.delete(removedPath);
      } else {
        this._forgetDocumentId(removedPath);
      }
    }
  }

  /**
   * This is a convenience function meant for operations that affect every
   * editor pane across the whole application, such as renaming files, removing
   * directories, and other things. It will iterate over every open editor pane
   * and call the provided callback function, providing the tab manager for the
   * pane in question. Since some operations require async, the whole function
   * works asynchronously.
   *
   * The callback function MUST return a boolean indicating whether the state of
   * any pane has changed. If it has, the function will make sure to emit
   * appropriate events. If you do not honor this, any changes to the internal
   * state will not be picked up by the appropriate places.
   *
   * @param   {(tabMan: TabManager) => Promise<boolean>}  callback  The callback
   */
  public async forEachLeaf(
    callback: (tabMan: TabManager, windowId: string, leafId: string) => Promise<boolean>,
  ): Promise<void> {
    for (const windowId in this._windows) {
      for (const leaf of this._windows[windowId].getAllLeafs()) {
        const stateHasChanged = await callback(leaf.tabMan, windowId, leaf.id);
        if (stateHasChanged) {
          this.syncToConfig();
        }
      }
    }
  }

  /**
   * This method synchronizes the state of the loadedDocuments array into the
   * configuration. It also makes sure to announce changes to whomever it may
   * concern.
   */
  private syncToConfig(): void {
    const toSave: DocumentWindowsJSON = {};
    for (const key in this._windows) {
      toSave[key] = this._windows[key].toJSON();
    }
    this._config.set(toSave);
  }

  /**
   * Sets the pinned status for the given file.
   *
   * @param   {string}   filePath        The absolute path to the file
   * @param   {boolean}  shouldBePinned  Whether the file should be pinned.
   */
  private setPinnedStatus(
    windowId: string,
    leafId: string,
    filePath: string,
    shouldBePinned: boolean,
  ): void {
    const leaf = this._windows[windowId].findLeaf(leafId);
    if (leaf === undefined) {
      return;
    }

    leaf.tabMan.setPinnedStatus(filePath, shouldBePinned);
    this._broadcastTabs(DP_EVENTS.FILE_PINNED, { windowId, leafId, filePath });
    this.syncToConfig();
  }

  /**
   * Loads a document from its file: the answer "Load from disk". The text
   * that goes stays in the undo history of the editors, as after `:e!` in Vim.
   *
   * @param  {string}  filePath  The document
   */
  public async notifyRemoteChange(filePath: string): Promise<void> {
    const documentId = this.getDocumentId(filePath);
    if (documentId === undefined) {
      return; // No loaded document is without an id
    }
    const loaded = await this._reviewApplication.withDocumentLock(documentId, async () => {
      const doc = this.documents.find((doc) => doc.filePath === filePath);
      return (
        doc !== undefined &&
        (await this._takeFileText(doc, await this._app.fsal.readDocument(filePath)))
      );
    });
    if (loaded) {
      this.broadcastEvent(DP_EVENTS.FILE_REMOTELY_CHANGED, { filePath });
    }
  }

  /**
   * Gives a loaded document the text that was read from its file, as an edit of the
   * document and not as a new document: an update that an editor sends for the
   * text before it, a letter that the author typed meanwhile, moves over that
   * edit as over the edit of any other editor (`pushUpdatesLocked`). Visual
   * Studio Code changes its open model too
   * (src/vs/workbench/services/textfile/common/textFileEditorModel.ts).
   *
   * The edit is a step of the undo history of each editor, as Visual Studio
   * Code and Vim have it, also when the document had no unsaved text. An undo
   * brings back the text, and with it what the document knew of its file: the
   * other text in the file is again one that the author decides on
   * (`_stepFileState`).
   *
   * The caller holds the lock of the document, and has decided under that same
   * lock that the text of the document goes.
   *
   * @return {Promise<boolean>} False when the review could not be written. The
   *                            document keeps its text and its review then,
   *                            and the window says why (`_detachForClose`).
   */
  private async _takeFileText(doc: Document, file: DocumentFile): Promise<boolean> {
    const { documentId, filePath } = doc;
    const id = randomUUID();
    const before = fileStateOf(doc);
    let changesText = false;
    const loaded = await this._refuseUnlessDetached(
      this._reviewApplication.loadFileTextLocked(documentId, file.text, id).then((changes) => {
        changesText = changes;
      }),
      documentId,
      filePath,
      async () => {
        // The author gave up the state in memory, not the stored one: that is
        // attached to the loaded text, as at each load of the document.
        await this.notifyRemoteChange(filePath);
        await this._reviewApplication.withDocumentLock(documentId, async () => {
          if (this.documents.includes(doc)) {
            await this._reattachCollaborationSidecar(doc);
          }
        });
      },
      "reload",
    );
    if (!loaded) {
      return false;
    }

    clearTimeout(doc.saveTimeout);
    doc.saveTimeout = undefined;
    this._setFormat(doc, file.format);
    doc.modtime = file.modtime;
    doc.lastSavedContent = file.text;
    doc.savedText = doc.document;
    doc.savedCounts = this._countsOf(filePath);
    if (changesText) {
      recordUndoStep(doc.fileSteps, id, { before, after: fileStateOf(doc) });
    }
    this._announcedRemoteModtime.delete(filePath);
    this._setDiskState(filePath, undefined);
    this._broadcastModifiedStates();
    return true;
  }

  /**
   * An editor undid or redid a load of the file.
   *
   * The undo brings back a text that was made from an earlier text of the
   * file, so the loaded text is again one of another program that the author
   * decides on. A save since the load settled that: the file has what was
   * saved then. The redo takes the loaded text over once more, unless the
   * author saved meanwhile or another program changed the file again.
   */
  private _stepFileState(doc: Document, step: SharedStep): void {
    const record = doc.fileSteps.get(step.id);
    if (record === undefined || step.change === "apply") {
      return;
    }
    const { before, after } = record;
    const { filePath } = doc;
    const takeOver = ({ text, format, modtime }: FileState): void => {
      this._setFormat(doc, format);
      doc.modtime = modtime;
      doc.lastSavedContent = text.toString();
    };
    if (step.change === "undo") {
      if (doc.lastSavedContent !== after.text.toString()) {
        return;
      }
      if (!this._diskStates.has(filePath)) {
        // The file can have another time by now, with the same text
        after.modtime = doc.modtime;
        this._announcedRemoteModtime.set(filePath, doc.modtime);
        this._setDiskState(filePath, "changed");
      }
      takeOver(before);
      doc.savedText = undefined;
    } else if (
      this._diskStates.get(filePath) === "changed" &&
      this._announcedRemoteModtime.get(filePath) === after.modtime
    ) {
      takeOver(after);
      doc.savedText = after.text;
      this._announcedRemoteModtime.delete(filePath);
      this._setDiskState(filePath, undefined);
    }
  }

  public sortOpenFiles(windowId: string, leafId: string, newOrder: string[]): void {
    const leaf = this._windows[windowId].findLeaf(leafId);
    if (leaf === undefined) {
      return;
    }

    const res = leaf.tabMan.sortOpenFiles(newOrder);
    if (res) {
      this._broadcastTabs(DP_EVENTS.FILES_SORTED, { windowId, leafId });
      this.syncToConfig();
    }
  }

  /**
   * Using this function, one can move a given file from one editor pane to
   * another -- even across windows.
   *
   * @param {number} originWindow The originating window
   * @param {number} targetWindow The target window
   * @param {string} originLeaf   The origin pane in the origin window
   * @param {string} targetLeaf   The target pane in the target window
   * @param {string} filePath     The file to be moved
   */
  public async moveFile(
    originWindow: string,
    targetWindow: string,
    originLeaf: string,
    targetLeaf: string,
    filePath: string,
  ): Promise<void> {
    // The user has requested to move a file. This basically just means closing
    // the file in the origin, and opening it in the target
    const origin = this._windows[originWindow].findLeaf(originLeaf);
    const target = this._windows[targetWindow].findLeaf(targetLeaf);

    if (origin === undefined || target === undefined) {
      this._app.log.error(
        `[Document Manager] Received a move request from ${originLeaf} to ${targetLeaf} but one of those was undefined.`,
      );
      return;
    }

    // First open the file in the target
    this._showInPane(targetWindow, target, filePath);

    // Then decide if we should close the leaf ...
    if (origin.tabMan.openFiles.length === 1) {
      // Close the leaf instead
      this.closeLeaf(originWindow, originLeaf);
      this.syncToConfig();
    } else {
      // ... or rather just close the file
      if (!origin.tabMan.closeFile(filePath)) {
        this._app.log.error(
          `[Document Manager] Could not fulfill move request for file ${filePath}: Could not close it.`,
        );
        return;
      }

      this._broadcastTabs(DP_EVENTS.CLOSE_FILE, {
        windowId: originWindow,
        leafId: originLeaf,
        filePath,
      });
      this._broadcastTabs(DP_EVENTS.ACTIVE_FILE, {
        windowId: originWindow,
        leafId: originLeaf,
      });
      this.syncToConfig();
    }
  }

  /** Shows an open document in a pane as its active tab. */
  private _showInPane(windowId: string, leaf: DTLeaf, filePath: string): void {
    if (leaf.tabMan.openFile(filePath)) {
      this._broadcastTabs(DP_EVENTS.OPEN_FILE, { windowId, leafId: leaf.id, filePath });
      this._broadcastTabs(DP_EVENTS.ACTIVE_FILE, { windowId, leafId: leaf.id });
      this.syncToConfig();
    }
  }

  /**
   * Splits the given origin leaf along the direction. Optionally, you can also
   * direct the document manager to immediately move a file from the origin to
   * the to-be-created leaf to fill it with content, or to show it in both.
   *
   * @param {number} originWindow   The originating window
   * @param {string} originLeaf     The origin pane in the origin window
   * @param {string} splitDirection The direction of the split (horizontal or vertical)
   * @param {string} insertion      Where to insert the new leaf (defaults to after)
   * @param {string} filePath       Optional: the file to be moved
   * @param {number} fromWindow     Optional: If the file doesn't come from origin
   * @param {string} fromLeaf       Optional: If the file doesn't come from origin
   * @param {boolean} copy          Whether the file keeps its tab in its pane, too
   *
   * @return {string|undefined}     The new pane, if the split took place
   */
  public async splitLeaf(
    originWindow: string,
    originLeaf: string,
    splitDirection: "horizontal" | "vertical",
    insertion: "before" | "after" = "after",
    filePath?: string,
    fromWindow?: string,
    fromLeaf?: string,
    copy = false,
  ): Promise<string | undefined> {
    // The user has requested a split and following move of a file
    const origin = this._windows[originWindow].findLeaf(originLeaf);

    if (origin === undefined) {
      this._app.log.error(
        `[Document Manager] Received a split request from ${originLeaf} but could not find it.`,
      );
      return undefined;
    }

    const target = origin.split(splitDirection, insertion);
    this._broadcastPanes(DP_EVENTS.NEW_LEAF, {
      windowId: originWindow,
      originLeaf,
      newLeaf: target.id,
      direction: splitDirection,
      insertion,
    });

    this.syncToConfig();

    if (filePath !== undefined && copy) {
      this._showInPane(originWindow, target, filePath);
    } else if (filePath !== undefined) {
      const win = fromWindow ?? originWindow;
      const leaf = fromLeaf ?? originLeaf;
      await this.moveFile(win, originWindow, leaf, target.id, filePath);
    }
    return target.id;
  }

  public closeLeaf(windowId: string, leafId: string): void {
    const leaf = this._windows[windowId].findLeaf(leafId);

    if (leaf !== undefined) {
      leaf.parent.removeNode(leaf);
      this._broadcastPanes(DP_EVENTS.LEAF_CLOSED, { windowId, leafId });
      this._updateFocusLeaf(windowId, this._windows[windowId].getAllLeafs()[0].id);
    }
  }

  /**
   * Returns the path of the active file of a leaf.
   * @returns {string|undefined} The path, or undefined when the leaf does not
   *                             exist or has no active file.
   */
  public getActiveFile(leafId: string): string | undefined {
    for (const windowId in this._windows) {
      const leaf = this._windows[windowId].findLeaf(leafId);
      if (leaf !== undefined) {
        return leaf.tabMan.activeFile?.path;
      }
    }
    return undefined;
  }

  public isModified(filePath: string): boolean {
    const doc = this.documents.find((doc) => doc.filePath === filePath);
    if (doc !== undefined) {
      return hasUnsavedText(doc);
    } else {
      return false; // None existing files aren't modified
    }
  }

  /** The paths of the documents with unsaved text. */
  private modifiedPaths(): string[] {
    return this.documents.filter(hasUnsavedText).map((doc) => doc.filePath);
  }

  /**
   * The text of a document that its file does not have. The workspace service
   * reads each other text itself; a request that is about an unsaved text
   * brings it, because no window has to show the document.
   */
  public unsavedText(filePath: string): string | undefined {
    const doc = this.documents.find((doc) => doc.filePath === filePath);
    return doc !== undefined && this.isModified(filePath) ? doc.document.toString() : undefined;
  }

  /**
   * True when nothing open in the given window has unsaved changes — or, with
   * no window named, when nothing anywhere does. This is the gate in front of
   * the close prompt, so a wrong 'clean' is a prompt the user never sees.
   *
   * It used to take a second argument choosing between a window id and a leaf
   * id, defaulting to leaf. Both callers pass a window id and neither passed
   * the selector, so both fell into the leaf branch, where no leaf ever
   * carries a window's id — every window with unsaved changes answered clean,
   * and closing one asked nothing and discarded nothing. Nothing scopes this
   * question to a leaf, so there is no leaf mode to get wrong.
   */
  public isClean(windowId?: string): boolean {
    if (windowId !== undefined && !(windowId in this._windows)) {
      // A window this manager has already dropped holds no documents, so it
      // holds no unsaved changes. The close flow reaches this on purpose:
      // askUserToCloseWindow drops the window itself, and the close it then
      // permits runs this gate a second time.
      return true;
    }
    const scope =
      windowId === undefined ? this.documents : this._windowExclusiveDocuments(windowId);
    return scope.every((doc) => !this.isModified(doc.filePath));
  }

  /**
   * The loaded documents open in a window's panes: the exact set that window's
   * close prompt speaks for. Callers act on this set — save it, throw it away —
   * so an id no window answers to throws by name rather than quietly resolving
   * to 'no documents', which would swallow the user's answer whole.
   */
  private _windowDocuments(windowId: string): Document[] {
    const tree = this._windows[windowId];
    if (tree === undefined) {
      throw new Error(
        `[DocumentManager] Cannot enumerate the documents of unknown window ${windowId}`,
      );
    }
    const openPaths = new Set(
      tree.getAllLeafs().flatMap((leaf) => leaf.tabMan.openFiles.map((file) => file.path)),
    );
    return this.documents.filter((doc) => openPaths.has(doc.filePath));
  }

  /**
   * Documents whose final live owner is the named window. A window-close
   * decision may save, discard, or unload only these buffers; any document
   * still present in another window remains owned there.
   */
  private _windowExclusiveDocuments(windowId: string): Document[] {
    const otherWindowPaths = new Set(
      Object.entries(this._windows)
        .filter(([otherWindowId]) => otherWindowId !== windowId)
        .flatMap(([, tree]) =>
          tree.getAllLeafs().flatMap((leaf) => leaf.tabMan.openFiles.map((file) => file.path)),
        ),
    );
    return this._windowDocuments(windowId).filter(
      (document) => !otherWindowPaths.has(document.filePath),
    );
  }

  public navigateForward(windowId: string, leafId: string, location?: DocumentLocation): void {
    this._navigate(windowId, leafId, (tabs) => tabs.forward(), location);
  }

  public navigateBack(windowId: string, leafId: string, location?: DocumentLocation): void {
    this._navigate(windowId, leafId, (tabs) => tabs.back(), location);
  }

  /**
   * Moves a pane one step through its history. The place that the author leaves
   * goes into it first, so that the opposite step returns there. Without an
   * entry in that direction nothing changes.
   */
  private _navigate(
    windowId: string,
    leafId: string,
    step: (tabs: TabManager) => HistoryEntry | null,
    location?: DocumentLocation,
  ): void {
    const tabs = this._windows[windowId].findLeaf(leafId)?.tabMan;
    if (tabs === undefined) {
      return;
    }

    tabs.dropFiles((path) => !isFile(path));
    if (location !== undefined) {
      tabs.updateCurrentHistoryLocation(location);
    }
    const entry = step(tabs);
    if (entry === null) {
      return;
    }
    this._broadcastTabs(DP_EVENTS.OPEN_FILE, { windowId, leafId });
    this._broadcastTabs(DP_EVENTS.ACTIVE_FILE, {
      windowId,
      leafId,
      filePath: entry.path,
      location: entry.location,
      takesKeyboard: true,
    });
    this.syncToConfig();
  }

  /**
   * The live working text of an open document, normalized. Every review read
   * and every transition takes this explicitly: the document authority owns
   * the text, and a review that outlives its document is a lifecycle bug the
   * caller must not paper over with an empty string.
   */
  private _workingTextOf(documentId: string): string | undefined {
    const doc = this.documents.find((d) => d.documentId === documentId);
    return doc === undefined ? undefined : normalizeText(doc.document.toString());
  }

  /**
   * Announce one committed review fact. The payload's `generation` is the
   * wire's `reviewGeneration`; anything the emitter left implicit is filled
   * from the committed review, so a caller never has to restate the state it
   * just committed.
   */
  public emitAgentEvent(event: AgentEventType, payload: AgentEventPayload): void {
    const { generation, ...mapped } = payload;
    if (generation !== undefined) {
      mapped.reviewGeneration = generation;
    }
    const documentId = typeof mapped.documentId === "string" ? mapped.documentId : undefined;
    if (documentId !== undefined) {
      const review = this._reviewApplication.getReview(documentId);
      if (review !== undefined) {
        if (!("reviewGeneration" in mapped)) {
          mapped.reviewGeneration = review.generation;
        }
        if (!("unresolvedChunks" in mapped) && this.readDocumentVersion(documentId) !== undefined) {
          mapped.unresolvedChunks = this._reviewApplication.getStatus(documentId)?.unresolvedChunks;
        }
      }
    }
    const agentEvent: AgentEvent = {
      ...mapped,
      event,
      timestamp: new Date().toISOString(),
    };
    this.agentEvents.emit(event, agentEvent);
    this.agentEvents.emit("*", agentEvent);
  }

  // ==========================================================================
  // CollaborationDocumentAuthority — what the collaboration application
  // service may ask of the document authority, and nothing more.
  // ==========================================================================

  public resolveDocumentPath(documentId: string): string | undefined {
    return this.getDocumentPath(documentId);
  }

  /** The text of the document's file as it currently is on disk. */
  public async readDiskText(documentPath: string): Promise<string> {
    return (await readDocumentFile(documentPath)).text;
  }

  /**
   * The hash of the bytes this document was last saved from, or undefined
   * when it is not open. This is what a first proposal fences against: the
   * user's own unsaved edits are exactly what the baseline hash binds, so
   * only somebody else's write may refuse the submission.
   */
  public readSavedDiskSha256(documentId: string): string | undefined {
    const filePath = this.getDocumentPath(documentId);
    const doc =
      filePath === undefined
        ? undefined
        : this.documents.find((candidate) => candidate.filePath === filePath);
    if (doc === undefined) {
      return undefined;
    }
    // Each backup of unsaved text asks for this, so the hash is taken once
    // for each text that the document is loaded from or saved to.
    if (doc.savedHash?.content !== doc.lastSavedContent) {
      doc.savedHash = {
        content: doc.lastSavedContent,
        sha256: sha256Text(normalizeText(doc.lastSavedContent)),
      };
    }
    return doc.savedHash.sha256;
  }

  public hasTextOfAuthor(documentId: string): boolean {
    const filePath = this.getDocumentPath(documentId);
    const doc = this.documents.find((candidate) => candidate.filePath === filePath);
    return doc !== undefined && hasTextOfAuthor(doc);
  }

  /**
   * Compute — but do not apply — the replacement of the live document text.
   *
   * Only what differs is changed. A replacement of the whole text maps the
   * selection of each pane, and each update that an editor sends for the text
   * before it, to one place; the changes of a diff leave the others where they
   * are.
   *
   * Serialization happens here because serializeChangeSet throws on a shape
   * it does not recognize. A throw between the version bump and the push
   * would consume a version number with no update for peers to pull — a
   * dirty buffer that can never be saved. Committing after this cannot throw.
   *
   * With `step`, the replacement is that step of the undo history of each
   * editor, also when the text stays as it is.
   */
  public prepareWorkingTextReplacement(
    documentId: string,
    nextText: string,
    step?: SharedStep,
  ): PreparedDocumentMutation {
    const documentPath = this.getDocumentPath(documentId);
    if (documentPath === undefined) {
      throw new Error(`Cannot replace text for missing document ${documentId}`);
    }
    const doc = this.documents.find((d) => d.filePath === documentPath);
    if (doc === undefined) {
      throw new Error(`Cannot replace text for closed document ${documentId}`);
    }
    const currentText = doc.document.toString();
    if (currentText === nextText && step === undefined) {
      return { documentId, documentPath, change: undefined };
    }
    const changes =
      currentText === nextText
        ? ChangeSet.empty(doc.document.length)
        : boundedChangesBetween(currentText, nextText);
    return {
      documentId,
      documentPath,
      change: {
        changes,
        update: {
          changes: serializeChangeSet(changes),
          clientID: "review-diff-store",
          ...(step === undefined ? {} : { step }),
        },
        nextText: changes.apply(doc.document),
        nextVersion: doc.currentVersion + 1,
      },
    };
  }

  /** Apply a prepared replacement. Synchronous, and cannot throw. */
  public commitWorkingTextReplacement(prepared: PreparedDocumentMutation): void {
    if (prepared.change === undefined) {
      return;
    }
    const doc = this.documents.find((d) => d.filePath === prepared.documentPath);
    if (doc === undefined) {
      return;
    }
    doc.document = prepared.change.nextText;
    doc.currentVersion = prepared.change.nextVersion;
    doc.updates.push(prepared.change.update);
    while (doc.updates.length > MAX_VERSION_HISTORY) {
      doc.updates.shift();
      doc.minimumVersion += 1;
    }
    this._broadcastTextChange(prepared.documentPath);
  }

  /**
   * Broadcast a document's whole collaboration state — annotations, and
   * review if one is active — as one DocumentCollaborationSession. Every
   * annotation and review mutation ends here: one event, one shape, so a
   * pane and the annotations panel can never observe one half updated and
   * the other stale.
   */
  public broadcastCollaborationState(documentId: string): void {
    const filePath = this.getDocumentPath(documentId);
    if (filePath === undefined) {
      return;
    }
    const session = this._collaborationSessionFor(documentId, filePath);
    if (session === undefined) {
      return;
    }
    this.broadcastEvent(DP_EVENTS.DOCUMENT_COLLABORATION, {
      filePath,
      collaborationSession: session,
    });
  }

  /**
   * A review closed, completed, or was invalidated. The service has already
   * removed it before calling this, so the rebuilt session naturally reports
   * `review: undefined` — the same one broadcast path as every other
   * collaboration change, with no second wire shape for "cleared" to drift
   * from the first. `reviewId` is kept on the signature because the
   * CollaborationDocumentAuthority seam (owned by M3) declares it; nothing
   * here still needs the value once the rebuilt session already says so.
   */
  public broadcastReviewCleared(documentId: string, _reviewId: string): void {
    this.broadcastCollaborationState(documentId);
  }

  // ==========================================================================
  // Review mutations — one delegation each. The HTTP API and renderer IPC
  // call these same methods; the service owns the transaction.
  // ==========================================================================

  public decideReviewChunk(
    reviewId: string,
    chunkId: string,
    decision: ChunkDecision,
    precondition: ReviewMutationPrecondition,
  ): Promise<ChunkDecisionResponse | ReviewFailure> {
    return this._reviewApplication.decideChunk(reviewId, chunkId, decision, precondition);
  }

  public commentReviewChunk(
    reviewId: string,
    chunkId: string,
    text: string,
    precondition: ReviewMutationPrecondition,
  ): Promise<ChunkCommentResponse | ReviewFailure> {
    return this._reviewApplication.commentChunk(reviewId, chunkId, text, precondition);
  }

  public acceptAllReviewChunks(
    reviewId: string,
    precondition: ReviewMutationPrecondition,
  ): Promise<AcceptAllChunksResponse | ReviewFailure> {
    return this._reviewApplication.acceptAllChunks(reviewId, precondition);
  }

  public clearReview(
    reviewId: string,
    precondition: ReviewMutationPrecondition,
  ): Promise<ClearReviewResponse | ReviewFailure> {
    return this._reviewApplication.clearReview(reviewId, precondition);
  }

  public addReviewComment(
    reviewId: string,
    text: string,
    expectedReviewGeneration: number,
  ): Promise<AddReviewCommentResponse | ReviewFailure> {
    return this._reviewApplication.addReviewComment(reviewId, text, expectedReviewGeneration);
  }

  /** Map a frozen review onto the current text; see prepareReapply. */
  public async reapplyReview(
    reviewId: string,
    expectedReviewGeneration: number,
  ): Promise<ReapplyReviewResponse | ReviewFailure> {
    const input = await this._reviewRecoveryInput(reviewId, expectedReviewGeneration);
    return "ok" in input ? input : await this._reviewApplication.reapplyReview(input);
  }

  /** Remove a frozen review; the file keeps its text. */
  public async discardInvalidatedReview(
    reviewId: string,
    expectedReviewGeneration: number,
  ): Promise<DiscardReviewResponse | ReviewFailure> {
    const input = await this._reviewRecoveryInput(reviewId, expectedReviewGeneration);
    return "ok" in input ? input : await this._reviewApplication.discardInvalidatedReview(input);
  }

  /** The document a review belongs to, open or closed. */
  private async _reviewRecoveryInput(
    reviewId: string,
    expectedReviewGeneration: number,
  ): Promise<ReviewRecoveryInput | ReviewFailure> {
    const query = await this._reviewApplication.findReviewQuery(reviewId);
    if (query === undefined) {
      return {
        ok: false,
        code: "REVIEW_NOT_FOUND",
        message: `Review ${reviewId} not found.`,
      };
    }
    if (query.attached) {
      return {
        documentId: query.documentId,
        documentPath: query.documentPath,
        reviewId,
        expectedReviewGeneration,
      };
    }
    const documentPath = query.sidecar.documentPath;
    return {
      documentId: this.ensureDocumentId(documentPath),
      documentPath,
      reviewId,
      expectedReviewGeneration,
    };
  }

  /**
   * The reason that the file does not take `content`, the text of `doc`, or
   * undefined when the save may write it. Presentation is the renderer's job
   * (see SaveRefusal).
   *
   * No save writes over a text that another program wrote and that the author
   * did not decide on. The file is compared with the text that the application
   * last read from it or wrote to it, as Kate compares the digest of the file
   * before a save; `overwrite` is the author's word that the text of the
   * editor stays. A review also has a fence, the text of the file that it is
   * a review of: no word overrides that, the author reapplies or discards the
   * review.
   */
  private async _checkFileBeforeSave(
    doc: Document,
    content: string,
    overwrite: boolean,
  ): Promise<SaveRefusal | undefined> {
    const { filePath } = doc;
    // Pending chunks do not block a save: saving persists the document as-is
    // and the review's status alongside it, so a pending review can be closed
    // and revisited later. The only refusal left is external drift.
    const review = this._reviewApplication.getReview(doc.documentId);
    if (review === undefined && overwrite) {
      return undefined;
    }

    const disk = await this._app.fsal.loadAnySupportedFile(filePath).then(
      (contents): { contents: string } => ({ contents }),
      (err: unknown): { failure: unknown } => ({ failure: err }),
    );
    if ("failure" in disk) {
      const { failure } = disk;
      if (review === undefined && (await this._fileIsMissingOrAsKnown(doc))) {
        return undefined;
      }
      this._app.log.error(
        `[DocumentManager] Save gate closed for ${filePath}: the file could not be read.`,
        failure,
      );
      const cause = failure instanceof Error ? failure.message : String(failure);
      // The gate cannot tell whether the file changed, so the save does not
      // replace the file.
      return {
        reason: "disk-unreadable",
        message:
          review === undefined
            ? trans(
                "%s could not be read, so the save could not tell whether another program changed it, and nothing was written: %s",
                path.basename(filePath),
                cause,
              )
            : trans(
                "The file could not be read, so the save could not compare it with its review, and nothing was written: %s",
                cause,
              ),
      };
    }

    if (
      review !== undefined &&
      sha256Text(normalizeText(disk.contents)) !== review.diskFenceSha256
    ) {
      this._app.log.warning(
        `[DocumentManager] Save gate closed for ${filePath}: the document changed on disk ` +
          "after the review opened; the external edit was preserved.",
      );
      this._setDiskState(filePath, "changed");
      return {
        reason: "disk-changed-under-review",
        message: trans(
          "The document changed on disk after this review opened, so it was not saved. Load the disk version, or reapply or discard the review in the Annotations view and save again.",
        ),
      };
    }

    const undecided = this._diskStates.get(filePath) === "changed";
    if (
      overwrite ||
      disk.contents === content ||
      (disk.contents === doc.lastSavedContent && !undecided)
    ) {
      return undefined;
    }
    this._app.log.warning(
      `[DocumentManager] Save gate closed for ${filePath}: another program changed the file.`,
    );
    this._setDiskState(filePath, "changed");
    return {
      reason: "disk-changed",
      message: trans(
        "%s was not saved, because another program changed the file. Compare the two versions, overwrite the file with your text, or load the file from disk.",
        path.basename(filePath),
      ),
    };
  }

  /**
   * Whether a file that cannot be read has no change of another program that
   * a save would lose: it is gone, and the save writes it again, or it is as
   * old as when it was last read or saved.
   */
  private async _fileIsMissingOrAsKnown(doc: Document): Promise<boolean> {
    if (!existsSync(doc.filePath)) {
      return true;
    }
    return await this._app.fsal.getFilesystemMetadata(doc.filePath).then(
      ({ modtime }) => modtime === doc.modtime,
      () => false,
    );
  }

  /**
   * Save a document. Serialized against every other writer of this document:
   * the save gate, the disk write, and the review's own resolution all have
   * to see one consistent state, and an editor update or an agent decision
   * arriving mid-save is exactly what would break that.
   *
   * `overwriteDiskVersion` is the author's answer to a file that another
   * program changed: the text of the editor stays.
   */
  public async saveFile(
    filePath: string,
    { overwriteDiskVersion = false }: { overwriteDiskVersion?: boolean } = {},
  ): Promise<SaveFileResult> {
    return this._reviewApplication.withDocumentLock(
      this.ensureDocumentId(filePath),
      async () => await this._saveFileLocked(filePath, overwriteDiskVersion),
    );
  }

  /**
   * Save a document as the author sees it in an editor. The request holds the
   * edits of that editor that the document has not confirmed: the document
   * takes them as it takes a push, and the file is written under the same
   * hold of the document lock. No answer to an earlier push is needed.
   */
  private async saveEditorText(edits: EditorEdits): Promise<SaveFileResult> {
    const { filePath } = edits;
    return this._reviewApplication.withDocumentLock(this.ensureDocumentId(filePath), async () => {
      const isLoaded = this.documents.some((doc) => doc.filePath === filePath);
      if (isLoaded && !(await this.pushUpdatesLocked(edits))) {
        return {
          ok: false,
          refusal: { reason: "session-lost", message: this._sessionLostMessage(filePath) },
        };
      }
      return await this._saveFileLocked(filePath, false);
    });
  }

  /**
   * Writes the text that the application holds of a document to a file that
   * the author chooses. The document keeps its path, its unsaved text and
   * its review. This is the way out for text that a refused save cannot put
   * into the file of the document.
   *
   * @return The path of the copy, or undefined when the author chose no file.
   * @throws {Error} If the document is not loaded, if the chosen file is the
   *                 file of a loaded document, or if the write fails.
   */
  public async saveCopy(filePath: string): Promise<string | undefined> {
    const name = path.basename(filePath);
    const notLoaded = (): Error =>
      new Error(trans("The application holds no text of %s, so there is nothing to copy.", name));
    if (!this.documents.some((doc) => doc.filePath === filePath)) {
      throw notLoaded();
    }

    const extension = path.extname(filePath);
    const target = await this._app.windows.saveFile(
      path.join(
        path.dirname(filePath),
        trans("%s copy", path.basename(filePath, extension)) + extension,
      ),
    );
    if (target === undefined) {
      return undefined;
    }
    // A write to the file of a loaded document is a save of that document,
    // and a save goes through its own gates.
    if (this.documents.some((doc) => doc.filePath === target)) {
      throw new Error(
        trans(
          "%s is open in the application. Choose another file for the copy.",
          path.basename(target),
        ),
      );
    }

    // The text is read under the document lock, so the copy is one state of
    // the document. The dialog is not: the author can type while it is open.
    return await this._reviewApplication.withDocumentLock(
      this.ensureDocumentId(filePath),
      async () => {
        const doc = this.documents.find((doc) => doc.filePath === filePath);
        if (doc === undefined) {
          throw notLoaded();
        }
        const content = [...doc.document.iterLines()].join("\n");
        await this._app.fsal.writeTextFile(target, encodeFile(content, doc.format));
        return target;
      },
    );
  }

  /**
   * Gives the file of a document the encoding UTF-8 and saves the document,
   * as `:set fileencoding=utf-8` and `:write` of Vim do. This is the way out
   * for a text with a character that the encoding of its file lacks. UTF-8
   * needs no byte order mark.
   */
  public async saveAsUtf8(filePath: string): Promise<SaveFileResult> {
    return this._reviewApplication.withDocumentLock(this.ensureDocumentId(filePath), async () => {
      const doc = this.documents.find((doc) => doc.filePath === filePath);
      if (doc !== undefined) {
        this._setFormat(doc, { ...doc.format, encoding: "utf-8", bom: false });
      }
      return await this._saveFileLocked(filePath, false);
    });
  }

  /**
   * The bytes of the file of `doc` that holds `content`, or the refusal of a
   * save when the encoding of the file lacks a character of `content`. Vim
   * refuses such a write too (E513).
   */
  private _encodedForSave(doc: Document, content: string): Buffer | SaveRefusal {
    try {
      return encodeFile(content, doc.format);
    } catch (err) {
      if (!(err instanceof UnencodableTextError)) {
        throw err;
      }
      return {
        reason: "not-encodable",
        message: trans(
          "%s was not saved: its encoding is %s, which has no character for “%s” in line %s.",
          path.basename(doc.filePath),
          ENCODING_NAMES[err.encoding],
          err.character,
          err.line,
        ),
      };
    }
  }

  /** The message for a command on a document that is not loaded. */
  private _notLoadedMessage(filePath: string): string {
    return trans(
      "The application holds no text of %s, so nothing was written. Open the document again.",
      path.basename(filePath),
    );
  }

  private async _saveFileLocked(filePath: string, overwrite: boolean): Promise<SaveFileResult> {
    const doc = this.documents.find((doc) => doc.filePath === filePath);

    if (doc === undefined) {
      this._app.log.error(
        `[Document Provider] Could not save file ${filePath}: Not found in loaded documents!`,
      );
      return {
        ok: false,
        refusal: { reason: "not-loaded", message: this._notLoadedMessage(filePath) },
      };
    }

    // If saveFile was called from a timeout, clearTimeout does nothing but the
    // timeout is reset to undefined. However, implementing this check here
    // ensures that we can programmatically call saveFile anywhere else and
    // still have everything work as intended.
    if (doc.saveTimeout !== undefined) {
      clearTimeout(doc.saveTimeout);
      doc.saveTimeout = undefined;
    }

    // The version and the text of this save are read here, before the write,
    // and recorded as saved only after the write. A change that the author
    // makes while the write runs has a later version, so the document stays
    // modified. A write that fails records nothing: the document keeps text
    // that is not on disk, and it must read as modified, or a close and a
    // quit drop that text without a question.

    // The text has LF line ends here; the bytes for the file have its own.
    const docLines = [...doc.document.iterLines()];
    const content = docLines.join("\n");
    const savedText = doc.document;

    const refusal = await this._checkFileBeforeSave(doc, content, overwrite);
    if (refusal !== undefined) {
      return { ok: false, refusal };
    }
    const encoded = this._encodedForSave(doc, content);
    if (!Buffer.isBuffer(encoded)) {
      return { ok: false, refusal: encoded };
    }

    // 8.6: a surviving review's sidecar records the save it is about to
    // survive BEFORE the document write, naming both hashes. A process that
    // exits between the two writes is then recoverable: reattachment reads
    // the file and can tell which of them landed. The fence itself does not
    // move until the document write returns.
    const documentId = this.getDocumentId(filePath);
    const savedSha256 = sha256Text(content);
    let reviewSave: ReviewSavePreparation | undefined;
    try {
      reviewSave =
        documentId === undefined
          ? undefined
          : await this._reviewApplication.prepareSave(documentId, savedSha256);
    } catch (err) {
      // Nothing is written to disk: an unrecorded save is what makes the
      // crash window unrecoverable, so the save does not start.
      return { ok: false, refusal: this._persistenceRefusal(filePath, err) };
    }

    let written = false;
    try {
      await this._app.fsal.writeTextFile(doc.filePath, encoded);
      // The file has the text. The watcher compares the file with
      // lastSavedContent, so it is recorded before the next await.
      written = true;
      doc.savedText = savedText;
      doc.lastSavedContent = content;
      if (!/^\uFEFF|\r/.test(content)) {
        doc.savedHash = { content, sha256: savedSha256 }; // As `normalizeText` leaves it
      }
      this._setDiskState(filePath, undefined);
      this._broadcastModifiedStates();
      // The next remote change is compared with this state. A file that can be
      // written and not read is one that the application cannot follow.
      await access(filePath, FSConstants.R_OK);
      doc.modtime = (await this._app.fsal.getFilesystemMetadata(filePath)).modtime;
      if (hasMarkdownExt(filePath)) {
        this.startDatabaseSynchronization(); // The file may have gotten a library
      }
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err);
      if (written) {
        return { ok: false, refusal: this._savedNotRefreshed(doc, reason, err) };
      }
      this._app.log.error(`[DocumentManager] Could not write ${filePath}: ${reason}`, err);
      return {
        ok: false,
        refusal: {
          reason: "write-failed",
          message: trans("Could not save file %s: %s", path.basename(filePath), reason),
        },
      };
    }

    this._countSavedWords(doc);

    this._app.log.info(`[DocumentManager] File ${filePath} saved.`);
    this._app.recentDocs.markEdited(filePath);
    if (reviewSave !== undefined) {
      try {
        await this._reviewApplication.completeSave(reviewSave, savedSha256);
      } catch (err) {
        // The document IS written; only the fence update was lost. The
        // sidecar still carries pendingSave, so reattachment settles it —
        // but this save did not complete, and must not report that it did.
        return { ok: false, refusal: this._persistenceRefusal(filePath, err) };
      }
    }
    this.broadcastEvent(DP_EVENTS.FILE_SAVED, { filePath });

    return { ok: true };
  }

  /** The id of the main window that has or last had the focus, if one is open. */
  private _firstMainWindowId(): string | undefined {
    const mainWindow = this._app.windows.getFirstMainWindow();
    return mainWindow === undefined ? undefined : this._app.windows.getMainWindowKey(mainWindow);
  }

  private _updateFocusLeaf(windowId: string, leafId: string): void {
    if (this._windows[windowId].findLeaf(leafId) === undefined) {
      return; // The leaf closed while the window told of its focus
    }
    this._lastEditor.windowId = windowId;
    this._lastEditor.leafId = leafId;
    this._broadcastTabs(DP_EVENTS.ACTIVE_FILE, {
      windowId,
      leafId,
      filePath: this.getActiveFile(leafId),
    });
  }

  // ==========================================================================
  // Agent API: documentId, focused-view, snapshot tokens, proposal submission
  //
  // ==========================================================================

  /**
   * The documentId of a path, when the path has one. An id lasts while the
   * application can name its path (_documentIdByPath).
   */
  public getDocumentId(filePath: string): string | undefined {
    return this._documentIdByPath.get(filePath);
  }

  /** The typed refusal every owner-facing annotation channel gives an unresolved path. */
  private _annotationDocumentNotFound(filePath: string): AnnotationFailure {
    return {
      ok: false,
      code: "DOCUMENT_NOT_FOUND",
      message: `No open document at ${filePath}.`,
    };
  }

  /**
   * The documentId a bulk owner mutation works on: the live document, or —
   * for a document no pane shows — a collaboration sidecar for that path,
   * which is the only annotation state a closed document has. Assigning an
   * id is cheap and stable, but it is also why this must not become the
   * general channel for an arbitrary path: it exists because the panel's
   * projection just read that sidecar through ensureDocumentId.
   */
  private async _documentIdForBulkOwnerMutation(filePath: string): Promise<string | undefined> {
    const live = this.getDocumentId(filePath);
    if (live !== undefined) {
      return live;
    }
    const sidecar = await this._reviewApplication.readSidecar(filePath);
    if (sidecar === undefined) {
      return undefined;
    }
    return this.ensureDocumentId(filePath);
  }

  /** Resolve the open annotations of one document, owner-actor hardcoded. */
  private async _resolveActedAnnotations(
    documentId: string,
    expectedAnnotationGeneration: number,
    scope: "acted" | "open",
  ): Promise<{ resolved: TextAnnotation[] } | AnnotationFailure> {
    const result = await this._reviewApplication.resolveActedAnnotations({
      documentId,
      actor: "owner",
      expectedAnnotationGeneration,
      scope,
    });
    if ("ok" in result) {
      return result;
    }
    return { resolved: result };
  }

  /** Delete every resolved annotation of one document, owner-actor hardcoded. */
  private async _deleteResolvedAnnotations(
    documentId: string,
    expectedAnnotationGeneration: number,
  ): Promise<{ deleted: TextAnnotation[] } | AnnotationFailure> {
    const result = await this._reviewApplication.deleteResolvedAnnotations({
      documentId,
      actor: "owner",
      expectedAnnotationGeneration,
    });
    if ("ok" in result) {
      return result;
    }
    return { deleted: result };
  }

  public ensureDocumentId(filePath: string): string {
    return this._assignDocumentId(filePath);
  }

  /**
   * Makes a refused save visible when main, not the editor, asked for it.
   *
   * The close-and-save prompts run here and abort the close on a refusal. The
   * gate deliberately no longer presents its own dialog (a blocking modal in
   * main is what made the original deadlock unrecoverable), and the renderer
   * only surfaces refusals for saves it requested itself — so without this the
   * prompt closes, the window stays open, and the reason is only in the log.
   *
   * `startedBy` is the window whose close or whose "save all" asked for the
   * save; a quit has none.
   */
  private _announceSaveRefusal(filePath: string, result: SaveFileResult, startedBy?: string): void {
    if (result.ok) {
      return;
    }
    this._app.log.warning(
      `[DocumentManager] Close aborted: ${filePath} could not be saved ` +
        `(${result.refusal.reason}): ${result.refusal.message}`,
    );
    const payload: SaveRefusedBroadcast = {
      filePath,
      refusal: result.refusal,
    };
    this._tellAbout(filePath, startedBy, SAVE_REFUSED_CHANNEL, payload);
  }

  /**
   * DETACH, not destroy: write the review through to its sidecar, then drop
   * the in-memory state. Closing a reviewed file is free — reopening the
   * file reattaches the review. Must run while the document is still in
   * `documents`: the export needs its working text. An invalidated review
   * is written through frozen, like any other.
   *
   * A failed write ABORTS the close. It throws, the review stays in memory,
   * the document stays open, and the sidecar keeps its previous valid state.
   * Catching the error and closing anyway is what turned an unwritable
   * sidecar into a silently destroyed review.
   */
  private async _detachCollaboration(documentId: string): Promise<void> {
    await this._reviewApplication.withDocumentLock(documentId, async () => {
      await this._reviewApplication.detachCollaboration(documentId);
    });
  }

  /**
   * The detach of a close. Resolves false when the state could not be
   * written: the close does not happen, the document stays loaded with its
   * state, and one window names the cause with one action (_tellAbout;
   * `startedBy` is the window of the close). That action is
   * closeWithoutReview, which runs `repeatClose` after it dropped the
   * state. No close is refused without it (#178).
   *
   * A reload from disk and a quit detach the same way: `action` says
   * which of the three the refusal stopped. A quit detaches only a document
   * that no pane shows, so its action leaves the review as its sidecar
   * last held it; the message says so.
   */
  private async _detachForClose(
    documentId: string,
    filePath: string,
    repeatClose: () => Promise<void>,
    action: RefusedAction = "close",
    startedBy?: string,
  ): Promise<boolean> {
    return await this._refuseUnlessDetached(
      this._detachCollaboration(documentId),
      documentId,
      filePath,
      repeatClose,
      action,
      startedBy,
    );
  }

  /** Waits for a detach, and tells the author when it failed (`_detachForClose`). */
  private async _refuseUnlessDetached(
    detach: Promise<void>,
    documentId: string,
    filePath: string,
    repeatClose: () => Promise<void>,
    action: RefusedAction,
    startedBy?: string,
  ): Promise<boolean> {
    return await detach.then(
      () => {
        this._refusedCloses.delete(documentId);
        return true;
      },
      (err: unknown) => {
        this._refusedCloses.set(documentId, { repeat: repeatClose, textDiscarded: false });
        this._announceRefusedClose(
          filePath,
          documentId,
          "review-not-persisted",
          REVIEW_NOT_SAVED[action],
          err,
          action,
          startedBy,
        );
        return false;
      },
    );
  }

  /**
   * The answer "discard" at a close prompt, for one document. Resolves
   * false when the discard failed: the collaboration state could not be
   * written, or the file could not be read. The close does not happen, the
   * document keeps its text and its state, and one window names the
   * cause with the action of _detachForClose. That action closes the
   * document with the text that the author discarded (#178). `action`
   * says whether the prompt was that of a close or that of a quit.
   */
  private async _discardForClose(
    document: Document,
    repeatClose: () => Promise<void>,
    action: "close" | "quit",
    startedBy?: string,
  ): Promise<boolean> {
    return await this._discardChanges(document).then(
      () => true,
      (err: unknown) => {
        this._refusedCloses.set(document.documentId, { repeat: repeatClose, textDiscarded: true });
        this._announceRefusedClose(
          document.filePath,
          document.documentId,
          "discard-failed",
          CHANGES_NOT_DISCARDED[action],
          err,
          action,
          startedBy,
        );
        return false;
      },
    );
  }

  /** Removes a document from the loaded set. */
  private _unload(document: Document): void {
    const index = this.documents.indexOf(document);
    if (index === -1) {
      throw new Error(`Document ${document.filePath} is not loaded`);
    }
    this.documents.splice(index, 1);
    this._refusedCloses.delete(document.documentId);
    if (this._diskStates.get(document.filePath) === "changed") {
      this._setDiskState(document.filePath, undefined); // The next load reads the file.
    }
    this.syncWatchedFilePaths();
    this._broadcastModifiedStates();
  }

  /**
   * The author's answer to a refused close: close without the state that
   * could not be written. The state in memory goes; the sidecar stays as
   * it was last written, so the next load of the document attaches that.
   * Resolves false when no close of this document is refused now.
   *
   * A document that no pane shows is unloaded: its buffer is the working
   * text of the review that goes. A document in a pane keeps its buffer,
   * and the repeated close asks about unsaved text as each close does.
   *
   * The buffer of a document whose review has an undecided proposal is the
   * working text of that review, in a pane too. The sidecar has that text,
   * because each change of such a document writes the sidecar first. The
   * buffer takes the text of the file, so the repeated close has no
   * proposal to offer for a save (#146).
   *
   * A document whose unsaved text the author discarded leaves every pane
   * and is unloaded: its buffer is the text that the author threw away,
   * and the discard that puts the text of the file back is what failed.
   */
  public async closeWithoutReview(documentId: string): Promise<boolean> {
    const refused = this._refusedCloses.get(documentId);
    if (refused === undefined) {
      return false;
    }
    this._refusedCloses.delete(documentId);
    const document = this.documents.find((doc) => doc.documentId === documentId);
    const heldUndecidedProposal = document !== undefined && this._holdsUndecidedProposal(document);
    await this._reviewApplication.withDocumentLock(documentId, async () => {
      this._reviewApplication.dropCollaboration(documentId, refused.textDiscarded);
    });
    if (document !== undefined) {
      if (heldUndecidedProposal) {
        this._applyWorkingTextToDocument(document.filePath, document.lastSavedContent);
        document.savedText = document.document;
        this._broadcastModifiedStates();
      }
      if (refused.textDiscarded) {
        this._closeTabsEverywhere(document.filePath);
      }
      if (this._pathsShownInPanes().has(document.filePath)) {
        this.broadcastCollaborationState(documentId);
      } else {
        this._unload(document);
      }
    }
    await refused.repeat();
    return true;
  }

  /**
   * The counts of the words and characters of a file, from the index of the
   * workspace service. A failure is logged; the statistics miss the change.
   */
  private async _countsOf(filePath: string): Promise<TextCounts | undefined> {
    if (!hasMarkdownExt(filePath)) {
      return undefined;
    }
    try {
      const file = await this._app.workspaceService.invoke("workspace-index", {
        command: "get-descriptor",
        payload: filePath,
      });
      return file.type === "file" && file.readError === undefined
        ? { words: file.wordCount, chars: file.charCount }
        : undefined;
    } catch (failure: unknown) {
      this._app.log.error(`[DocumentManager] Could not count the words of ${filePath}`, failure);
      return undefined;
    }
  }

  /** Adds the words that a save added to the statistics. */
  private _countSavedWords(doc: Document): void {
    const before = doc.savedCounts;
    const after = this._countsOf(doc.filePath);
    doc.savedCounts = after;
    Promise.all([before, after])
      .then(async ([old, saved]) => {
        if (old !== undefined && saved !== undefined) {
          await this._app.workspaceService.invoke("stats-provider", {
            command: "update-counts",
            payload: { words: saved.words - old.words, chars: saved.chars - old.chars },
          });
        }
      })
      .catch((failure: unknown) => {
        this._app.log.error("[DocumentManager] Could not count the saved words", failure);
      });
  }

  /**
   * The answer of a save that wrote the file and could not read it again. The
   * text is on disk, so the document is not modified.
   */
  private _savedNotRefreshed(doc: Document, reason: string, cause: unknown): SaveRefusal {
    this._app.log.error(
      `[DocumentManager] ${doc.filePath} was written, and its new state could not be read: ${reason}`,
      cause,
    );
    return {
      reason: "saved-not-refreshed",
      message: trans(
        "%s was saved, but the application could not read the file again: %s",
        path.basename(doc.filePath),
        reason,
      ),
    };
  }

  /** The refusal a save owes when the review could not be persisted. */
  private _persistenceRefusal(filePath: string, err: unknown): SaveRefusal {
    const message =
      "The review could not be saved, so the document was not saved: " +
      (err instanceof Error ? err.message : String(err));
    this._app.log.error(`[DocumentManager] Save refused for ${filePath}: ${message}`, err);
    return { reason: "review-not-persisted", message };
  }

  /**
   * A close, a reload or a quit that the provider refused. The window shows
   * this as it shows a refused save, with the document for which the author
   * can repeat the action without the state that stopped it
   * (closeWithoutReview).
   */
  private _announceRefusedClose(
    filePath: string,
    documentId: string,
    reason: SaveRefusalReason,
    what: RefusalMessage,
    err: unknown,
    action: RefusedAction,
    startedBy: string | undefined,
  ): void {
    const message = what(err instanceof Error ? err.message : String(err));
    this._app.log.error(`[DocumentManager] Close aborted for ${filePath}: ${message}`, err);
    const payload: SaveRefusedBroadcast = {
      filePath,
      refusal: { reason, message },
      refused: { documentId, action },
    };
    this._tellAbout(filePath, startedBy, SAVE_REFUSED_CHANNEL, payload);
  }

  /**
   * The user's "Don't save" answer, applied to one document. DESTROY, where
   * _detachCollaboration preserves: the bytes thrown away die everywhere this
   * provider captured them — the buffer, the in-memory review, and the
   * review's sidecar file.
   *
   * Every close prompt used to hand-roll this as
   * a cleared dirty flag plus _detachCollaboration, and both halves
   * reversed the decision. Silencing the dirty flag left the discarded text
   * in the buffer, where a pane in another window still showed it and the
   * next save would write it. Detaching wrote that same live text through to
   * the sidecar — and since a discard writes nothing to disk, the sidecar's
   * disk fence still matched the untouched file, so the next open verified
   * the fence, restored the working text, and put the discarded edit back
   * with no signal that anything had been resurrected.
   *
   * So: the buffer returns to its disk bytes through the same splice path a
   * review decision uses (every open pane follows). An already-saved review
   * is the one exception: when its disk fence still matches the file, the
   * later ordinary edit is discarded but the saved review remains in its
   * sidecar for the close/detach path. Any other review is closed and its
   * sidecar deleted. Only then is the document clean, because only then is
   * the claim true.
   *
   * The sidecar deletion is deliberately NOT wrapped in the error handling
   * _detachCollaboration uses: a discard whose file removal failed leaves those
   * bytes reattachable, and swallowing that would reinstate the defect. It
   * throws, and the close it was called from is refused (_discardForClose).
   */
  private async _discardChanges(doc: Document): Promise<void> {
    await this._reviewApplication.withDocumentLock(doc.documentId, async () => {
      await this._discardChangesLocked(doc);
    });
  }

  private async _discardChangesLocked(doc: Document): Promise<void> {
    if (!hasUnsavedText(doc)) {
      // Nothing was thrown away here, so nothing may be destroyed here: a
      // saved document's review is not the user's to lose at another
      // document's prompt.
      return;
    }
    const { text: diskContents, format } = await this._savedFileForDiscard(doc);
    await this._reviewApplication.discardCollaboration(doc.documentId, doc.filePath, diskContents);
    this._applyWorkingTextToDocument(doc.filePath, diskContents);
    doc.lastSavedContent = diskContents;
    doc.savedText = doc.document;
    this._setFormat(doc, format);
    if (this._diskStates.get(doc.filePath) === "changed") {
      this._setDiskState(doc.filePath, undefined); // The document took the file's text.
    }
    this._broadcastModifiedStates();
  }

  /**
   * The text and the format that a discard gives back: those of the file.
   * When another program
   * removed the file, the text that the application last read from it or
   * wrote to it. The fence of the sidecar is of that text, so a file that
   * comes back with it attaches the state of the discard (#210). Each other
   * read error refuses the discard.
   */
  private async _savedFileForDiscard(
    doc: Document,
  ): Promise<Pick<DocumentFile, "text" | "format">> {
    return await this._app.fsal.readDocument(doc.filePath).catch((err: unknown) => {
      if (!hasErrnoCode(err, "ENOENT", "ENOTDIR")) {
        throw err;
      }
      return { text: doc.lastSavedContent, format: doc.format };
    });
  }

  /**
   * A sidecar failure is never swallowed: it lands in the log for the
   * operator and on the store's event bus for the API (SSE), because the
   * mutation that triggered it already answered its caller.
   */
  private _surfaceReviewSidecarError(documentId: string, action: string, err: unknown): void {
    const message = `Could not ${action} review state for document ${documentId}.`;
    this._app.log.error(
      `[DocumentManager] Review sidecar ${action} failed for document ${documentId}`,
      err,
    );
    this.emitAgentEvent("review.sidecar-error", { documentId, message });
  }

  /**
   * Reattachment — the second half of detach, run when a document loads.
   * Find the sidecar by canonical path, settle any interrupted save, verify
   * the disk fence, then restore the buffer to the working text and the
   * review to its reference. A fence mismatch is external drift observed
   * across a gap in time instead of within a process: the review is frozen
   * and announced invalidated, and the file opens with the disk content.
   * The document's annotations survive that; their anchors become
   * `orphaned` and wait for the owner to reattach them. Text that the
   * author typed or accepted, and did not save, stays the text of the
   * document: the window is told that the file changed on disk or is gone,
   * as for an open document (`REMOTE_CHANGE_KEPT_CHANNEL`,
   * `FILE_REMOVED_KEPT_CHANNEL`).
   */
  private async _reattachCollaborationSidecar(doc: Document): Promise<void> {
    try {
      const restored = await this._reviewApplication.reattachCollaboration(
        doc.documentId,
        doc.filePath,
        doc.lastSavedContent,
      );
      if (restored === undefined) {
        return;
      }
      if (restored.workingText !== undefined) {
        this._applyWorkingTextToDocument(doc.filePath, restored.workingText);
      }
      if (restored.keptOverDisk && !existsSync(doc.filePath)) {
        this._setDiskState(doc.filePath, "removed");
        this._announceRemovedFileKept(doc.filePath);
      } else if (restored.keptOverDisk) {
        this._setDiskState(doc.filePath, "changed");
        const payload: RemoteChangeKeptBroadcast = {
          filePath: doc.filePath,
          unsavedChanges: true,
          frozenReview: restored.review !== undefined,
        };
        this._tellAbout(doc.filePath, undefined, REMOTE_CHANGE_KEPT_CHANNEL, payload);
      }
      // The session names the version of the text that its positions are in,
      // so it goes out after the buffer has its text.
      this.broadcastCollaborationState(doc.documentId);
    } catch (err) {
      // The document itself is fine — open it; the sidecar stays on disk as
      // it is and keeps failing loudly until it is dealt with.
      if (err instanceof CollaborationStateUnreadableError) {
        this._surfaceReviewSidecarError(doc.documentId, "read", err);
        // The window says so and offers to move the file aside.
        const payload: CollaborationFileUnreadableBroadcast = {
          filePath: doc.filePath,
          file: err.files[0].file,
          cause: err.message,
        };
        this._tellAbout(doc.filePath, undefined, COLLABORATION_FILE_UNREADABLE_CHANNEL, payload);
        return;
      }
      if (!isSqliteError(err)) {
        throw err;
      }
      // The state was read; the attach to the text of the file could not
      // write it. Nothing of it is in memory, and the next load attaches it
      // again. A move aside is a write too, so the window offers none.
      this._surfaceReviewSidecarError(doc.documentId, "write", err);
      const payload: CollaborationFileUnwritableBroadcast = {
        filePath: doc.filePath,
        cause: err.message,
      };
      this._tellAbout(doc.filePath, undefined, COLLABORATION_FILE_UNWRITABLE_CHANNEL, payload);
    }
  }

  /**
   * Get the file path for a documentId.
   */
  public getDocumentPath(documentId: string): string | undefined {
    return this._documentPathById.get(documentId);
  }

  public isDocumentOpen(documentPath: string): boolean {
    return this.documents.some(
      (document) => path.resolve(document.filePath) === path.resolve(documentPath),
    );
  }

  public readSupportedFile(filePath: string): Promise<string> {
    return this._app.fsal.loadAnySupportedFile(filePath);
  }

  /**
   * Assign a documentId for a newly loaded document.
   * Called internally during document loading.
   */
  private _assignDocumentId(filePath: string): string {
    const existing = this._documentIdByPath.get(filePath);
    if (existing !== undefined) {
      return existing;
    }
    const id = `doc-${randomUUID()}`;
    this._documentIdByPath.set(filePath, id);
    this._documentPathById.set(id, filePath);
    return id;
  }

  /** The path and its id name nothing from here on. */
  private _forgetDocumentId(filePath: string): void {
    this._removedHeldPaths.delete(filePath);
    const documentId = this._documentIdByPath.get(filePath);
    if (documentId === undefined) {
      return;
    }
    this._documentIdByPath.delete(filePath);
    this._documentPathById.delete(documentId);
  }

  /**
   * The id of the document at `oldPath` names `newPath` from here on. An
   * id that named `newPath` belonged to the file that the move replaced:
   * it names no path, and a refused close of that document has no object.
   */
  private _moveDocumentId(documentId: string, oldPath: string, newPath: string): void {
    const replacedId = this._documentIdByPath.get(newPath);
    if (replacedId !== undefined) {
      this._documentPathById.delete(replacedId);
      this._refusedCloses.delete(replacedId);
    }
    this._documentIdByPath.delete(oldPath);
    this._documentIdByPath.set(newPath, documentId);
    this._documentPathById.set(documentId, newPath);
  }

  /**
   * The view that has or last had the keyboard. Before a pane had it, and
   * after that pane closed, it is the first pane of the first main window, as
   * in the window itself (`recoverState` of the document tree store).
   */
  public getFocusedView():
    | {
        viewId: string;
        windowId: string;
        leafId: string;
        documentId: string | undefined;
      }
    | undefined {
    const { windowId: lastWindowId, leafId: lastLeafId } = this._lastEditor;
    const windowId =
      lastWindowId !== undefined && lastWindowId in this._windows
        ? lastWindowId
        : this._firstMainWindowId();
    if (windowId === undefined || !(windowId in this._windows)) {
      return undefined;
    }
    const tree = this._windows[windowId];
    const leaf =
      (lastLeafId === undefined ? undefined : tree.findLeaf(lastLeafId)) ?? tree.getAllLeafs()[0];
    const activePath = leaf === undefined ? undefined : this.getActiveFile(leaf.id);
    if (activePath === undefined) {
      return undefined;
    }
    return {
      viewId: `view-${windowId}-${leaf.id}`,
      windowId,
      leafId: leaf.id,
      documentId: this.getDocumentId(activePath),
    };
  }

  /**
   * Read the live buffer for a document.
   * Returns the current working text and its content hash — the hash a
   * proposal sends back as its baseline.
   */
  public readLiveBuffer(
    documentId: string,
    startLine?: number,
    endLine?: number,
  ):
    | {
        content: string;
        sha256: string;
        lineCount: number;
        truncated: boolean;
      }
    | undefined {
    const filePath = this.getDocumentPath(documentId);
    if (filePath === undefined) {
      return undefined;
    }
    const doc = this.documents.find((d) => d.filePath === filePath);
    if (doc === undefined) {
      return undefined;
    }
    const fullContent = doc.document.toString();
    const lines = fullContent.split("\n");
    const totalLines = lines.length;
    let content = fullContent;
    let truncated = false;
    if (startLine !== undefined && endLine !== undefined) {
      // CLI line ranges are one-based and inclusive
      const start = Math.max(0, startLine - 1);
      const end = Math.min(totalLines, endLine);
      content = lines.slice(start, end).join("\n");
      truncated = end < totalLines;
    }
    return {
      content,
      sha256: sha256Text(fullContent),
      lineCount: totalLines,
      truncated,
    };
  }

  /**
   * Submit an ordered claim sequence against a baseline content hash: applied
   * sequentially and atomically (all-or-nothing), one packet per claim.
   */
  public async submitProposal(
    documentId: string,
    baselineSha256: string,
    claims: ProposalClaim[],
    clientRequestId: string,
    expectedReviewGeneration: number,
  ): Promise<SubmittedProposal | ProposalRefusal> {
    return this._reviewApplication.submitProposal({
      documentId,
      baselineSha256,
      claims,
      clientRequestId,
      expectedReviewGeneration,
    });
  }

  public async retractProposal(
    packetId: string,
    precondition: ReviewMutationPrecondition,
  ): Promise<RetractProposalResponse | (ReviewFailure & { reviewId: string }) | ProposalNotFound> {
    return await this._reviewApplication.retractProposal(packetId, precondition);
  }

  /**
   * The owner comments on a stretch of the document. Not reachable from the
   * agent HTTP API — only the renderer's owner-facing IPC calls this with
   * `actor: 'owner'`.
   */
  public async createAnnotation(
    documentId: string,
    actor: AnnotationActor,
    from: number,
    to: number,
    instruction: string,
    expectedAnnotationGeneration: number,
    expectedDocumentVersion?: number,
  ): Promise<TextAnnotation | AnnotationFailure> {
    return this._reviewApplication.createAnnotation({
      documentId,
      actor,
      from,
      to,
      instruction,
      expectedAnnotationGeneration,
      expectedDocumentVersion,
    });
  }

  /**
   * One more turn of an annotation thread. The agent HTTP API exposes this
   * mutation and may mark its own reply as the acted disposition; owner
   * resolution, anchor and deletion lifecycle still route through the
   * owner-only transitions.
   */
  public async addAnnotationMessage(
    documentId: string,
    annotationId: string,
    actor: AnnotationActor,
    text: string,
    clientRequestId: string | undefined,
    expectedAnnotationGeneration: number,
    markActed?: boolean,
  ): Promise<AnnotationMessage | AnnotationFailure> {
    return this._reviewApplication.addAnnotationMessage({
      documentId,
      annotationId,
      actor,
      text,
      clientRequestId,
      markActed,
      expectedAnnotationGeneration,
    });
  }

  /** Owner-only lifecycle move (I3); not wired to any agent HTTP route. */
  public async resolveAnnotation(
    documentId: string,
    annotationId: string,
    actor: AnnotationActor,
    expectedAnnotationGeneration: number,
  ): Promise<TextAnnotation | AnnotationFailure> {
    return this._reviewApplication.resolveAnnotation({
      documentId,
      annotationId,
      actor,
      expectedAnnotationGeneration,
    });
  }

  /** Owner-only lifecycle move (I3); not wired to any agent HTTP route. */
  public async reopenAnnotation(
    documentId: string,
    annotationId: string,
    actor: AnnotationActor,
    expectedAnnotationGeneration: number,
  ): Promise<TextAnnotation | AnnotationFailure> {
    return this._reviewApplication.reopenAnnotation({
      documentId,
      annotationId,
      actor,
      expectedAnnotationGeneration,
    });
  }

  /** Owner-only lifecycle move (I3); not wired to any agent HTTP route. */
  public async reattachAnnotation(
    documentId: string,
    annotationId: string,
    actor: AnnotationActor,
    from: number,
    to: number,
    expectedAnnotationGeneration: number,
    expectedDocumentVersion?: number,
  ): Promise<TextAnnotation | AnnotationFailure> {
    return this._reviewApplication.reattachAnnotation({
      documentId,
      annotationId,
      actor,
      from,
      to,
      expectedAnnotationGeneration,
      expectedDocumentVersion,
    });
  }

  /** Owner-only lifecycle move (I3); not wired to any agent HTTP route. */
  public async deleteAnnotation(
    documentId: string,
    annotationId: string,
    actor: AnnotationActor,
    expectedAnnotationGeneration: number,
  ): Promise<TextAnnotation | AnnotationFailure> {
    return this._reviewApplication.deleteAnnotation({
      documentId,
      annotationId,
      actor,
      expectedAnnotationGeneration,
    });
  }

  /**
   * Get the review store for direct agent API method dispatch.
   */
  public get reviewStore(): CollaborationApplicationService["reviewStore"] {
    return this._reviewApplication.reviewStore;
  }

  /** Read-only review projections for transport providers. */
  public get reviewQueries(): ReviewQueryPort {
    return this._reviewApplication;
  }

  /** Read-only annotation projections for transport providers. */
  public get annotationQueries(): Pick<
    CollaborationApplicationService,
    "getAnnotations" | "listCollaborationSidecars"
  > {
    return this._reviewApplication;
  }

  /**
   * The version of an open document in the update protocol of the editor.
   * Undefined when the document is not open.
   */
  public readDocumentVersion(documentId: string): number | undefined {
    return this.documents.find((doc) => doc.documentId === documentId)?.currentVersion;
  }

  /**
   * The live working text of an open document, normalized — the text every
   * review read projection must be given. Undefined when the document is not
   * open, which is the caller's signal that only the sidecar can answer.
   */
  public readWorkingText(documentId: string): string | undefined {
    return this._workingTextOf(documentId);
  }

  /** The text of an open document as its edits change it. */
  public workingDocumentText(documentId: string): Text | undefined {
    return this.documents.find((doc) => doc.documentId === documentId)?.document;
  }

  /**
   * The status of a document's active review, against its live text. The one
   * place the working text is paired with the review for a status read, so
   * no caller can project a review against a text it does not have.
   */
  public reviewStatus(documentId: string): ReviewStatus | undefined {
    return this._reviewApplication.getStatus(documentId);
  }

  /**
   * Expose the loaded documents array for the agent API provider to enumerate
   * open documents.
   */
  public get loadedDocuments(): readonly Document[] {
    return this.documents;
  }

  /**
   * The present text of an open document, or undefined for a path that no
   * document is open for. The type of the document makes no difference: a
   * LaTeX file that is open has a buffer as a Markdown file has, and an edit
   * of its file behind that buffer would be overwritten by the next save. A workspace edit tells the open documents from the
   * closed files by it, and compares the hashes of the edit with it.
   *
   * @param   {string}  filePath  The document's path
   *
   * @return  {string|undefined}  The buffer text, if the document is open
   */
  public readBufferContent(filePath: string): string | undefined {
    const doc = this.documents.find((d) => d.filePath === filePath);
    return doc?.document.toString();
  }

  /**
   * Changes the working text in the sidecar of a document that is not
   * loaded, with the anchors of its review and its annotations. The startup
   * recovery of an interrupted workspace edit calls it, before a document
   * loads.
   *
   * @param   {string}    documentPath  The document
   * @param   {Function}  restore       The changes for the stored working text
   *
   * @return  {Promise<boolean>}        Whether the sidecar changed
   */
  public async restoreStoredWorkingText(
    documentPath: string,
    restore: (workingText: string) => ChangeSet,
  ): Promise<boolean> {
    return await this._reviewApplication.restoreStoredWorkingText(
      this.ensureDocumentId(documentPath),
      documentPath,
      restore,
    );
  }

  /**
   * Apply a workspace edit to every open document named by the
   * transaction set. The document manager is the central collab authority:
   * it prepares every ChangeSet before mutating any document, records one
   * serialized authority update per touched document, then broadcasts the
   * updates for every renderer pane to pull. The review and the annotations
   * of a document follow the edit, and their stored state holds it.
   *
   * Resolving the returned promise is the application acknowledgement used
   * by ReferenceProvider. No rename success or undo record may be exposed
   * before this method has updated every named authority buffer.
   *
   * @param   {WorkspaceTextEdit[]}  edits   Open-document workspace edits
   * @param   {SharedWorkspaceEdit}       shared  The step that the edits are in the undo history
   *                                         of each of its documents, also of one without
   *                                         an edit of its own
   *
   * @return  {Promise<string[]>}            Acknowledged document paths
   */
  public async applyWorkspaceTextEdits(
    edits: WorkspaceTextEdit[],
    shared?: SharedWorkspaceEdit,
  ): Promise<string[]> {
    const editsByDocument = new Map<string, WorkspaceTextEdit[]>(
      shared?.documentPaths.map((documentPath) => [documentPath, []]),
    );
    for (const edit of edits) {
      const documentEdits = editsByDocument.get(edit.documentPath);
      if (documentEdits === undefined) {
        editsByDocument.set(edit.documentPath, [edit]);
      } else {
        documentEdits.push(edit);
      }
    }

    // Every ChangeSet is made, and with that checked against its document,
    // before a buffer changes.
    const prepared: Array<{
      document: Document;
      filePath: string;
      source: Text;
      changes: ChangeSet;
    }> = [];
    for (const [filePath, documentEdits] of editsByDocument) {
      const document = this.documents.find((candidate) => candidate.filePath === filePath);
      assert(
        document !== undefined,
        `[DocumentManager] Workspace edit names unopened document ${filePath}`,
      );
      const changes = ChangeSet.of(
        documentEdits.map((edit) => ({
          from: edit.range.from,
          to: edit.range.to,
          insert: edit.insert,
        })),
        document.document.length,
      );
      prepared.push({ document, filePath, source: document.document, changes });
    }

    // Each document changes as it does for an update of an editor: under its
    // lock and through the collaboration service, which stores the change of
    // a document with a review or annotations before the buffer changes.
    // A document that fails leaves the earlier ones changed and rejects; the
    // workspace-edit transaction then restores them.
    for (const { document, filePath, source, changes } of prepared) {
      const documentId = this.ensureDocumentId(filePath);
      await this._reviewApplication.withDocumentLock(documentId, async () => {
        assert(
          this.documents.includes(document) && document.document === source,
          `[DocumentManager] ${filePath} changed during the workspace edit`,
        );
        const nextText = changes.apply(source);
        this._reviewApplication.applyWorkingTextEditLocked(documentId, [changes], () => {
          document.document = nextText;
          document.currentVersion += 1;
          document.updates.push({
            changes: serializeChangeSet(changes),
            clientID: "reference-rename",
            ...(shared === undefined ? {} : { step: shared.step }),
          });
          while (document.updates.length > MAX_VERSION_HISTORY) {
            document.updates.shift();
            document.minimumVersion += 1;
          }
          this._broadcastTextChange(filePath);
        });
      });
    }

    return prepared.map((transaction) => transaction.filePath);
  }

  /**
   * The DocumentCollaborationSession every renderer pane and the
   * annotations panel read, built by the one pure constructor of that shape
   * (review-diff-store.ts's collaborationSessionFor) so a spec can prove the
   * same merge production broadcasts. `undefined` only when the document
   * itself is not open — annotations and review are each a real
   * empty/absent answer on their own, never a reason to skip the broadcast.
   */
  private _collaborationSessionFor(
    documentId: string,
    filePath: string,
  ): DocumentCollaborationSession | undefined {
    const document = this.documents.find((candidate) => candidate.filePath === filePath);
    if (document === undefined) {
      return undefined;
    }
    return collaborationSessionFor({
      documentId,
      documentPath: filePath,
      documentVersion: document.currentVersion,
      text: document.document,
      review: this._reviewApplication.getReview(documentId),
      annotations: this._reviewApplication.getAnnotations(documentId),
    });
  }

  /**
   * Workspace-wide collaboration projection for the annotations panel.
   *
   * Open documents use the same live session every editor pane receives.
   * Closed documents are projected from their validated collaboration
   * sidecars into that exact same renderer shape. The renderer never reads
   * sidecars directly and never has to know whether a document is open.
   *
   * An open document counts when it is in a workspace. A closed one counts
   * when the workspace index lists it, so a filter of the file manager also
   * applies here. With `documentPath`, only that document counts.
   *
   * A sidecar that cannot be read hides no other document: the listing
   * names the file, and the document of the file when the index lists it.
   *
   * Any other sidecar is the state of a document that the workspaces do not
   * list. The listing names it when its document has no file
   * (_stateOfNoDocument).
   */
  private async _workspaceCollaborationSessions(
    documentPath?: string,
  ): Promise<WorkspaceCollaborationListing> {
    const roots = this._app.config.get().app;
    const sessions: DocumentCollaborationSession[] = [];
    const livePaths = new Set<string>();

    // Read live authority state first. No document id is allocated merely
    // because a workspace contains a file with no collaboration state.
    for (const { filePath } of this.documents) {
      const counts =
        documentPath === undefined
          ? isWorkspaceDocument(filePath, roots)
          : filePath === documentPath;
      const documentId = this.getDocumentId(filePath);
      if (!counts || documentId === undefined) {
        continue;
      }
      const live = this._collaborationSessionFor(documentId, filePath);
      if (live !== undefined) {
        sessions.push(live);
        livePaths.add(filePath);
      }
    }

    // Enumerate the small set of sidecars once, then ask the index which of
    // their documents it lists. This avoids one failed filesystem lookup per
    // ordinary file.
    const { records: sidecars, unreadable } =
      await this._reviewApplication.collaborationInventory();
    const wanted = new Set(
      documentPath === undefined
        ? await this._app.workspaceService.invoke("workspace-index", {
            command: "filter-listed-files",
            payload: sidecars.map((sidecar) => sidecar.documentPath),
          })
        : [documentPath],
    );
    const unlisted: string[] = [];
    const unsaved: string[] = [];
    for (const sidecar of sidecars) {
      if (livePaths.has(sidecar.documentPath)) {
        continue;
      }
      if (!wanted.has(sidecar.documentPath)) {
        unlisted.push(sidecar.documentPath);
        continue;
      }
      const documentId = this.ensureDocumentId(sidecar.documentPath);
      sessions.push(
        collaborationSessionFor({
          documentId,
          documentPath: sidecar.documentPath,
          documentVersion: null,
          text: Text.of(sidecar.workingText.split("\n")),
          review: sidecar.review === null ? undefined : reviewFromSidecar(documentId, sidecar),
          annotations: sidecar.annotations,
        }),
      );
      // The fence of a sidecar is the hash of the file when the sidecar
      // was written; a working text with another hash is in no file.
      if (sidecar.review !== null && sha256Text(sidecar.workingText) !== sidecar.diskFenceSha256) {
        unsaved.push(sidecar.documentPath);
      }
    }
    return {
      sessions,
      unreadable: await this._documentsOfUnreadableFiles(unreadable),
      ownerless: await this._stateOfNoDocument(unlisted),
      unsaved,
    };
  }

  /**
   * Of the given document paths, each of which has stored state, the ones
   * where the application reaches no file: the author deleted the document,
   * or a move of the document could not carry the state to its new path.
   *
   * Only a path in an open workspace that is there counts. The file of a
   * workspace on a volume that is not mounted is not a deleted document,
   * and the application knows nothing of a file outside every workspace. A
   * document that is loaded keeps its state for as long as it is loaded.
   */
  private async _stateOfNoDocument(documentPaths: readonly string[]): Promise<string[]> {
    const { openWorkspaces } = this._app.config.get().app;
    const loaded = new Set(this.documents.map((document) => document.filePath));
    const rootIsThere = new Map<string, boolean>();
    const ownerless: string[] = [];
    for (const documentPath of documentPaths) {
      const root = innermostRoot(documentPath, openWorkspaces);
      if (root === undefined || loaded.has(documentPath)) {
        continue;
      }
      if (!rootIsThere.has(root)) {
        rootIsThere.set(root, await this._app.fsal.testAccess(root, FSConstants.F_OK));
      }
      if (
        rootIsThere.get(root) === true &&
        !(await this._app.fsal.testAccess(documentPath, FSConstants.F_OK))
      ) {
        ownerless.push(documentPath);
      }
    }
    return ownerless;
  }

  /**
   * The name of a legacy file is a hash of the path of its document, so the
   * document of an unreadable file is known only among the listed files. They
   * are read, and their hashes computed, only when a file is unreadable.
   */
  private async _documentsOfUnreadableFiles(
    unreadable: ReadonlyArray<{ file: string; cause: string }>,
  ): Promise<UnreadableCollaborationFile[]> {
    if (unreadable.length === 0) {
      return [];
    }
    const listed = await this._app.workspaceService.invoke("workspace-index", {
      command: "list-files",
      payload: {},
    });
    const documentOfFile = new Map(
      listed.map(({ path: filePath }) => [
        this._reviewApplication.legacySidecarFileOf(filePath),
        filePath,
      ]),
    );
    return unreadable.map((entry) => ({ ...entry, documentPath: documentOfFile.get(entry.file) }));
  }

  /**
   * Replace the live document text through the authority's own prepare/commit
   * pair. Used by the lifecycle paths that own their own persistence —
   * discard and reattach — where the text is not a review decision's output.
   */
  private _applyWorkingTextToDocument(filePath: string, workingText: string): void {
    const documentId = this.getDocumentId(filePath);
    if (documentId === undefined) {
      return;
    }
    this.commitWorkingTextReplacement(this.prepareWorkingTextReplacement(documentId, workingText));
  }
}
