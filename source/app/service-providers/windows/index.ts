/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Window Manager
 * CVM-Role:        Controller
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The window manager is responsible for managing all
 *                  application windows and also maintain communication with
 *                  each and every window as well as displaying any prompts or
 *                  dialogs from the application.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import PersistentDataContainer from "@common/modules/persistent-data-container";
import { replyIPCMessage, sendIPCMessage } from "@common/util/broadcast-ipc-message";
import type { AuthorMessage } from "@dts/common/author-message";
import { DP_EVENTS } from "@dts/common/documents";
import type { PreferenceNavigationTarget } from "@dts/common/preferences";
import type { IpcBroadcastArgs, IpcBroadcastContracts } from "@dts/renderer/ipc-bridge";
import { getCLIArgument } from "@providers/cli-provider";
import type ConfigProvider from "@providers/config";
import type DocumentManager from "@providers/documents";
import type LogProvider from "@providers/log";
import ProviderContract, { type IPCAPI } from "@providers/provider-contract";
import * as bcp47 from "bcp-47";
import { app, BrowserWindow, type FileFilter, type InputEvent, screen } from "electron";
import EventEmitter from "events";
import path from "path";
import { checkedEnvironment } from "source/app/util/environment-check";
import {
  handleBareChannel,
  handleFixedChannel,
  onceSendChannel,
  onSendChannel,
} from "source/app/util/handle-ipc-channel";
import { showStoreWriteFailure } from "source/app/util/show-store-write-failure";
import type { PasteModalResult } from "../commands/save-image-from-clipboard";
import { AuthorMessages } from "./author-messages";
import { closeWithDocuments } from "./close-with-documents";
import createAboutWindow from "./create-about-window";
import createAssetsWindow from "./create-assets-window";
import createLogWindow from "./create-log-window";
import createMainWindow from "./create-main-window";
import createPasteImageModal from "./create-paste-image-modal";
import createPreferencesWindow from "./create-preferences-window";
import createPrintWindow from "./create-print-window";
import createProjectPropertiesWindow from "./create-project-properties-window";
import createStatsWindow from "./create-stats-window";
import createTagManagerWindow from "./create-tag-manager-window";
import createUpdateWindow from "./create-update-window";
import askDirectoryDialog from "./dialog/ask-directory";
import askFileDialog from "./dialog/ask-file";
import askSaveChanges from "./dialog/ask-save-changes";
import saveFileDialog from "./dialog/save-dialog";
import shouldCloseAllDialog from "./dialog/should-close-all";
import shouldOverwriteFileDialog from "./dialog/should-overwrite-file";
import shouldReplaceFileDialog from "./dialog/should-replace-file";
import mapFSError from "./map-fs-error";
import tellMainWindows from "./tell-main-windows";
import type { WindowPosition } from "./types";

// 'request-files' and 'close-all' carry no command property: each channel
// serves exactly one operation, so its contract is a single request/response
// pair rather than a command map.
export type RequestFilesIPCContract = {
  request: { filters: FileFilter[]; multiSelection: boolean };
  response: string[];
};

export type RequestFilesIPCAPI = RequestFilesIPCContract["request"];

export type CloseAllIPCContract = {
  request: { rootType: "workspace" | "file" };
  response: boolean;
};

// 'request-dir' takes no message at all, so it owns a response type only.
export type RequestDirIPCResponse = string[];

export type WindowControlsIPCAPI = IPCAPI<{
  "win-maximise": unknown;
  "get-maximised-status": unknown;
  "win-minimise": unknown;
  "win-close": unknown;
  "get-traffic-lights-rtl": unknown;
  cut: unknown;
  copy: unknown;
  paste: unknown;
  selectAll: unknown;
  "inspect-element": { x: number; y: number };
  "drag-start": { filePath: string };
  "drag-stop": unknown;
}>;

/**
 * A `window-controls` message to a window: the direction of the traffic
 * lights, whether the window is maximised, and whether it is in full screen.
 */
export type WindowControlsBroadcast = {
  command: "traffic-lights-rtl" | "get-maximised-status" | "fullscreen";
  payload: boolean;
};

/** The input events that start an act of the author: a key or a button goes down. */
const AUTHOR_ACTS: ReadonlySet<InputEvent["type"]> = new Set([
  "rawKeyDown",
  "keyDown",
  "mouseDown",
  "touchStart",
]);

export default class WindowProvider extends ProviderContract {
  private readonly _mainWindows: Record<string, BrowserWindow>;
  private _printWindow: BrowserWindow | null;
  private _updateWindow: BrowserWindow | null;
  private _logWindow: BrowserWindow | null;
  private _statsWindow: BrowserWindow | null;
  private _assetsWindow: BrowserWindow | null;
  private readonly _projectProperties: Map<string, BrowserWindow>;
  private _preferences: BrowserWindow | null;
  private _aboutWindow: BrowserWindow | null;
  private _tagManager: BrowserWindow | null;
  private _pasteImageModal: BrowserWindow | null;
  private _printWindowFile: string | undefined;
  private _windowState: Map<string, WindowPosition>;
  private readonly _configFile: string;
  private readonly _stateContainer: PersistentDataContainer<Record<string, WindowPosition>>;
  private readonly _hasRTLLocale: boolean;
  private suppressWindowOpening: boolean;
  /** The windows opened since the last question: each ends with the keyboard in it. */
  private _windowsToFocus: Array<Promise<void>> = [];
  private readonly _messages: AuthorMessages;
  /** The keys and mouse buttons that the author has pressed in the windows. */
  private _authorActs = 0;

