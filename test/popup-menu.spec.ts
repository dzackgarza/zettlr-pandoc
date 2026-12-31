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

  /** The key goes to the element that has the focus, as in the app. */
  const key = (name: string): void => {
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }),
    );
  };
  const marked = (): string[] =>
    [...document.querySelectorAll(".application-menu .marked")].map(
      ({ textContent }) => textContent ?? "",
    );

  let field: HTMLElement;
  let typed: string[];
  let chosen: string[];
  const entry = (label: string, enabled = true): AnyMenuItem => ({
    id: label,
    label,
    type: "normal",
    enabled,
    action: () => {
      chosen.push(`${label}, ${shown().length} menus open`);
    },
  });

  beforeEach(function () {
    field = document.createElement("div");
    document.body.appendChild(field);
    typed = [];
    chosen = [];
    field.addEventListener("keydown", ({ key }) => typed.push(key));
  });
  afterEach(function () {
    field.remove();
  });

  it("takes the arrow keys and Enter from the text under it", function () {
    showPopupMenu({ x: 0, y: 0 }, [
      entry("Cut", false),
      entry("Copy"),
      { type: "separator" },
      entry("Paste"),
    ]);
    key("ArrowDown");
    assert.deepEqual(marked(), ["Copy"]);
    key("ArrowDown");
    assert.deepEqual(marked(), ["Paste"]);
    key("ArrowDown");
    assert.deepEqual(marked(), ["Copy"]);
    key("End");
    key("x");
    key("Enter");
    assert.deepEqual(chosen, ["Paste, 0 menus open"]);
    assert.deepEqual(typed, []);

    key("ArrowDown");
    assert.deepEqual(typed, ["ArrowDown"]);
  });

  it("opens a submenu with Right, leaves it with Left, and closes whole on a choice", function () {
    const items: AnyMenuItem[] = [
      { id: "transform", label: "Transform", type: "submenu", submenu: [entry("Quotes")] },
    ];
    showPopupMenu({ x: 0, y: 0 }, items);
    key("ArrowDown");
    key("ArrowRight");
    assert.equal(shown().length, 2);
    assert.equal(marked().at(-1), "Quotes");
    key("ArrowLeft");
    assert.equal(shown().length, 1);
    key("Enter");
    key("Escape");
    assert.equal(shown().length, 1);
    key("ArrowRight");
    key("Enter");
    assert.deepEqual(chosen, ["Quotes, 0 menus open"]);
    assert.deepEqual(typed, []);
  });
});
