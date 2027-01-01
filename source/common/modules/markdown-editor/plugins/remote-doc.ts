/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Remote Document
 * CVM-Role:        Utility
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This module defines a set of functions required by the
 *                  editor to retrieve, update, and sync with the document
 *                  provider.
 *
 * END HEADER
 */

import {
  collab,
  getSyncedVersion,
  receiveUpdates,
  sendableUpdates,
  type Update,
} from "@codemirror/collab";
import { type EditorState, type Extension, StateEffect, type Transaction } from "@codemirror/state";
import { trans } from "@common/i18n-renderer";
import { reportError } from "@common/util/error-reporting";
import {
  deserializeUpdate,
  serializeUpdate,
  workspaceEditEffect,
} from "@common/util/serialize-change-set";
import showToast from "@common/util/show-toast";
import type { EditorEdits, SerializedUpdate } from "@dts/common/documents";
import { pathBasename } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { confirmedChangesEffect, confirmedChangesField } from "./document-version";
import type { EditorDocument } from "./editor-document";
import {
  announceShownDocument,
  announceUpdate,
  connectedEditors,
  placedRecordsField,
} from "./shown-documents";

export type PullUpdateCallback = (
  filePath: string,
  version: number,
) => Promise<SerializedUpdate[] | false>;
export type PushUpdateCallback = (edits: EditorEdits) => Promise<boolean>;

/**
 * NOTE: The caller MUST listen for this state effect. If this effect is being
 * emitted, the document is irrepairably out of sync with the document authority
 * and the entire state must be reinitialized.
 */
export const reloadStateEffect = StateEffect.define<boolean>();

/**
 * The edits of an editor that the authority has not confirmed to it. A push
 * sends them, and so does each request to main that acts on the text the
 * author sees. The authority takes the updates that it does not have yet, so a
 * request needs no answer to a push that is under way.
 */
export function unconfirmedEdits(state: EditorState, filePath: string): EditorEdits {
  return {
    filePath,
    version: getSyncedVersion(state),
    updates: sendableUpdates(state).map(serializeUpdate),
  };
}

/**
 * The unconfirmed edits of the editors of this window: of each editor, or of
 * those that hold the document at `filePath`. A command on the text of open
 * documents that no one editor sends (save all, close, print) holds them.
 */
export function windowEdits(filePath?: string): EditorEdits[] {
  return [...connectedEditors]
    .filter(([_document, shown]) => filePath === undefined || shown === filePath)
    .map(([document, shown]) => unconfirmedEdits(document.state, shown))
    .filter(({ updates }) => updates.length > 0);
}

/**
 * The transactions that take updates of the authority. An update that is a
 * part of an edit of several documents has a transaction of its own, because
 * it is a step of the history.
 */
function received(state: EditorState, updates: readonly Update[]): Transaction[] {
  const groups: Update[][] = [];
  let joins = false;
  for (const update of updates) {
    const shared = update.effects !== undefined;
    if (joins && !shared) {
      groups.at(-1)?.push(update);
    } else {
      groups.push([update]);
    }
    joins = !shared;
  }
  const transactions: Transaction[] = [];
  for (const group of groups) {
    const confirming = (transactions.at(-1)?.state ?? state).update({
      effects: confirmedChangesEffect.of(group.map(({ changes }) => changes.desc)),
    });
    transactions.push(confirming, receiveUpdates(confirming.state, group));
  }
  return transactions;
}

/** The time between an answered push and the push of the updates made since. */
const NEXT_PUSH_DELAY = 100;
/** The time between a rejected push and the next push of the same updates. */
const REJECTED_PUSH_DELAY = 1000;

/**
 * What the state of a connected document holds for its connection: the count of
 * the updates that the authority has and does not have yet, and the records
 * and versions that follow them.
 *
 * @param  {number}  startVersion  The version at which the authority gave the text
 */
export function documentAuthority(startVersion: number): Extension {
  return [
    collab({
      startVersion,
      sharedEffects: ({ effects }) => effects.filter((effect) => effect.is(workspaceEditEffect)),
    }),
    confirmedChangesField,
    placedRecordsField,
  ];
}

/**
 * The connection of one open document to the central document authority. It
 * lasts as long as the document has this state: from the load to the reload or
 * the close, also while the pane shows another document. The state needs
 * the extension `documentAuthority`.
 */
export class DocumentConnection {
  private isCurrentlyPushing = false;
  private closed = false;
  /** The one scheduled push. An update pushes at once and leaves it. */
  private scheduledPush: ReturnType<typeof setTimeout> | undefined;
  /**
   * Whether the author saw a rejection since the last accepted push. The
   * message of a rejection names the temporary file of that write, so two
   * rejections of one cause have different messages.
   */
  private rejectionShown = false;