  /** The request to take over a drag that left its window, until the drag ends or comes back */
  private _dragOutside: WindowControlsIPCAPI | undefined;
  private readonly _launchedMinimized: boolean;
  private readonly _emitter: EventEmitter;
  private readonly _lastMainWindow: { windowId: string | undefined };

  constructor(
    private readonly _logger: LogProvider,
    private readonly _config: ConfigProvider,
    private readonly _documents: DocumentManager,
  ) {
    super();
    this._emitter = new EventEmitter();
    this._mainWindows = {};
    this._printWindow = null;
    this._updateWindow = null;
    this._preferences = null;
    this._aboutWindow = null;
    this._tagManager = null;
    this._pasteImageModal = null;
    this._printWindowFile = undefined;
    this._logWindow = null;
    this._statsWindow = null;
    this._assetsWindow = null;
    this._projectProperties = new Map();
    this._windowState = new Map();
    this._configFile = path.join(app.getPath("userData"), "window_state.yml");
    this._stateContainer = new PersistentDataContainer(
      this._configFile,
      "yaml",
      (filePath, failure) => {
        showStoreWriteFailure(this._logger, this, filePath, failure);
      },
    );
    this._lastMainWindow = { windowId: undefined };

    // A start with `--launch-minimized` opens no window until the author asks
    // for one (`activate`).
    this._launchedMinimized = getCLIArgument("launch-minimized");
    this.suppressWindowOpening = this._launchedMinimized;

    // Detect whether we have an RTL locale for correct traffic light positions.
    const schema = bcp47.parse(app.getLocale());

    /**
     * List of RTL languages, taken from https://ask.libreoffice.org/en/question/250893/
     */
    const LTR_SCRIPTS = [
      "ar",
      "he",
      "yi",
      "ur",
      "fa",
      "ks",
      "sd",
      "ug",
      "ky",
      "nqo",
      "ckb",
      "sdh",
      "ku",
      "hu",
      "ms",
    ];

    if (schema.language != null && LTR_SCRIPTS.includes(schema.language)) {
      this._hasRTLLocale = true;
    } else {
      this._hasRTLLocale = false;
    }

    this._messages = new AuthorMessages({
      main: () => this._mainWindowsByUse().map((window) => window.webContents),
      focused: () => BrowserWindow.getFocusedWindow()?.webContents,
    });

    app.on("web-contents-created", (_event, webContents) => {
      webContents.on("input-event", (_inputEvent, { type }) => {
        if (AUTHOR_ACTS.has(type)) {
          this._authorActs++;
        }
      });
    });

    // The messages of the main process reach a window in the order in which it
    // sent them, on whatever channel. A window that has the answer has each
    // message before it. The answer also waits for the windows that a request
    // before it opened: until they have the keyboard, the asking window has it.
    onSendChannel("echo", (event, token) => {
      const opened = this._windowsToFocus;
      this._windowsToFocus = [];
      Promise.all(opened)
        .then(() => {
          if (!event.sender.isDestroyed()) {
            replyIPCMessage(event, "echo", token);
          }
        })
        .catch((err: unknown) => {
          this._logger.error("[Window Manager] Could not answer a window", err);
        });
    });

    // Listen to window control commands
    onSendChannel("window-controls", (event, message) => {
      const callingWindow = BrowserWindow.fromWebContents(event.sender);
      if (callingWindow === null) {
        return;
      }

      const { command, payload } = message;

      switch (command) {
        case "win-maximise":
          if (callingWindow.isMaximized()) {
            callingWindow.unmaximize();
          } else {
            callingWindow.maximize();
          }
          break;
        case "win-close":
          callingWindow.close();
          break;
        // This event is only important for macOS
        case "get-traffic-lights-rtl":
          replyIPCMessage(event, "window-controls", {
            command: "traffic-lights-rtl",
            payload: this._hasRTLLocale, // if RTL then also RTL traffic lights
          });
          break;
        // Convenience APIs for the renderers to execute these commands
        case "cut":
          event.sender.cut();
          break;
        case "copy":
          event.sender.copy();
          break;
        case "paste":
          event.sender.paste();
          break;
        case "selectAll":
          event.sender.selectAll();
          break;
        case "inspect-element":
          event.sender.inspectElement(Math.round(payload.x), Math.round(payload.y));
          break;
        case "drag-start":
          this._dragOutside = message;
          app
            .getFileIcon(payload.filePath)
            .then((icon) => {
              // The drag can end or come back while the icon is read.
              if (this._dragOutside === message) {
                event.sender.startDrag({ file: payload.filePath, icon });
              }
            })
            .catch((err) =>
              this._logger.error(
                `[Window Manager] Could not fetch icon for path ${String(payload.filePath)}`,
                err,
              ),
            );
          break;
        case "drag-stop":
          this._dragOutside = undefined;
          break;
      }
    });

    /**
     * Handle incoming requests for files (on the operating system). This request
     * can be made by any renderer process. The window manager will prompt the
     * user for files corresponding to the given filters, and then return a list
     * of those selected.
     */
    handleFixedChannel("request-files", async (_event, message) => {
      const focusedWindow = BrowserWindow.getFocusedWindow();
      // The client only can choose what and how much it wants to get
      return await this.askFile(message.filters, message.multiSelection, focusedWindow);
    });

    handleBareChannel("request-dir", async () => {
      const focusedWindow = BrowserWindow.getFocusedWindow();
      return await this.askDir(trans("Open project folder"), focusedWindow);
    });

    handleFixedChannel("close-all", async (_event, { rootType }) => {
      return await this.shouldCloseAll(rootType);
    });

    // The flag of a main window says whether a document of its tabs has
    // unsaved text.
    const updateModifiedFlags = (_ctx: unknown): void => {
      for (const key in this._mainWindows) {
        this.setModified(key, !this._documents.isClean(key));
      }
    };
    this._documents.on(DP_EVENTS.MODIFIED_CHANGED, updateModifiedFlags);
    this._documents.on(DP_EVENTS.OPEN_FILE, updateModifiedFlags);
    this._documents.on(DP_EVENTS.CLOSE_FILE, updateModifiedFlags);
    this._documents.on(DP_EVENTS.LEAF_CLOSED, updateModifiedFlags);

    this._documents.on(DP_EVENTS.NEW_WINDOW, () => {
      this.syncMainWindows();
    });

    this._documents.on(DP_EVENTS.WINDOW_CLOSED, (args) => {
      if (
        args == null ||
        typeof args != "object" ||
        !("windowId" in args) ||
        typeof args.windowId !== "string"
      ) {
        return;
      }

      const win = this._mainWindows[args.windowId];
      if (win !== undefined) {
        win.close();
      }
    });
  }

