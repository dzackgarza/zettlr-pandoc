import { trans } from "@common/i18n-renderer";
import showPopupMenu from "@common/modules/window-register/application-menu-helper";
import { reportError } from "@common/util/error-reporting";
import formatDate from "@common/util/format-date";
import {
  isTypeset,
  mathJaxToElem,
  mathJaxToHTML,
  mathJaxWarmUp,
  prepareEquation,
  TYPESET_CAPACITY,
} from "@common/util/mathtex-to-html";
import showToast from "@common/util/show-toast";
import type { EditorHost } from "@dzack/pandoc-editor/host";

function platformOfProcess(): EditorHost["ui"]["platform"] {
  return process.platform === "darwin" || process.platform === "win32" ? process.platform : "linux";
}

/** The services that Zettlr gives to the shared editor. */
export const zettlrHost: EditorHost = {
  ui: {
    translate: trans,
    notify: (message, kind) => showToast(message, kind),
    reportError: (message, cause) =>
      cause === undefined ? reportError(message) : reportError(message, cause),
    formatDate: (timestamp) => formatDate(timestamp, window.config.get("appLang")),
    get platform() {
      return platformOfProcess();
    },
  },
  menus: {
    show: (position, items) => showPopupMenu(position, items),
  },
  math: {
    isTypeset,
    render: mathJaxToElem,
    toHTML: mathJaxToHTML,
    prepare: prepareEquation,
    capacity: TYPESET_CAPACITY,
    warmUp: mathJaxWarmUp,
  },
};
