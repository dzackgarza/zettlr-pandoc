/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:    Menu Provider IPC Contract
 * CVM-Role:    Types
 * Maintainer:  D. Zack Garza
 * License:     GNU GPL v3
 *
 * Description:     The IPC contract of the menu provider, owned here beside
 *                  its handlers (the module file carries pre-existing lint
 *                  debt, so the contract lives adjacent).
 *
 * END HEADER
 */

import type { MenuItemConstructorOptions } from "electron";

/** The menu tree is an opaque serialized structure the provider validates. */
export type MenuProviderIPCContract = {
  "display-native-context-menu": {
    request: { payload: { menu: MenuItemConstructorOptions[]; x: number; y: number } };
    response: string | undefined;
  };
};

/**
 * A `menu-provider` message that a window sends and waits for no answer
 * (`window.ipc.send`): it asks for the application menu or for one of its
 * submenus, which the provider gives in a `menu-provider` broadcast, or it
 * clicks the item of the application menu with that id.
 */
export type MenuProviderSendMessage =
  | { command: "get-application-menu" }
  | { command: "get-application-submenu"; payload: string }
  | { command: "click-menu-item"; payload: string };
