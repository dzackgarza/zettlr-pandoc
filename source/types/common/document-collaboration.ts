/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Document collaboration renderer snapshot
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The one shape every renderer pane and the annotations
 *                  panel read collaboration state from. It carries both
 *                  halves of a document's collaboration state — its
 *                  annotations and its review, if one is active — because a
 *                  pane that read them from two separate broadcasts could
 *                  observe one half updated and the other still stale.
 *
 *                  It carries no document text. A window has the text of
 *                  each document that it shows through the update protocol
 *                  of the editor, so a snapshot names the version of the
 *                  text that its positions are in, and the editor maps them
 *                  through the updates since. A snapshot is sent when a
 *                  record changes, and an edit of the text moves the records
 *                  in each window by itself.
 *
 *                  This is the ONLY collaboration shape a renderer surface
 *                  may read: it is broadcast on DP_EVENTS.DOCUMENT_COLLABORATION
 *                  and cached in the document-collaboration Pinia store, and
 *                  nothing downstream of that store may go around it to read
 *                  the sidecar directly.
 *
 * END HEADER
 */

import type { AnnotationSet } from "@dzack/pandoc-editor/types/annotation-domain";
import type { ReviewDiffSession } from "@dzack/pandoc-editor/types/review-diff";

/** The lines of an annotation, for a list that has not the text. */
export interface AnnotationLines {
  /** The line (from 1) on which the annotated text starts. */
  from: number;
  /** The line on which it ends. */
  to: number;
}

/** The annotations of a document at one version of its text. */
export interface PlacedAnnotationSet extends AnnotationSet {
  /** The version of the text that the anchors are in, null for a closed document. */
  documentVersion: number | null;
  /** The lines of each annotation that has a place in the text, by annotation id. */
  lines: Record<string, AnnotationLines>;
}

export interface DocumentCollaborationSession {
  documentId: string;
  documentPath: string;
  /**
   * The version of the document in the update protocol of the editor that
   * every position of this snapshot is in. Null for a closed document, whose
   * positions are in its stored text.
   */
  documentVersion: number | null;
  /** Never absent: an annotation-only document reports an empty set. */
  annotations: PlacedAnnotationSet;
  /** Absent when the document carries no active review. */
  review: ReviewDiffSession | undefined;
}

/**
 * A file of collaboration state that this version of the application cannot
 * read: a later version wrote it, or it is damaged. The file stays where it
 * is until the author moves it aside.
 */
export interface UnreadableCollaborationFile {
  /** The absolute path of the file in the application data. */
  file: string;
  /** Why the file could not be read. */
  cause: string;
  /** The document that the file belongs to, when the listing names it. */
  documentPath: string | undefined;
}

/** The collaboration state of the documents of a workspace. */
export interface WorkspaceCollaborationListing {
  sessions: DocumentCollaborationSession[];
  /** The files that could not be read. Their state is in no session. */
  unreadable: UnreadableCollaborationFile[];
  /**
   * The paths in the open workspaces that have stored state and no file: the
   * author deleted the document, or a move of the document could not carry
   * the state. The state is in no session, and stays until the author sets
   * it aside.
   */
  ownerless: string[];
  /**
   * The closed documents of the sessions whose working text is in no file:
   * text that the author accepted from a review and did not save. The
   * document holds it until the author opens it and saves it or takes the
   * file.
   */
  unsaved: string[];
}

/**
 * Broadcast on COLLABORATION_FILE_UNREADABLE_CHANNEL when a document opened
 * without its annotations and its review, because their file could not be
 * read. The window offers to move the file aside.
 */
export type CollaborationFileUnreadableBroadcast = {
  filePath: string;
  file: string;
  cause: string;
};

export const COLLABORATION_FILE_UNREADABLE_CHANNEL = "collaboration-sidecar-unreadable";

/**
 * Broadcast on COLLABORATION_FILE_UNWRITABLE_CHANNEL when a document opened
 * without its annotations and its review, because the attach of their file
 * to the text of the document could not write the file. The file keeps its
 * bytes, and the next load of the document attaches it again.
 */
export type CollaborationFileUnwritableBroadcast = {
  filePath: string;
  cause: string;
};

export const COLLABORATION_FILE_UNWRITABLE_CHANNEL = "collaboration-sidecar-unwritable";

/**
 * Broadcast on BACKUP_FAILED_CHANNEL when the unsaved text of a document
 * could not be backed up. The document keeps the text, and the next edit
 * starts the backup again; only the first of a row of failures is sent.
 */
export type BackupFailedBroadcast = {
  filePath: string;
  cause: string;
};

export const BACKUP_FAILED_CHANNEL = "backup-failed";