  /**
   * Programmatically closes all main windows that are open.
   */
  closeMainWindows(): void {
    for (const key in this._mainWindows) {
      this._mainWindows[key].close();
    }
  }

  /**
   * Boots up the window manager and shows the main window, if applicable
   */
  async boot(): Promise<void> {
    this._logger.verbose("Window manager booting up ...");

    // Immediately begin loading the data
    if (!(await this._stateContainer.isInitialized())) {
      await this._stateContainer.init(Object.fromEntries(this._windowState));
    }
    const tmpObject = await this._stateContainer.get();
    this._windowState = new Map();
    for (const [key, value] of Object.entries(tmpObject)) {
      if (value !== undefined) {
        this._windowState.set(key, value);
      }
    }
    this._logger.info("[Window Manager] Window Manager started.");
  }

  /**
   * This function gets called from the AppServiceContainer after boot. It
   * should begin opening the main windows, if applicable.
   */
  public maybeShowWindows(): void {
    const traySupported = checkedEnvironment().tray.supported;
    if (!this.suppressWindowOpening || !traySupported) {
      this.suppressWindowOpening = false;
      this.syncMainWindows();
    } else {
      this._logger.info(
        "[Window Manager] Application should start in tray. Not showing main window.",
      );
    }
  }

  /**
   * Listens to events emitted by the WindowManager
   *
   * @param   {string}    evt       The event to listen to
   * @param   {Function}  callback  The callback to call
   */
  on(evt: string, callback: (...args: unknown[]) => void): void {
    this._emitter.on(evt, callback);
  }

  /**
   * Removes the specified callback for the specified event
   *
   * @param   {string}    evt       The event to listen to
   * @param   {Function}  callback  The callback to call
   */
  off(evt: string, callback: (...args: unknown[]) => void): void {
    this._emitter.off(evt, callback);
  }

  /**
   * Shuts down the window manager and performs final operations
   */
  async shutdown(): Promise<void> {
    await this._stateContainer.shutdown();
  }

  /**
   * Listens to events on the main window
   */
  private _hookMainWindow(window: BrowserWindow): void {
    let documentCloseReady = false;

    // Listens to events from the window
    window.on("focus", () => {
      const key = this.getMainWindowKey(window);
      if (key !== undefined) {
        this._lastMainWindow.windowId = key;
      }
    });

    window.on("close", (event) => {
      if (documentCloseReady) {
        return;
      }

      const key = this.getMainWindowKey(window);

      if (key === undefined) {
        this._logger.error(
          "[Window Manager] A main window is being closed, but I could not find its key!",
        );
        return;
      }

      const nWindows = Object.values(this._mainWindows).length; // BrowserWindow.getAllWindows().length
      const leaveAppRunning = this.keepsSessionRunning();

      // If this is the last window open on Windows or Linux, the user intention
      // is to quit the app. To prevent the document manager from removing the
      // window from the config, we need to programmatically issue a quit event.
      // If the user has explicitly mentioned that they want to keep the app
      // running, we will only close the window here, but don't tell the
      // documents manager about it so that it keeps the document in the config.
      if (nWindows === 1 && process.platform !== "darwin") {
        if (!leaveAppRunning) {
          if (this._documents.settlesBeforeQuit()) {
            // Keep the window alive while the quit prompt is open. Letting the
            // close proceed fires window-all-closed -> a second app.quit() ->
            // a second stacked prompt, and Cancel on the prompt would leave
            // the app running with no window. Once the quit has nothing left
            // to settle, this branch no longer prevents, and the close goes
            // through. A document that holds an undecided proposal stays
            // modified and is nothing to settle: its sidecar has its text.
            event.preventDefault();
          }
          app.quit();
        } else {
          window.close();
        }
        return;
      }

      // Only close this window if it is safe to do so: a window with unsaved
      // changes shows the save-or-discard prompt first. askUserToCloseWindow drops the
      // window itself once answered, so the close it then permits comes back
      // through here with nothing left to ask about.
      event.preventDefault();
      void closeWithDocuments(window, key, this._documents, this._logger, () => {
        documentCloseReady = true;
      });
    });

    window.on("closed", () => {
      // The window has been closed -> dereference
      const key = this.getMainWindowKey(window);
      if (key === undefined) {
        this._logger.error(
          "[Window Manager] Could not dereference a main window since its key was not found!",
        );
        return;
      } else {
        if (this._lastMainWindow.windowId === key) {
          this._lastMainWindow.windowId = undefined;
        }
      }

      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
      delete this._mainWindows[key];
    });
  }