  /**
   * @param   {EditorDocument}      document      The open document
   * @param   {string}              filePath      The path of the document
   * @param   {PullUpdateCallback}  pullUpdates   Requests new updates from the
   *                                              document authority
   * @param   {PushUpdateCallback}  pushUpdates   Sends updates to the document
   *                                              authority
   */
  constructor(
    private readonly document: EditorDocument,
    readonly filePath: string,
    private readonly pullUpdates: PullUpdateCallback,
    private readonly pushUpdates: PushUpdateCallback,
  ) {
    connectedEditors.set(document, filePath);

    // Immediately enter a loop to pull updates to the document. The pull
    // method will create a Promise that links this document over the IPC or
    // websocket bridge until there are any updates available.
    this.pull().catch((err) => {
      reportError(`Pulling updates failed: ${String(err.message)}`, err);
    });
  }

  /** The edits of the document that the authority has not confirmed. */
  private unconfirmedEdits(): EditorEdits {
    return unconfirmedEdits(this.document.state, this.filePath);
  }

  /** The document has a new state: sends what it adds to the authority. */
  stateChanged(startState: EditorState): void {
    const { state } = this.document;
    if (
      startState.doc !== state.doc ||
      // An update without a change is a part of an edit of several documents.
      sendableUpdates(state).length > sendableUpdates(startState).length
    ) {
      this.sendChanges();
    }
    announceUpdate(this.filePath, startState, state);
  }

  private sendChanges(): void {
    this.push().catch((err) => {
      reportError(`Pushing updates failed: ${String(err.message)}`, err);
    });
  }

  // The loop is the push loop of the CodeMirror collaboration example
  // (https://codemirror.net/examples/collab/): one push at a time, and
  // another push after each answer while updates are unsent. The authority
  // of this application can reject a push (the review of the document could
  // not be written). The updates stay unsent then, and the loop sends them
  // again until the authority takes them.
  private async push(): Promise<void> {
    if (this.isCurrentlyPushing || this.closed) {
      return; // Another push is going on, or the document is gone
    }

    if (sendableUpdates(this.document.state).length === 0) {
      return; // No updates available
    }

    this.isCurrentlyPushing = true;
    const delay = await this.pushUpdates(this.unconfirmedEdits()).then(
      () => {
        this.rejectionShown = false;
        return NEXT_PUSH_DELAY;
      },
      (err: Error) => {
        this.showRejection(err);
        return REJECTED_PUSH_DELAY;
      },
    );

    // Allow another push, if new updates have amassed during the push
    this.isCurrentlyPushing = false;
    this.schedulePush(delay);
  }

  /** Tells the author one time why the document does not take the text. */
  private showRejection(err: Error): void {
    if (this.closed || this.rejectionShown) {
      return;
    }
    this.rejectionShown = true;
    reportError(`Pushing updates failed: ${err.message}`, err);
    showToast(
      trans(
        "The document did not take the changes to %s. The editor sends them again until it does. Cause: %s",
        pathBasename(this.filePath),
        err.message,
      ),
      "error",
    );
  }

  private schedulePush(delay: number): void {
    if (this.closed || this.scheduledPush !== undefined) {
      return;
    }
    this.scheduledPush = setTimeout(() => {
      this.scheduledPush = undefined;
      this.sendChanges();
    }, delay);
  }

  private async pull(): Promise<void> {
    if (this.closed) {
      return; // Do not attempt a new pull
    }

    const version = getSyncedVersion(this.document.state);
    const updates = await this.pullUpdates(this.filePath, version);
    // Hours may have passed. The document can be closed, or loaded again with
    // a connection of its own.
    if (this.closed) {
      return;
    }

    if (updates === false) {
      // By returning `false`, the authority told us that we've lost
      // synchronization and there is no way to re-synchronize in this method.
      // The owner of the document takes the effect and loads the document
      // again, with a new connection.
      this.document.dispatch({ effects: reloadStateEffect.of(true) });
      return;
    }

    try {
      this.document.dispatch(received(this.document.state, updates.map(deserializeUpdate)));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      reportError(`Pulling updates for failed (retrying): ${message}`, err);
    }

    // Whether there was an error or not, schedule another pull
    this.pull().catch((err) => {
      reportError(`Pulling updates failed: ${String(err.message)}`, err);
    });
  }

  /**
   * Ends the connection. The document still has the state that it was
   * connected with: no later push sends the updates of that state, so they go
   * now.
   */
  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    clearTimeout(this.scheduledPush);
    connectedEditors.delete(this.document);
    const lastEdits = this.unconfirmedEdits();
    (lastEdits.updates.length > 0 ? this.pushUpdates(lastEdits) : Promise.resolve(true))
      .catch((err: Error) => {
        reportError(`Pushing the last updates of ${this.filePath} failed: ${err.message}`, err);
      })
      .finally(() => announceShownDocument(this.filePath));
  }
}
