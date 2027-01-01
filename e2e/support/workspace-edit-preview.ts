/**
 * The preview of a workspace edit in a window (#6): read its rows, answer it,
 * and wait for the text that the answer gives a file.
 */

import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import type { Locator, Page } from "playwright";
import { delay } from "./electron-app";

export const PREVIEW = ".workspace-edit-preview";

/** One document of the preview, with each changed run of lines. */
export interface PreviewRow {
  documentPath: string;
  changes: Array<{ before: string; after: string }>;
}

/** The rows of the preview dialog, in the order in which it shows them. */
export async function previewRows(page: Page): Promise<PreviewRow[]> {
  return await page.locator(`${PREVIEW} [data-preview-path]`).evaluateAll((rows) =>
    rows.map((row) => {
      const documentPath = row.getAttribute("data-preview-path");
      if (documentPath === null) {
        throw new Error("A row of the preview names no document");
      }
      const changes = [...row.querySelectorAll("[data-preview-change]")].map((change) => {
        const before = change.querySelector("[data-preview-before]");
        const after = change.querySelector("[data-preview-after]");
        if (before === null || after === null) {
          throw new Error(`A change of ${documentPath} in the preview lacks a side`);
        }
        return { before: before.textContent, after: after.textContent };
      });
      return { documentPath, changes };
    }),
  );
}

/**
 * Waits for the message that offers the link update of a move or a rename, and
 * presses its button, which shows the preview. Until then no dialog is open.
 */
export async function showOfferedPreview(page: Page): Promise<Locator> {
  const show = page.locator("#zettlr-toast-container").getByRole("button", {
    name: "Show changes",
  });
  await show.waitFor({ state: "visible", timeout: 30_000 });
  assert.equal(await page.locator(PREVIEW).count(), 0, "no dialog opens by itself");
  await show.click();
  const preview = page.locator(PREVIEW);
  await preview.waitFor({ state: "visible", timeout: 30_000 });
  return preview;
}

/**
 * Waits for the preview, clicks Apply or Cancel, and waits until the dialog
 * is gone. Answers the documents that the preview showed.
 */
export async function answerPreview(page: Page, answer: "apply" | "cancel"): Promise<string[]> {
  const preview = page.locator(PREVIEW);
  await preview.waitFor({ state: "visible", timeout: 30_000 });
  const documents = (await previewRows(page)).map((row) => row.documentPath);
  await preview.locator(answer === "apply" ? "[data-apply]" : "[data-cancel]").click();
  await preview.waitFor({ state: "detached", timeout: 30_000 });
  return documents;
}

/** The text of a file once it is `expected`, or its text after ten seconds. */
export async function textOnceItIs(file: string, expected: string): Promise<string> {
  const deadline = Date.now() + 10_000;
  let text = await readFile(file, "utf8");
  while (Date.now() < deadline && text !== expected) {
    await delay(100);
    text = await readFile(file, "utf8");
  }
  return text;
}