  /**
   * Returns the associated key for the provided window. Returns undefined if it
   * is not a main window
   *
   * @param   {BrowserWindow}  win  The window
   *
   * @return  {string}              The key
   */
  public getMainWindowKey(win: BrowserWindow): string | undefined {
    for (const key in this._mainWindows) {
      if (win === this._mainWindows[key]) {
        return key;
      }
    }
  }

  /**
   * Makes a BrowserWindow visible and focuses it.
   *
   * @param  {BrowserWindow}  win  The window to make visible
   */
  private _makeVisible(win: BrowserWindow): void {
    this._expectFocus(win);
    win.show();
  }

  /**
   * Notes that a window is about to take the keyboard from the window that has
   * it. That is over when a window gets the keyboard, or when this one closes.
   */
  private _expectFocus(win: BrowserWindow): void {
    if (win.isFocused()) {
      return;
    }
    this._windowsToFocus.push(
      new Promise((resolve) => {
        app.once("browser-window-focus", () => resolve());
        win.once("closed", () => resolve());
      }),
    );
  }

  /**
   * Persists the window positions to disk
   */
  private _persistWindowPositions(): void {
    this._stateContainer.set(Object.fromEntries(this._windowState));
  }

  /**
   * Returns a sanitised, ready to use WindowPosition, either from the saved
   * window states, or a brand new one. If no window position was found, a new
   * one will be created using the given default size.
   *
   * @param   {string}                   stateId      The window state to find
   * @param   {Electron.Rectangle|null}  defaultSize  An optional size. If null, will use half the screen.
   *
   * @return  {WindowPosition}                        A sanitised WindowPosition
   */
  private _retrieveWindowPosition(
    stateId: string,
    defaultSize: Electron.Rectangle | null,
  ): WindowPosition {
    const existingPosition = this._windowState.get(stateId);
    if (existingPosition === undefined) {
      // Generate a default window position
      const { workArea, id } = screen.getPrimaryDisplay();
      const defaultPosition: WindowPosition = {
        // Some displays begin at a y > 0 and/or x > 0
        y: workArea.y + workArea.height * 0.25,
        x: workArea.x + workArea.width * 0.25,
        width: workArea.width / 2,
        height: workArea.height / 2,
        lastDisplayId: id,
        isMaximised: false,
      };

      // If a defaultSize was passed, override the properties
      if (defaultSize !== null) {
        defaultPosition.y = defaultSize.y;
        defaultPosition.x = defaultSize.x;
        defaultPosition.width = defaultSize.width;
        defaultPosition.height = defaultSize.height;
      }

      this._updateWindowPosition(stateId, defaultPosition);
    } else {
      // We already have a position in our map, so retrieve, sanitize, and return.
      this._updateWindowPosition(stateId, existingPosition); // Sanitize the position
    }

    // At this point we will definitely have a WindowPosition for this window.
    return this._windowState.get(stateId)!;
  }

  /**
   * Takes a WindowPosition and sets it for the window identified by stateId, after
   * sanitizing the window position correctly.
   *
   * @param   {string}          stateId   The unique stateId of the window, not to be confused with Electron's window ID.
   * @param   {WindowPosition}  position  The window position to be set.
   */
  private _updateWindowPosition(stateId: string, position: WindowPosition): void {
    // First a fallback display
    let { id, workArea } = screen.getPrimaryDisplay();

    // Then try to find the correct display
    const allDisplays = screen.getAllDisplays();
    for (const display of allDisplays) {
      if (display.id === position.lastDisplayId) {
        // Wonderful
        id = display.id;
        workArea = display.workArea;
        break;
      }
    }

    position.lastDisplayId = id;

    // Make sure that all bounds are still good to go
    if (position.width > workArea.width) {
      position.width = workArea.width;
    }

    if (position.height > workArea.height) {
      position.height = workArea.height;
    }

    const positionRight = position.x + position.width;
    const positionBottom = position.y + position.height;
    const workAreaRight = workArea.x + workArea.width;
    const workAreaBottom = workArea.y + workArea.height;

    if (position.x < workArea.x) {
      position.x = workArea.x;
    }

    if (position.y < workArea.y) {
      position.y = workArea.y;
    }

    if (positionRight > workAreaRight) {
      position.x -= positionRight - workAreaRight;
    }

    if (positionBottom > workAreaBottom) {
      position.y -= positionBottom - workAreaBottom;
    }

    position.isMaximised = position.width === workArea.width && position.height === workArea.height;

    // Finally, overwrite the position we have.
    this._windowState.set(stateId, position);
    this._persistWindowPositions();
  }

