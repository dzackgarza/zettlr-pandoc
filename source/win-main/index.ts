/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Main window entry file
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Main entry point for the main application window.
 *
 * END HEADER
 */

import windowRegister from "@common/modules/window-register";
import { changeDocuments } from "@common/util/change-documents";
import { reportError } from "@common/util/error-reporting";
import { FocusDirective } from "@common/vue/directives/v-focus";
import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "./App.vue";

const ipcRenderer = window.ipc;

// The first thing we have to do is run the window controller
windowRegister()
  .then(() => {
    afterRegister();
  })
  .catch((e) => reportError(e));

function afterRegister(): void {
  const pinia = createPinia();
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  const app = createApp(App).use(pinia);

  // This code adds a custom directive `v-focus`, that can be added to any
  // element. As soon as an element with this directive is mounted into the dom,
  // this will move focus there. Thanks to https://stackoverflow.com/a/67576157.
  // Huh, also found the docs afterwards: https://vuejs.org/guide/reusability/custom-directives.html#when-to-use
  app.directive("focus", FocusDirective);

  app.mount("#app");

  // A drop comes only when the last event before the release was prevented,
  // and that is a `dragenter` whenever the pointer came upon a new element.
  for (const type of ["dragenter", "dragover"] as const) {
    document.addEventListener(type, (event) => event.preventDefault());
  }

  // On drop, tell the renderer to tell main that there's something to
  // handle.
  document.addEventListener(
    "drop",
    (event) => {
      event.preventDefault();
      if (event.dataTransfer === null) {
        return;
      }

      // Retrieve all paths
      const filesToOpen: Array<string | undefined> = [];
      for (let i = 0; i < event.dataTransfer.files.length; i++) {
        const file = event.dataTransfer.files.item(i);
        if (file !== null) {
          filesToOpen.push(window.getPathForFile(file));
        }
      }

      changeDocuments(() =>
        ipcRenderer.invoke("application", {
          command: "roots-add",
          payload: filesToOpen.filter((x) => x !== undefined),
        }),
      ).catch((e) => reportError(e));
      return false;
    },
    false,
  );
}
