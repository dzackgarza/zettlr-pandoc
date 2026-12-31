/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Native message boxes of an E2E run
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A native message box is not a page, so Playwright does not
 *                  see it. A spec finds the box by its title and answers it
 *                  with xdotool, and captures it with ImageMagick, on the X
 *                  display of the run. With `DISPLAY` set, the keys go to the
 *                  desktop of the author: such a spec runs on the display of
 *                  the run only.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import type { Page } from "playwright";
import { delay } from "./electron-app";

const run = promisify(execFile);

/** The X windows that `xdotool search` finds; none is exit status 1, not an error. */
export function searchWindows(criteria: string[]): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const search = spawn("xdotool", ["search", "--onlyvisible", ...criteria], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    let stdout = "";
    search.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    search.once("error", reject);
    search.once("close", () => {
      resolve(stdout.split("\n").filter((line) => line !== ""));
    });
  });
}

/** The native message boxes with this title that are on the screen before the time limit. */
export async function nativeDialogs(title: string, timeoutMs: number): Promise<string[]> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const windows = await searchWindows(["--name", `^${title}$`]);
    if (windows.length > 0 || Date.now() > deadline) {
      return windows;
    }
    await delay(250);
  }
}

/** The one native message box with this title that is on the screen before the time limit. */
export async function nativeDialog(title: string, timeoutMs: number): Promise<string> {
  const windows = await nativeDialogs(title, timeoutMs);
  assert.equal(windows.length, 1, `one window has the title "${title}": ${windows.join(" ")}`);
  return windows[0];
}

/** A native dialog on the display of the run: its X window and its title. */
export interface NativeDialogWindow {
  window: string;
  title: string;
}

/**
 * The native dialogs on the display of the run. A message box or a file
 * dialog of the main process is a visible X window whose
 * `_NET_WM_WINDOW_TYPE` is dialog and that has no `WM_WINDOW_ROLE`. A window
 * of a page has the role `browser-window` and the type normal (read with
 * `xprop` on Electron 43.7.7, 2026-12-24).
 *
 * A dialog that a test answered closes while this reads: `xprop` then
 * stops with `BadWindow`, and the window is no dialog on the screen.
 */
export async function nativeDialogsOnDisplay(): Promise<NativeDialogWindow[]> {
  const dialogs: NativeDialogWindow[] = [];
  for (const window of await searchWindows(["--name", ""])) {
    const properties = await run("xprop", [
      "-id",
      window,
      "_NET_WM_WINDOW_TYPE",
      "WM_WINDOW_ROLE",
      "_NET_WM_NAME",
    ]).then(
      (read) => read.stdout,
      (error: unknown) => {
        if (
          error instanceof Error &&
          "stderr" in error &&
          String(error.stderr).includes("BadWindow")
        ) {
          return undefined;
        }
        throw error;
      },
    );
    if (
      properties?.includes("_NET_WM_WINDOW_TYPE_DIALOG") === true &&
      !properties.includes('"browser-window"')
    ) {
      const title = /^_NET_WM_NAME\(UTF8_STRING\) = "(.*)"$/m.exec(properties);
      assert.ok(title !== null, `the dialog ${window} has a title: ${properties}`);
      dialogs.push({ window, title: title[1] });
    }
  }
  return dialogs;
}

/** The titles of the native dialogs that a test of the file leaves for a later test. */
const leftDialogs: RegExp[] = [];

/**
 * Declares the native dialogs that a test of this file leaves on the screen
 * for a later test of the file, by their titles.
 */
export function leavesNativeDialogs(...titles: RegExp[]): void {
  leftDialogs.push(...titles);
}

/**
 * The native dialogs that are on the screen after a test and that the file
 * does not declare (`leavesNativeDialogs`). A dialog that a test answered
 * closes a moment later, so the read waits up to 3 s for none.
 */
export async function unansweredNativeDialogs(): Promise<NativeDialogWindow[]> {
  const deadline = Date.now() + 3_000;
  for (;;) {
    const dialogs = (await nativeDialogsOnDisplay()).filter(
      (dialog) => !leftDialogs.some((title) => title.test(dialog.title)),
    );
    if (dialogs.length === 0 || Date.now() > deadline) {
      return dialogs;
    }
    await delay(100);
  }
}

/** A PNG of one X window; `root` is the whole display. */
export async function captureWindow(window: string): Promise<Buffer> {
  const { stdout } = await run("import", ["-window", window, "png:-"], {
    encoding: "buffer",
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
}

/** Sends one key to a window. Return activates the default button of a message box. */
export async function pressKey(window: string, key: string): Promise<void> {
  await run("xdotool", ["windowfocus", "--sync", window, "key", key], { timeout: 30_000 });
}

/** The X window of a page of the app: the one window whose title is the page title. */
export async function windowOfPage(page: Page): Promise<string> {
  let title = "";
  let windows: string[] = [];
  // The X server hears of a new title a moment after the page has it.
  for (let turn = 0; turn < 50 && windows.length === 0; turn++) {
    title = await page.title();
    windows = await searchWindows(["--name", `^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`]);
    if (windows.length === 0) {
      await delay(100);
    }
  }
  assert.equal(windows.length, 1, `one X window has the title "${title}"`);
  return windows[0];
}

/** Types text into a window, as the keyboard of the author does. */
export async function typeText(window: string, text: string): Promise<void> {
  await run("xdotool", ["windowfocus", "--sync", window, "type", "--delay", "20", text], {
    timeout: 60_000,
  });
}