  /**
   * This function hooks a callback to various resizing events of the provided
   * window in order to update the provided configuration object in-place.
   *
   * @param   {BrowserWindow}   window  The window to hook
   * @param   {WindowPosition}  conf    The configuration to update
   */
  private _hookWindowResize(window: BrowserWindow, stateId: string): void {
    const callback = (): void => {
      const { id } = screen.getDisplayMatching(window.getBounds());

      const newPosition: WindowPosition = {
        ...window.getBounds(),
        lastDisplayId: id,
        isMaximised: window.isMaximized(),
      };

      this._updateWindowPosition(stateId, newPosition);
      sendIPCMessage(window.webContents, "window-controls", {
        command: "get-maximised-status",
        payload: window.isMaximized(),
      });
    };

    window.on("resize", callback);
    window.on("move", callback);
    window.on("maximize", callback);
    window.on("unmaximize", callback);
  }

  /**
   * Whether the session stays in the notification area when its last window
   * closes: the setting `system.leaveAppRunning` of the author, or a start
   * with `--launch-minimized`. The option holds for its own start and is not
   * a setting. A desktop without a notification area keeps no session.
   */
  public keepsSessionRunning(): boolean {
    return (
      checkedEnvironment().tray.supported &&
      (this._config.get("system.leaveAppRunning") || this._launchedMinimized)
    );
  }

  /**
   * The author asks for the window of the session: a click on the tray icon
   * or a second start of the application. After a start in the notification
   * area this opens the windows of the session.
   */
  public activate(): void {
    this.suppressWindowOpening = false;
    this.syncMainWindows(); // Ensure all main windows are there
    this.showAnyWindow(); // Ensure at least one window is actually visible
  }

  /**
   * Synchronizes the open main windows with the documents manager.
   */
  private syncMainWindows(): void {
    if (this.suppressWindowOpening) {
      this._logger.info(
        "[Window Manager] Received request to synchronize windows, but the app is still in tray mode.",
      );
      return;
    }

    // Remove main windows that are no longer in the document manager
    const documentKeys = this._documents.windowKeys();
    for (const key in this._mainWindows) {
      if (!documentKeys.includes(key)) {
        this._mainWindows[key].close();
      }
    }

    for (const key of documentKeys) {
      if (key in this._mainWindows) {
        this._makeVisible(this._mainWindows[key]);
        continue;
      }

      const stateId = `main-${key}`;

      // Then deal with all windows that are not yet visible
      const { workArea } = screen.getPrimaryDisplay();
      const windowConfiguration = this._retrieveWindowPosition(stateId, {
        y: workArea.y,
        x: workArea.x,
        width: workArea.width,
        height: workArea.height,
      });

      const win = createMainWindow(
        key,
        this._logger,
        this._config,
        this._documents,
        windowConfiguration,
      );
      this._expectFocus(win);
      this._hookMainWindow(win);
      this._hookWindowResize(win, stateId);
      this._mainWindows[key] = win;
    }

    if (this._documents.windowCount() === 0) {
      // There must be always at least one window
      this._documents.newWindow();
    }
  }

  /**
   * Shows any window. If none are open, the main window will be opened and
   * shown. NOTE: If `suppressWindowOpening` is true, it will not show windows.
   */
  showAnyWindow(): void {
    if (BrowserWindow.getFocusedWindow() !== null) {
      return; // We already have a focused window
    }

    const windows = BrowserWindow.getAllWindows();
    if (windows.length === 0) {
      this.syncMainWindows();
    } else {
      this._makeVisible(windows[0]);
    }
  }

  /**
   * Sends a message to the main windows `windowIds` that have a working
   * renderer. When none of them has one, the main window that the author
   * used last gets the message.
   */
  tellMainWindows<C extends keyof IpcBroadcastContracts>(
    windowIds: readonly string[],
    channel: C,
    ...args: IpcBroadcastArgs<C>
  ): void {
    tellMainWindows(
      windowIds.map((windowId) => this._mainWindows[windowId]),
      this.getFirstMainWindow(),
      channel,
      ...args,
    );
  }

  /**
   * Returns the main window that the author used last, or another one when
   * that window is gone.
   *
   * @return  {BrowserWindow|undefined}  The window, or undefined
   */
  getFirstMainWindow(): BrowserWindow | undefined {
    return this._mainWindowsByUse()[0];
  }

  /**
   * The open main windows, the one that the author used last first.
   */
  private _mainWindowsByUse(): BrowserWindow[] {
    const { windowId } = this._lastMainWindow;
    const open = BrowserWindow.getAllWindows().filter(
      (window) => this.getMainWindowKey(window) !== undefined,
    );
    const lastUsed = windowId === undefined ? undefined : this._mainWindows[windowId];
    return lastUsed === undefined
      ? open
      : [lastUsed, ...open.filter((window) => window !== lastUsed)];
  }

