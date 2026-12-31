import "vscode-jsonrpc/browser";
import { loadData } from "@common/i18n-renderer";
import { initializeMathJax } from "@common/util/mathtex-to-html";
import showToast from "@common/util/show-toast";
import { COMMAND_FAILED_CHANNEL } from "@dts/common/command-failure";
import loadIcons from "./load-icons";
import registerDefaultContextMenu from "./register-default-context";
import registerScrollbarFocus from "./register-scrollbar-focus";
import registerThemes from "./register-themes";
import { registerRendererErrorCapture } from "./renderer-error-capture";

export default async function windowRegister(): Promise<void> {
  registerRendererErrorCapture();
  window.ipc.on(COMMAND_FAILED_CHANNEL, (_event, failure) => {
    showToast(failure.message, "error", 12000);
  });
  await window.config.loaded();
  await loadData();
  await loadIcons();

  await initializeMathJax(await window.ipc.invoke("mathjax-macros"));

  registerThemes();
  registerDefaultContextMenu();
  registerScrollbarFocus();
}
