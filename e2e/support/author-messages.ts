/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        errorMessages, onlyErrorMessage, dismissMessage
 * CVM-Role:        Utility Functions
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The messages that the application shows to the author
 *                  beside the text (`source/common/util/show-toast.ts`).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { Locator, Page } from "playwright";
import { delay } from "./electron-app";

const ERROR_MESSAGE = "#zettlr-toast-container .zettlr-toast.error";

/** The time in which a second message of one failure appears. */
const SECOND_MESSAGE_MS = 2_000;

/** The texts of the error messages that the window shows. */
export async function errorMessages(page: Page): Promise<string[]> {
  return await page.locator(ERROR_MESSAGE).allInnerTexts();
}

/**
 * The one error message that the window shows within the time limit. The
 * function waits for a second message and fails when one appears.
 */
export async function onlyErrorMessage(page: Page, timeout: number): Promise<Locator> {
  const messages = page.locator(ERROR_MESSAGE);
  await messages.first().waitFor({ state: "visible", timeout });
  await delay(SECOND_MESSAGE_MS);
  assert.deepEqual((await errorMessages(page)).slice(1), [], "one failure gives one message");
  return messages.first();
}

/** Dismisses a message with its button. */
export async function dismissMessage(message: Locator): Promise<void> {
  const { length: count } = await errorMessages(message.page());
  await message.getByRole("button", { name: "Dismiss" }).click();
  await message
    .page()
    .waitForFunction(
      ([selector, before]) => document.querySelectorAll(selector).length < before,
      [ERROR_MESSAGE, count] as const,
      { timeout: 10_000 },
    );
}
