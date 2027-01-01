/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        showResult
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Brings the result of an act to the front: the exported
 *                  file in its application, or the folder of a Project. An
 *                  author who has done something else since then, such as
 *                  typing on, keeps the keyboard and gets a message with a
 *                  button that opens the result.
 *
 * END HEADER
 */

import type WindowProvider from "@providers/windows";

/** The services of the application that `showResult` uses. */
export interface ResultServices {
  windows: Pick<WindowProvider, "authorActedSince" | "showMessage">;
}

/** A result that the application can open. */
export interface Result {
  title: string;
  message: string;
  /** The label of the button that opens the result */
  action: string;
  open: () => void;
}

/**
 * Opens a result, or offers it in a message.
 *
 * @param   {ResultServices}  app     The services of the application
 * @param   {number}          acts    `authorActs` at the act that the result belongs to
 * @param   {Result}          result  The result
 */
export async function showResult(
  { windows }: ResultServices,
  acts: number,
  { title, message, action, open }: Result,
): Promise<void> {
  if (!windows.authorActedSince(acts)) {
    open();
    return;
  }
  const answer = await windows.showMessage({ kind: "info", title, message, actions: [action] });
  if (answer === action) {
    open();
  }
}