  /**
   * Displays the log window
   */
  showLogWindow(): void {
    if (this._logWindow === null) {
      const conf = this._retrieveWindowPosition("log", null);
      this._logWindow = createLogWindow(this._logger, this._config, conf);
      this._expectFocus(this._logWindow);
      this._hookWindowResize(this._logWindow, "log");

      // Dereference the window as soon as it is closed
      this._logWindow.on("closed", () => {
        this._logWindow = null;
      });
    } else {
      this._makeVisible(this._logWindow);
    }
  }

  /**
   * Displays the defaults window
   *
   * @param  {string}  preselectTab  Whether to preselect one of the tabs; this
   *                                 is effectively the URL hash fragment.
   */
  showDefaultsWindow(preselectTab?: string): void {
    if (this._assetsWindow === null) {
      const conf = this._retrieveWindowPosition("assets", null);
      this._assetsWindow = createAssetsWindow(this._logger, this._config, conf, preselectTab);
      this._expectFocus(this._assetsWindow);
      this._hookWindowResize(this._assetsWindow, "assets");

      // Dereference the window as soon as it is closed
      this._assetsWindow.on("closed", () => {
        this._assetsWindow = null;
      });
    } else {
      this._makeVisible(this._assetsWindow);
    }
  }

  /**
   * Shows the statistics window
   */
  showStatsWindow(): void {
    if (this._statsWindow === null) {
      const conf = this._retrieveWindowPosition("stats", null);
      this._statsWindow = createStatsWindow(this._logger, this._config, conf);
      this._expectFocus(this._statsWindow);
      this._hookWindowResize(this._statsWindow, "stats");

      this._statsWindow.on("closed", () => {
        this._statsWindow = null;
      });
    } else {
      this._makeVisible(this._statsWindow);
    }
  }

  /**
   * Shows the preferences window
   */
  showPreferences(target?: PreferenceNavigationTarget): void {
    const navigate = (): void => {
      if (target !== undefined && this._preferences !== null && !this._preferences.isDestroyed()) {
        sendIPCMessage(this._preferences.webContents, "preferences-navigate", target);
      }
    };
    if (this._preferences === null) {
      const { workArea } = screen.getPrimaryDisplay();
      const conf = this._retrieveWindowPosition("preferences", {
        width: 700,
        height: 800,
        x: (workArea.width - 700) / 2,
        y: (workArea.height - 800) / 2,
      });
      this._preferences = createPreferencesWindow(this._logger, this._config, conf, target);
      this._expectFocus(this._preferences);
      this._hookWindowResize(this._preferences, "preferences");

      // Dereference the window as soon as it is closed
      this._preferences.on("closed", () => {
        this._preferences = null;
      });
    } else {
      this._makeVisible(this._preferences);
      if (this._preferences.webContents.isLoading()) {
        this._preferences.webContents.once("did-finish-load", navigate);
      } else {
        navigate();
      }
    }
  }

  /**
   * Shows the About window
   */
  showAboutWindow(): void {
    if (this._aboutWindow === null) {
      const { workArea } = screen.getPrimaryDisplay();
      const conf = this._retrieveWindowPosition("about", {
        width: 600,
        height: 500,
        y: (workArea.height - 500) / 2,
        x: (workArea.width - 600) / 2,
      });
      this._aboutWindow = createAboutWindow(this._logger, this._config, conf);
      this._expectFocus(this._aboutWindow);
      this._hookWindowResize(this._aboutWindow, "about");

      // Dereference the window as soon as it is closed
      this._aboutWindow.on("closed", () => {
        this._aboutWindow = null;
      });
    } else {
      this._makeVisible(this._aboutWindow);
    }
  }

  /**
   * Shows the tag manager window
   */
  showTagManager(): void {
    if (this._tagManager === null) {
      const conf = this._retrieveWindowPosition("tag-manager", null);
      this._tagManager = createTagManagerWindow(this._logger, this._config, conf);
      this._expectFocus(this._tagManager);
      this._hookWindowResize(this._tagManager, "tag-manager");

      // Dereference the window as soon as it is closed
      this._tagManager.on("closed", () => {
        this._tagManager = null;
      });
    } else {
      this._makeVisible(this._tagManager);
    }
  }

  /**
   * Shows the paste image modal and, after closing, returns
   */
  async showPasteImageModal(startPath: string): Promise<PasteModalResult | undefined> {
    return await new Promise((resolve, reject) => {
      const firstMainWin = this.getFirstMainWindow();
      if (firstMainWin === undefined) {
        return reject(
          new Error(
            "[Window Manager] A paste image modal was requested, but there was no main window open.",
          ),
        );
      }
      this._pasteImageModal = createPasteImageModal(
        this._logger,
        this._config,
        firstMainWin,
        startPath,
      );
      this._expectFocus(this._pasteImageModal);

      let hasResolved = false;
      const forgetResult = onceSendChannel("paste-image-ready", (_event, data) => {
        // Resolve now
        resolve(data);
        hasResolved = true;
        this._pasteImageModal?.close();
      });

      // Dereference the modal as soon as it is closed.
      this._pasteImageModal.on("closed", () => {
        forgetResult(); // Not to have a dangling listener hanging around
        if (!hasResolved) {
          resolve(undefined); // Resolve with undefined to indicate that the user has aborted
        }
        this._pasteImageModal = null;
      });
    });
  }

