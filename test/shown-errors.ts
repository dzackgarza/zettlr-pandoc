/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        shownErrors, ShownError
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The errors that a command shows the author, as the message
 *                  gives them: each error of a document with its place, and
 *                  the details after them.
 *
 * END HEADER
 */

import type WindowProvider from "@providers/windows";
import { notificationText } from "source/common/util/show-toast";

export interface ShownError {
  title: string;
  message: string;
  contents?: string;
  /** What the message is about, for one that stays until the author closes it. */
  staysFor?: string;
}

/** The part of the window provider that shows an error, and takes it away. */
export function shownErrors(
  shown: ShownError[],
): Pick<WindowProvider, "showErrorMessage" | "withdrawMessage"> {
  return {
    showErrorMessage: (title, message, details, { errors, tag, requireInteraction } = {}) => {
      const text = notificationText({ message, errors, details });
      shown.push({
        title,
        message,
        contents: text === message ? undefined : text.slice(message.length).trim(),
        ...(requireInteraction === true ? { staysFor: tag } : {}),
      });
    },
    withdrawMessage: (tag) => {
      const left = shown.filter(({ staysFor }) => staysFor !== tag);
      shown.splice(0, shown.length, ...left);
    },
  };
}
