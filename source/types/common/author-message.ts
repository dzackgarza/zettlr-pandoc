/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        AuthorMessage
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A message of the main process to the author. The window
 *                  shows it beside the text (`show-toast.ts`) and keeps it in
 *                  the notification center; it never takes the keyboard.
 *
 * END HEADER
 */

/** The channel on which the main process sends a message to a window. */
export const AUTHOR_MESSAGE_CHANNEL = "author-message";

/** The main process takes a message away that no longer holds; the channel has its id. */
export const AUTHOR_MESSAGE_WITHDRAWN_CHANNEL = "author-message-withdrawn";

/** The window listens to `AUTHOR_MESSAGE_CHANNEL` from now on. */
export const AUTHOR_MESSAGES_READY_CHANNEL = "author-messages-ready";

/** The author pressed a button of a message, or dismissed it. */
export const AUTHOR_MESSAGE_ANSWER_CHANNEL = "author-message-answer";

/** An error in a document of the author, and its line there when that is known. */
export interface DocumentError {
  text: string;
  place?: { path: string; line: number };
}

/** `tag` and `requireInteraction` mean what they do in the Notifications API of the web. */
export interface AuthorMessage {
  kind: "info" | "error";
  title: string;
  message: string;
  /** What is wrong in the documents: a click on the place of an error goes there. */
  errors?: DocumentError[];
  /** What the author can read and copy for the cause: the errors of TeX, a list of files. */
  details?: string;
  /** The labels of the buttons. */
  actions: string[];
  /** What the message is about: `WindowProvider.withdrawMessage` takes it away by this. */
  tag?: string;
  /** Whether the message stays beside the text until the author closes it. */
  requireInteraction?: boolean;
}

export interface AuthorMessageBroadcast extends AuthorMessage {
  id: number;
  /** False in the main window when the author gets the message in another window. */
  toast: boolean;
}

export interface AuthorMessageAnswer {
  id: number;
  /** The position of the button; undefined for a message that the author dismissed. */
  action: number | undefined;
}