  /**
   * Shows a message to the author (`AuthorMessages`). It waits beside the text
   * and takes no keyboard.
   *
   * @param   {AuthorMessage}  message    The message
   * @param   {AbortSignal}    withdrawn  Takes the message away
   *
   * @return  {Promise<string|undefined>}  The button that the author pressed;
   *                                       undefined for a dismissed message
   */
  async showMessage(message: AuthorMessage, withdrawn?: AbortSignal): Promise<string | undefined> {
    return await this._messages.show(message, withdrawn);
  }

  /**
   * Shows an error to the author, as `showMessage` does.
   *
   * @param   {string}  title     What failed
   * @param   {string}  message   The cause
   * @param   {string}  details   Further text that the author can read and copy
   */
  showErrorMessage(title: string, message: string, details?: string): void {
    void this.showMessage({ kind: "error", title, message, details, actions: [] });
  }

  /**
   * What the author did so far, for `authorActedSince`.
   */
  get authorActs(): number {
    return this._authorActs;
  }

  /**
   * Whether the author has done something else since `acts`: pressed a key or
   * a mouse button, or gone to another application. The result of an act comes
   * to the front by itself only until then, as the desktops have it for the
   * windows that an application opens (`_NET_WM_USER_TIME` of the Extended
   * Window Manager Hints). After that it waits in a message.
   */
  authorActedSince(acts: number): boolean {
    return this._authorActs !== acts || BrowserWindow.getFocusedWindow() === null;
  }

  /**
   * Reports an error specific to reading or writing files and directories.
   *
   * @param   {string}  title  A title for the error prompt (e.g. Error opening Workspace)
   * @param   {NodeJS.ErrnoException}  error  The error that fs threw
   */
  reportFSError(title: string, error: NodeJS.ErrnoException): void {
    const { what, why } = mapFSError(error);
    const message =
      what === undefined
        ? "There was an error accessing the file system"
        : `There was an error accessing "${what}"`;
    this.showErrorMessage(title, message, why);
  }

  /**
   * Opens the print window with the given file. A print window of another
   * file closes, and a new window opens for this one.
   *
   * @param   {string}  filePath  The file to load
   */
  showPrintWindow(filePath: string): void {
    if (this._printWindow !== null && this._printWindowFile === filePath) {
      this._makeVisible(this._printWindow);
      return;
    }
    // `close()` is asynchronous: the old window emits `closed` after the new
    // one exists, so its handler releases only its own window.
    this._printWindow?.close();
    const conf = this._retrieveWindowPosition("print", null);
    const printWindow = createPrintWindow(this._logger, this._config, filePath, conf);
    this._expectFocus(printWindow);
    this._hookWindowResize(printWindow, "print");
    this._printWindow = printWindow;
    this._printWindowFile = filePath;
    printWindow.on("closed", () => {
      if (this._printWindow === printWindow) {
        this._printWindow = null;
        this._printWindowFile = undefined;
      }
    });
  }

  /**
   * Opens the project properties window with the given directory
   *
   * @param   {string}  dirPath  The directory to load
   */
  showProjectPropertiesWindow(dirPath: string): void {
    const existingWindow = this._projectProperties.get(dirPath);
    if (existingWindow === undefined) {
      const conf = this._retrieveWindowPosition("project-properties", null);
      const newWindow = createProjectPropertiesWindow(this._logger, this._config, conf, dirPath);
      this._expectFocus(newWindow);
      this._projectProperties.set(dirPath, newWindow);
      this._hookWindowResize(newWindow, "project-properties");

      // Dereference the window as soon as it is closed
      newWindow.on("closed", () => {
        this._projectProperties.delete(dirPath);
      });
    } else {
      this._makeVisible(existingWindow);
    }
  }

  /**
   * Opens the updater window
   */
  showUpdateWindow(): void {
    if (this._updateWindow === null) {
      const { workArea } = screen.getPrimaryDisplay();
      const conf = this._retrieveWindowPosition("updater", {
        width: 300,
        height: 500,
        x: (workArea.height - 500) / 2,
        y: (workArea.width - 300) / 2,
      });
      this._updateWindow = createUpdateWindow(this._logger, this._config, conf);
      this._expectFocus(this._updateWindow);
      this._hookWindowResize(this._updateWindow, "updater");

      this._updateWindow.on("closed", () => {
        this._updateWindow = null;
      });
    } else {
      this._makeVisible(this._updateWindow);
    }
  }

  /**
   * Sets the main window's modification flag
   *
   * @param   {boolean}  modificationState  Whether to indicate a modification
   */
  setModified(windowId: string, modificationState: boolean): void {
    if (windowId in this._mainWindows && process.platform === "darwin") {
      this._mainWindows[windowId].setDocumentEdited(modificationState);
    }
  }

  // ######################### DIALOG BOXES ####################################

  /**
   * Asks the user for confirmation whether to replace an opened file with a
   * newer version.
   *
   * @param {string}   filename The filename to be displayed.
   * @return {boolean} True if the file should be replaced
   */
  async shouldReplaceFile(filePath: string): Promise<boolean> {
    const firstMainWin = this.getFirstMainWindow();
    if (firstMainWin === undefined) {
      // If the main window is not open, there is no sense in showing this
      // box, as the file is not really "open". It will be shown once a new
      // main window is opened, but then the file contents will be loaded from
      // disk either way.
      return true;
    }

    const filename = path.basename(filePath);

    return await shouldReplaceFileDialog(this._config, firstMainWin, filename);
  }

