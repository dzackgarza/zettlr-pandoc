/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        AuthorMessages
 * CVM-Role:        Utility Class
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The messages of the main process to the author, as
 *                  `window.showErrorMessage(message, ...items)` of VS Code
 *                  has them: a message waits beside the text, takes no
 *                  keyboard, and answers with the button that the author
 *                  presses, or with nothing when the author dismisses it.
 *
 *                  A main window keeps each message in its notification
 *                  center, so each message goes to the main window that the
 *                  author used last. A main window that loads, for the first
 *                  time or again, gets the messages when it listens. When
 *                  the author is in another window of the application, such
 *                  as the preferences, that window shows the message, and the
 *                  main window only keeps it.
 *
 * END HEADER
 */

import { sendIPCMessage } from "@common/util/broadcast-ipc-message";
import {
  AUTHOR_MESSAGE_ANSWER_CHANNEL,
  AUTHOR_MESSAGE_CHANNEL,
  AUTHOR_MESSAGE_WITHDRAWN_CHANNEL,
  AUTHOR_MESSAGES_READY_CHANNEL,
  type AuthorMessage,
} from "@dts/common/author-message";
import type { WebContents } from "electron";
import { onSendChannel } from "source/app/util/handle-ipc-channel";

interface Waiting {
  id: number;
  message: AuthorMessage;
  answer: (action: string | undefined) => void;
  /** The main window that has the message; undefined while none has it. */
  keeper: WebContents | undefined;
}

export interface MessageWindows {
  /** The main windows, the one that the author used last first */
  main: () => WebContents[];
  /** The window of the application that has the keyboard */
  focused: () => WebContents | undefined;
}

export class AuthorMessages {
  /** The windows that listen to the channel. */
  private readonly _listening = new Set<WebContents>();
  /** The windows whose end this object hears about. */
  private readonly _watched = new WeakSet<WebContents>();
  /** The messages that the author has not answered or dismissed. */
  private _waiting: Waiting[] = [];
  private _nextId = 1;

  constructor(private readonly _windows: MessageWindows) {
    onSendChannel(AUTHOR_MESSAGES_READY_CHANNEL, ({ sender }) => {
      this._gone(sender); // A window that loads again has lost what it showed
      if (!this._watched.has(sender)) {
        this._watched.add(sender);
        const gone = (): void => {
          this._gone(sender);
        };
        sender.once("destroyed", gone);
        sender.on("render-process-gone", gone);
      }
      this._listening.add(sender);
      this._deliver();
    });
    onSendChannel(AUTHOR_MESSAGE_ANSWER_CHANNEL, ({ sender }, { id, action }) => {
      const waiting = this._waiting.find(
        (candidate) => candidate.id === id && candidate.keeper === sender,
      );
      if (waiting !== undefined) {
        this._waiting = this._waiting.filter((other) => other !== waiting);
        waiting.answer(action === undefined ? undefined : waiting.message.actions[action]);
      }
    });
  }

  /**
   * Shows a message.
   *
   * @param   {AuthorMessage}  message    The message
   * @param   {AbortSignal}    withdrawn  Takes the message away, as a dismissed one
   *
   * @return  {Promise<string|undefined>}  The button that the author pressed;
   *                                       undefined for a message that the
   *                                       author dismissed
   */
  async show(message: AuthorMessage, withdrawn?: AbortSignal): Promise<string | undefined> {
    return await new Promise((answer) => {
      const waiting: Waiting = { id: this._nextId++, message, answer, keeper: undefined };
      this._waiting.push(waiting);
      this._deliver();
      withdrawn?.addEventListener("abort", () => this._withdraw(waiting));
    });
  }

  /** Takes the messages about something away, as dismissed ones. */
  withdraw(tag: string): void {
    for (const waiting of this._waiting.filter(({ message }) => message.tag === tag)) {
      this._withdraw(waiting);
    }
  }

  private _withdraw(waiting: Waiting): void {
    if (this._waiting.includes(waiting)) {
      this._waiting = this._waiting.filter((other) => other !== waiting);
      for (const window of this._listening) {
        sendIPCMessage(window, AUTHOR_MESSAGE_WITHDRAWN_CHANNEL, waiting.id);
      }
      waiting.answer(undefined);
    }
  }

  private _deliver(): void {
    const main = this._windows.main().find((window) => this._listening.has(window));
    if (main === undefined) {
      return;
    }
    const focused = this._windows.focused();
    const elsewhere =
      focused !== undefined && focused !== main && this._listening.has(focused)
        ? focused
        : undefined;
    for (const waiting of this._waiting.filter(({ keeper }) => keeper === undefined)) {
      const { id, message } = waiting;
      waiting.keeper = main;
      sendIPCMessage(main, AUTHOR_MESSAGE_CHANNEL, {
        ...message,
        id,
        // Only the main window has the buttons, so it shows them when the
        // author comes back to it.
        toast: elsewhere === undefined || message.actions.length > 0,
      });
      if (elsewhere !== undefined) {
        sendIPCMessage(elsewhere, AUTHOR_MESSAGE_CHANNEL, {
          ...message,
          actions: [],
          id,
          toast: true,
        });
      }
    }
  }

  /** The messages of a window that is gone go to the next one that listens. */
  private _gone(window: WebContents): void {
    this._listening.delete(window);
    for (const waiting of this._waiting) {
      if (waiting.keeper === window) {
        waiting.keeper = undefined;
      }
    }
    this._deliver();
  }
}
