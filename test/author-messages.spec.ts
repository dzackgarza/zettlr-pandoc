/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Specs of the messages to the author
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Each message of the main process reaches the main window
 *                  that the author used last, once, also a window that loads
 *                  later or again, and answers with the button that the
 *                  author pressed.
 *
 * END HEADER
 */

import {
  AUTHOR_MESSAGE_ANSWER_CHANNEL,
  AUTHOR_MESSAGE_CHANNEL,
  AUTHOR_MESSAGE_WITHDRAWN_CHANNEL,
  AUTHOR_MESSAGES_READY_CHANNEL,
  type AuthorMessage,
  type AuthorMessageBroadcast,
} from "@dts/common/author-message";
import { strict as assert } from "assert";
import { ipcMain, type WebContents } from "electron";
import { EventEmitter } from "events";
import { AuthorMessages } from "source/app/service-providers/windows/author-messages";

class Window extends EventEmitter {
  readonly got: AuthorMessageBroadcast[] = [];

  readonly withdrawn: number[] = [];

  send(channel: string, sent: AuthorMessageBroadcast | number): void {
    if (typeof sent === "number") {
      assert.equal(channel, AUTHOR_MESSAGE_WITHDRAWN_CHANNEL);
      this.withdrawn.push(sent);
    } else {
      assert.equal(channel, AUTHOR_MESSAGE_CHANNEL);
      this.got.push(sent);
    }
  }

  listens(): void {
    ipcMain.emit(AUTHOR_MESSAGES_READY_CHANNEL, { sender: this });
  }

  answers(id: number, action?: number): void {
    ipcMain.emit(AUTHOR_MESSAGE_ANSWER_CHANNEL, { sender: this }, { id, action });
  }
}

const ERROR: AuthorMessage = {
  kind: "error",
  title: "The PDF has TeX errors",
  message: "The export wrote a.pdf.",
  details: "! Undefined control sequence.",
  actions: [],
};
const QUESTION: AuthorMessage = { ...ERROR, actions: ["Export anyway", "Show"] };

describe("Messages to the author", function () {
  let main: Window[];
  let focused: Window | undefined;
  let messages: AuthorMessages;

  beforeEach(function () {
    main = [new Window()];
    focused = undefined;
    const contents = (window: Window): WebContents => window as unknown as WebContents;
    messages = new AuthorMessages({
      main: () => main.map(contents),
      focused: () => (focused === undefined ? undefined : contents(focused)),
    });
  });

  afterEach(function () {
    ipcMain.removeAllListeners(AUTHOR_MESSAGES_READY_CHANNEL);
    ipcMain.removeAllListeners(AUTHOR_MESSAGE_ANSWER_CHANNEL);
  });

  it("gives a window that loads the messages from before it listened", function () {
    void messages.show(ERROR);
    void messages.show(QUESTION);
    const [window] = main;
    assert.equal(window.got.length, 0);
    window.listens();
    assert.deepEqual(
      window.got.map(({ id, toast, ...message }) => message),
      [ERROR, QUESTION],
    );
  });

  it("answers with the button that the author pressed, or with nothing", async function () {
    const [window] = main;
    window.listens();
    const pressed = messages.show(QUESTION);
    const dismissed = messages.show(QUESTION);
    const [first, second] = window.got;
    window.answers(first.id, 1);
    window.answers(second.id);
    assert.equal(await pressed, "Show");
    assert.equal(await dismissed, undefined);
  });

  it("gives a window that loads again, or the next window, what has no answer yet", async function () {
    const [window] = main;
    window.listens();
    void messages.show(ERROR);
    const asked = messages.show(QUESTION);
    window.answers(window.got[0].id);
    window.emit("render-process-gone");
    assert.equal(window.got.length, 2);
    window.listens();
    assert.deepEqual(
      window.got.map(({ title, actions, id }) => [title, actions.length, id]),
      [
        [ERROR.title, 0, 1],
        [QUESTION.title, 2, 2],
        [QUESTION.title, 2, 2],
      ],
    );

    const next = new Window();
    next.listens();
    main = [next];
    window.emit("destroyed");
    assert.deepEqual(
      next.got.map(({ id }) => id),
      [2],
    );
    next.answers(2, 0);
    assert.equal(await asked, "Export anyway");
  });

  it("takes the messages about one thing away from each window that has them", async function () {
    const [window] = main;
    window.listens();
    const about = messages.show({ ...ERROR, tag: "/p/a.md" });
    void messages.show({ ...ERROR, tag: "/p/b.md" });
    messages.withdraw("/p/a.md");
    assert.equal(await about, undefined);
    assert.deepEqual(window.withdrawn, [1]);
    window.listens();
    assert.deepEqual(
      window.got.slice(2).map(({ tag }) => tag),
      ["/p/b.md"],
    );
  });

  it("shows a message where the author is, and keeps it in the main window", function () {
    const [window] = main;
    window.listens();
    focused = new Window();
    focused.listens();
    void messages.show(ERROR);
    void messages.show(QUESTION);
    assert.deepEqual(
      focused.got.map(({ toast, actions }) => [toast, actions]),
      [
        [true, []],
        [true, []],
      ],
    );
    assert.deepEqual(
      window.got.map(({ toast, actions }) => [toast, actions]),
      [
        [false, []],
        [true, QUESTION.actions],
      ],
    );
  });
});