  /**
   * Ask whether or not the user wants to replace a certain file.
   * @param   {string} filename The filename that should be contained in the message
   * @return  {boolean}         Resolves with true if the file should be overwritten
   */
  async shouldOverwriteFile(filename: string): Promise<boolean> {
    const firstMainWin = this.getFirstMainWindow();
    if (firstMainWin === undefined) {
      return false;
    }

    return await shouldOverwriteFileDialog(firstMainWin, filename);
  }

  /**
   * Ask whether or not the user wants to close all open workspaces or files
   *
   * @param   {'workspace'|'file'} rootType The type of the roots being closed.
   *
   * @return  {boolean}  Resolves with `true` if the roots should be closed
   */
  async shouldCloseAll(rootType: "workspace" | "file"): Promise<boolean> {
    const firstMainWin = this.getFirstMainWindow();
    if (firstMainWin === undefined) {
      return false;
    }

    return await shouldCloseAllDialog(firstMainWin, rootType);
  }

  /**
   * Asks the user whether or not to persist or drop changes to their files. It
   * returns the ID of the clicked button in the message box, which is 0 to
   * simply drop changes, 1 to abort closing in order to save.
   *
   * @param   {string}              [detail]  An optional string to display in the
   *                                          `detail` section of the dialogue.
   *
   * @return  {Promise<Electron.MessageBoxReturnValue>}  Returns the message box results
   */
  async askSaveChanges(detail?: string): Promise<Electron.MessageBoxReturnValue> {
    const firstMainWin = this.getFirstMainWindow();
    if (firstMainWin === undefined) {
      throw new Error("Could not ask to save changes: No main window was open!");
    }
    return await askSaveChanges(firstMainWin, detail);
  }

  /**
   * Asks whether to export documents with references that have no target. The
   * search for them takes a while, so the question is a message.
   *
   * @param   {string[]}          references  One line for each reference
   *
   * @return  {Promise<boolean>}              Whether the export goes on
   */
  async askExportAnyway(references: string[]): Promise<boolean> {
    const goOn = trans("Export anyway");
    const answer = await this.showMessage({
      kind: "error",
      title: trans("Undefined references"),
      message:
        references.length === 1
          ? trans("One reference has no target. The export will show its key in place of it.")
          : trans(
              "%s references have no target. The export will show their keys in place of them.",
              references.length,
            ),
      details: references.join("\n"),
      actions: [goOn],
    });
    return answer === goOn;
  }

  /**
   * Show the dialog for choosing a directory
   * @return {string[]} An array containing all selected paths.
   */
  async askDir(
    title: string,
    win?: BrowserWindow | null,
    buttonLabel?: string,
    message?: string,
  ): Promise<string[]> {
    if (win != null) {
      return await askDirectoryDialog(this._config, win, title, buttonLabel, message);
    } else {
      const firstMainWin = this.getFirstMainWindow();
      if (firstMainWin === undefined) {
        throw new Error("Could not ask user for directory: No main window open!");
      }
      return await askDirectoryDialog(this._config, firstMainWin, title, buttonLabel, message);
    }
  }

  /**
   * Shows the dialog for importing files from the disk.
   *
   * @param  {FileFilter[]|null}   [filters=null]    An array of extension filters.
   * @param  {boolean}             [multiSel=false]  Determines if multiple files are allowed
   * @param  {string?}             startdir          Optional start directory override
   * @param  {BrowserWindow|null}  [win]             An optional window to attach to
   *
   * @return {string[]}                              An array containing all selected files.
   */
  async askFile(
    filters: FileFilter[] | null = null,
    multiSel: boolean = false,
    win?: BrowserWindow | null,
  ): Promise<string[]> {
    if (win != null) {
      return await askFileDialog(this._config, win, filters, multiSel);
    } else {
      const firstMainWin = this.getFirstMainWindow();
      if (firstMainWin === undefined) {
        throw new Error("Could not ask user for file: No main window open!");
      }
      return await askFileDialog(this._config, firstMainWin, filters, multiSel);
    }
  }

  /**
   * Allows the user to save a file.
   *
   * @param   {string}              fileOrPathName   Either an absolute path (in
   *                                                 which case the directory will
   *                                                 be set as the starting
   *                                                 directory) or just a filename,
   *                                                 in which case the last known
   *                                                 dialogPaths.askFileDialog path
   *                                                 will be used.
   * @param   {BrowserWindow|null}  win              The window to attach to
   *
   * @return  {Promise<string|undefined>}            Resolves with a path or undefined
   */
  async saveFile(fileOrPathName: string, win?: BrowserWindow | null): Promise<string | undefined> {
    if (win != null) {
      return await saveFileDialog(this._logger, this._config, win, fileOrPathName);
    } else {
      const firstMainWin = this.getFirstMainWindow();
      if (firstMainWin === undefined) {
        throw new Error("Could not ask user to save: No main window open!");
      }
      return await saveFileDialog(this._logger, this._config, firstMainWin, fileOrPathName);
    }
  }
}
