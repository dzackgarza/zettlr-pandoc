/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        OnboardingWindow
 * CVM-Role:        Utility Function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file contains the code to display the onboarding
 *                  window. This window is controlled by the config provider,
 *                  because of three reasons:
 *
 *                  (1) The onboarding window is only shown on a first install
 *                      and on updates, which is determined upon config boot.
 *                  (2) The window's contents only interact with the
 *                      configuration.
 *                  (3) The window should be shown before anything else, and
 *                      only once it's closed should the boot commence. The
 *                      benefit of this is that every provider that loads after
 *                      the config (which is all except the logger) will
 *                      immediately have access to the user-wanted config.
 *
 * END HEADER
 */

import { loadData } from "@common/i18n-main";
import { installedTranslationDirectories } from "@common/util/enum-lang-files";
import type LogProvider from "@providers/log";
import type { IPCMessage } from "@providers/provider-contract";
import { BrowserWindow, type BrowserWindowConstructorOptions } from "electron";
import { handleInvokeChannel, onSendChannel } from "source/app/util/handle-ipc-channel";
import attachLogger from "../windows/attach-logger";
import setWindowChrome from "../windows/set-window-chrome";
import type ConfigProvider from ".";

export interface OnboardingIPCCloseMessage {
  command: "close";
}

/** 'set-app-lang' carries its language at the message's top level. */
export type OnboardingIPCContract = {
  "set-app-lang": {
    request: { language: string };
    response: undefined;
  };
};

export type OnboardingIPCSetAppLangMessage = IPCMessage<OnboardingIPCContract>;

// 'close' is sent (onSendChannel), not invoked, so it is not part of the invoke
// contract above: OnboardingIPCCloseMessage is its message.

/**
 * Shows the onboarding window for Zettlr. This function will block until the
 * window is closed.
 *
 * @param   {LogProvider}  logger  The logger for potential error messages.
 */
export async function showOnboardingWindow(
  config: ConfigProvider,
  logger: LogProvider,
  mode: "first-start" | "update",
): Promise<void> {
  const conf: BrowserWindowConstructorOptions = {
    width: 800,
    height: 600,
    center: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    closable: false,
    alwaysOnTop: false,
    fullscreenable: false,
    skipTaskbar: true,
    frame: false,
    titleBarStyle: "hidden",
    show: false,
    webPreferences: {
      // contextIsolation and sandbox mean: Preload scripts have access to
      // Node modules, the renderers not
      contextIsolation: true,
      sandbox: false,
      preload: ONBOARDING_PRELOAD_WEBPACK_ENTRY,
    },
  };
  setWindowChrome(config, conf, false);
  const onboardingWindow = new BrowserWindow(conf);
  attachLogger(logger, onboardingWindow, "Onboarding Window");

  const effectiveUrl = new URL(ONBOARDING_WEBPACK_ENTRY);
  effectiveUrl.searchParams.append("mode", mode);

  onboardingWindow.loadURL(effectiveUrl.toString()).catch((e) => {
    logger.error(
      `Could not load URL ${ONBOARDING_WEBPACK_ENTRY}: ${e instanceof Error ? e.message : "unknown error"}`,
      e,
    );
  });

  onboardingWindow.once("ready-to-show", () => {
    onboardingWindow.show();
  });

  return await new Promise((resolve, reject) => {
    // Synchronous messages
    onSendChannel("onboarding", (_event, payload) => {
      if (payload.command === "close") {
        onboardingWindow.destroy();
      }
    });

    // Asynchronous messages
    handleInvokeChannel("onboarding", {
      "set-app-lang": async (_event, { language }) => {
        // The user has changed the language. This unfortunately cannot be done
        // with the default config setters, since this will require a singular
        // reload of the translation strings, which is only possible here
        // because we are able to control this process entirely.
        // We enforce a skip-check here to prevent a "restart required" modal.
        config.set("appLang", language, true);
        await loadData(language, installedTranslationDirectories());
      },
    });

    onboardingWindow.on("unresponsive", () => {
      onboardingWindow.destroy();
      reject();
    });

    onboardingWindow.on("closed", () => {
      // NOTE: We must "destroy" the window, because otherwise 'closable: false'
      // will prevent programmatic closing.
      onboardingWindow.destroy();
      resolve();
    });
  });
}
