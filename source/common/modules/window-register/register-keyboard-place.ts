/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Keyboard place of a window
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Keeps the keyboard of a window at a place that takes keys
 *                  (`@common/util/keyboard-place`). This is the one place for
 *                  that rule: a dialog, a menu, a popover or a command does
 *                  nothing of its own to give the keyboard back.
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import {
  askHomeAgain,
  goesOnWritingAfter,
  hasKeyboardHome,
  isKeyOfText,
  keyboardCameTo,
  settleKeyboard,
  textIsSelectedElsewhere,
} from "@common/util/keyboard-place";
import { holdKeys, holdsKeys, isTypeAheadField } from "@common/util/type-ahead";
import { isOnScrollbar } from "@dzack/pandoc-editor/util/scrollbar-press";

/** What a press of the mouse does without a use for the keyboard. */
const BOX = "input[type='checkbox'], input[type='radio']";
const BUTTONS = `button, summary, [role='button'], [role='tab'], ${BOX}, label:has(${BOX})`;

/**
 * Whether a press is on a button that leaves the keyboard where the author
 * writes, as the actions of VS Code do (`ActionViewItem` prevents the default of
 * the press).
 */
function isOnAction({ target }: MouseEvent): boolean {
  const button = target instanceof Element ? target.closest<HTMLElement>(BUTTONS) : null;
  // A prevented press starts no drag.
  return button !== null && !button.draggable && goesOnWritingAfter(button);
}

export default function registerKeyboardPlace(): void {
  const capture = true;
  let pressed = false;

  /** Looks for the place after what is under way: another element can take the keyboard. */
  const settleSoon = (): void => {
    setTimeout(() => {
      // The keys that wait for a change settle the keyboard themselves. Text that
      // the author selects beside the document stays selected until the next key.
      if (!pressed && !holdsKeys() && !textIsSelectedElsewhere()) {
        settleKeyboard();
      }
    }, 0);
  };

  window.addEventListener(
    "focusin",
    ({ target }) => {
      if (target instanceof HTMLElement && !isTypeAheadField(target)) {
        keyboardCameTo(target);
      }
    },
    { capture },
  );
  // Also when the element that had the keyboard was removed, hidden or disabled
  window.addEventListener(
    "focusout",
    (event) => {
      if (event.relatedTarget === null) {
        settleSoon();
      }
    },
    { capture },
  );
  // In a window without documents, such as the preferences, a press beside a
  // field takes the keyboard from it, as on each page of the web.
  const settleSoonAtHome = (): void => {
    if (hasKeyboardHome()) {
      settleSoon();
    }
  };
  window.addEventListener("focus", settleSoonAtHome);

  window.addEventListener(
    "pointerdown",
    () => {
      pressed = true;
    },
    { capture },
  );
  // A drag ends with no release, and one whose element went with a drop has no end.
  for (const release of ["pointerup", "dragend", "drop"] as const) {
    window.addEventListener(
      release,
      () => {
        pressed = false;
        askHomeAgain();
        settleSoonAtHome();
      },
      { capture },
    );
  }
  // Chromium gives the focus to the scrolled element. The scroll is no default
  // action of the press, and no other listener takes the press for its own.
  window.addEventListener(
    "mousedown",
    (event) => {
      if (isOnScrollbar(event)) {
        event.preventDefault();
      }
    },
    { capture },
  );
  window.addEventListener("mousedown", (event) => {
    if (!event.defaultPrevented && isOnAction(event)) {
      event.preventDefault();
    }
  });

  window.addEventListener(
    "keydown",
    (event) => {
      pressed = false;
      if (!event.isTrusted || holdsKeys() || event.isComposing || !isKeyOfText(event)) {
        return;
      }
      if (hasKeyboardHome() && settleKeyboard()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        holdKeys(async () => {}, event).catch((err) => reportError(err));
      }
    },
    { capture },
  );
}
