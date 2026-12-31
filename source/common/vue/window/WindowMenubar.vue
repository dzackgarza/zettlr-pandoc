<template>
  <div id="menubar" ref="menubar">
    <span
      v-for="(item, idx) in menu"
      v-bind:key="idx"
      v-bind:class="['top-level-item', { open: openMenu?.id === item.id }]"
      v-on:mousedown.stop.prevent="getSubmenu(item.id!, $event.target as HTMLElement)"
      v-on:mouseenter.stop="maybeExchangeSubmenu(item.id!, $event.target as HTMLElement)"
    >
      {{ item.label }}
    </span>
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Menubar
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Displays a custom-styled menu bar on non-macOS platforms.
 *
 * END HEADER
 */

import showPopupMenu, {
  type AnyMenuItem,
} from "@common/modules/window-register/application-menu-helper";
import { clickMenuItem } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import type { SerializedSubmenu } from "@dts/common/serialized-menu";
import { onBeforeMount, onBeforeUnmount, ref, shallowRef } from "vue";

const ipcRenderer = window.ipc;

const menu = ref<SerializedSubmenu[]>([]);
const menubar = ref<HTMLElement | null>(null);
/** The menu that the window shows now below its name. */
const openMenu = shallowRef<{ id: string; close: () => void } | null>(null);

// Can contain a target if a submenu is right now being requested
const targetElement = ref<HTMLElement | null>(null);

// Listen to messages from the menu provider
const stopMenuMessages = ipcRenderer.on("menu-provider", (event, message) => {
  if (message.command === "application-menu") {
    menu.value = message.payload.map((item) => {
      if (item.type !== "submenu") {
        throw new Error(
          `The menu bar shows submenus only, and the application menu has a top-level ${item.type} item.`,
        );
      }
      return item;
    });
  } else {
    showSubmenu(message.payload.submenu, message.payload.id);
  }
});

onBeforeMount(() => {
  // Send an initial request
  ipcRenderer.send("menu-provider", { command: "get-application-menu" });
});

onBeforeUnmount(() => {
  stopMenuMessages();
});

function getSubmenu(menuID: string, target: HTMLElement): void {
  targetElement.value = target;
  ipcRenderer.send("menu-provider", {
    command: "get-application-submenu",
    payload: menuID,
  });
}

function maybeExchangeSubmenu(menuID: string, targetElement: HTMLElement): void {
  if (openMenu.value !== null && openMenu.value.id !== menuID) {
    getSubmenu(menuID, targetElement);
  }
}

/**
 * Displays a submenu of a top-level menu item
 *
 * @param   {AnyMenuItem[]}  items     The items in serialized form
 * @param   {string}      attachTo  The MenuItem.id of the item to attach to
 */
function showSubmenu(items: AnyMenuItem[], attachTo: string): void {
  if (targetElement.value === null) {
    return reportError("Cannot show application menu: Target item has not been found.");
  }

  const rect = targetElement.value.getBoundingClientRect();
  if (rect === undefined) {
    return reportError("Cannot show application menu: Target has not been found!");
  }

  // A press on the name of the open menu closes it.
  const shown = openMenu.value;
  shown?.close();
  if (shown?.id === attachTo) {
    return;
  }

  // Display a new menu
  const point = { x: rect.left, y: rect.top + rect.height };
  const close = showPopupMenu(
    point,
    items,
    (clickedID) => {
      // Trigger a click on the "real" menu item in the back
      clickMenuItem(clickedID).catch((err) => reportError(err));
    },
    () => {
      openMenu.value = null;
    },
    (step) => {
      const count = menu.value.length;
      const index = menu.value.findIndex(({ id }) => id === attachTo);
      const next = (index + step + count) % count;
      const name = menubar.value?.children.item(next);
      const { id } = menu.value[next];
      if (id !== undefined && name instanceof HTMLElement) {
        getSubmenu(id, name);
      }
    },
  );
  openMenu.value = { id: attachTo, close };
  targetElement.value = null; // Reset
}
</script>

<style lang="less">
// Styles for the menubar (for Windows and Linux)
:root {
  --fallback-title-bar-height: 31px;
}

#menubar {
  height: env(titlebar-area-height, var(--fallback-title-bar-height));
  line-height: env(titlebar-area-height, var(--fallback-title-bar-height));
  width: 100%;
  background-color: var(--grey-0);
  color: var(--grey-6);
  // Use the system font with a somewhat smaller font-size
  font-family: inherit;
  font-size: 12px;
  padding-left: env(titlebar-area-height, var(--fallback-title-bar-height));
  // Use the Zettlr logo as fixed background to enable branding in the menubar
  background-image: url("../../img/image-preview.png");
  background-position: left center;
  background-repeat: no-repeat;
  background-size: contain;

  // If the menubar is shown, this indicates there's no title bar, hence we
  // need the menubar to be draggable.
  -webkit-app-region: drag;

  span.top-level-item {
    display: inline-block;
    padding: 3px;
    height: env(titlebar-area-height, var(--fallback-title-bar-height));
    line-height: env(titlebar-area-height, var(--fallback-title-bar-height));
    padding: 0 10px;
    // Don't drag the top-level menubar items
    -webkit-app-region: no-drag;

    &:hover, &.open {
      background-color: rgba(0, 0, 0, .2);
    }
  }
}

body.dark #menubar {
  background-color: var(--grey-6);
  color: var(--grey-0);
}
</style>
