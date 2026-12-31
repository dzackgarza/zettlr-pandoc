/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the popup menu of a window
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What stays open and who hears of it when a menu closes.
 *
 * END HEADER
 */

import "./provision-renderer-window-seams";
import showPopupMenu, {
  type AnyMenuItem,
} from "@common/modules/window-register/application-menu-helper";
import { strict as assert } from "assert";
import { provideWindowConfig } from "./window-config-double";

const ITEMS: AnyMenuItem[] = [{ id: "open", label: "Open file…", type: "normal" }];

describe("The popup menu", function () {
  const shown = (): string[] =>
    [...document.querySelectorAll(".application-menu")].map(({ textContent }) => textContent ?? "");

  const press = (target: EventTarget): void => {
    target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  };

  /** Each way that an author closes a menu. */
  const WAYS: Array<[string, () => void]> = [
    ["Escape", () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))],
    ["a press beside it", () => press(document.body)],
    ["a choice", () => press(document.querySelector(".application-menu .menu-item")!)],
    ["another menu", () => showPopupMenu({ x: 0, y: 0 }, ITEMS)],
  ];

  // A listener of the jsdom window takes only a signal of that window, and the
  // global one is that of Node. A browser has one.
  const { AbortController: nodeController } = globalThis;
  before(function () {
    globalThis.AbortController = window.AbortController;
    provideWindowConfig({ debug: false });
  });
  after(function () {
    globalThis.AbortController = nodeController;
  });

  afterEach(function () {
    press(document.body);
    assert.deepEqual(shown(), []);
  });

  for (const [name, close] of WAYS) {
    it(`tells its owner one time that ${name} closed it`, function () {
      let closed = 0;
      const closeByOwner = showPopupMenu(
        { x: 0, y: 0 },
        ITEMS,
        () => {},
        () => {
          closed += 1;
        },
      );
      assert.equal(shown().length, 1);
      close();
      closeByOwner();
      assert.equal(closed, 1);
      assert.equal(shown().length, name === "another menu" ? 1 : 0);
    });
  }
});
