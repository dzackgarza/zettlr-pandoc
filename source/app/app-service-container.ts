/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        AppServiceContainer class
 * CVM-Role:        Controller
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The application service container holds references to
 *                  singleton instances of every service provider.
 *
 * END HEADER
 */

import type { StoreWriteFailureHandler } from "@common/modules/persistent-data-container";
import broadcastIPCMessage from "@common/util/broadcast-ipc-message";
import { installedTranslationDirectories } from "@common/util/enum-lang-files";
import { installErrorReporter } from "@common/util/error-reporting";
import { askTikzFigures } from "@common/workspace-connection/tikz-figure-requests";
import AgentHTTPProvider, { type AgentApiHost } from "@providers/agent-api/http-server";
// Providers
import AppearanceProvider from "@providers/appearance";
import AssetsProvider, { BUNDLED_EXPORT_MATHJAX, BUNDLED_EXPORT_REVEALJS } from "@providers/assets";
import CiteprocProvider, {
  BUNDLED_DATABASE_LOADER_THREAD,
  BUNDLED_LOCALE_DIRECTORY,
} from "@providers/citeproc";
import CommandProvider from "@providers/commands";
import ConfigProvider from "@providers/config";
import CssProvider from "@providers/css";
import DocumentLintProvider from "@providers/document-lint";
import DocumentManager from "@providers/documents";
import FSAL from "@providers/fsal";
import LinkProvider from "@providers/links";
import LogProvider from "@providers/log";
import MenuProvider from "@providers/menu";
import type ProviderContract from "@providers/provider-contract";
import RecentDocumentsProvider from "@providers/recent-docs";
import ReferenceProvider from "@providers/references";
import TagProvider from "@providers/tags";
import TargetProvider from "@providers/targets";
import TrayProvider from "@providers/tray";
import UpdateProvider, { releaseLocations } from "@providers/updates";
import WindowProvider from "@providers/windows";
import WorkspaceServiceProvider from "@providers/workspace-service";
import { app, dialog } from "electron";
import path from "path";
import { trans } from "source/common/i18n-main";
import PACKAGE_JSON from "../../package.json";
import LongRunningTaskProvider from "./service-providers/long-running-tasks";
import { SearchProvider } from "./service-providers/search";
import { showStoreWriteFailure } from "./util/show-store-write-failure";
import { closeSplashScreen, showSplashScreen, updateSplashScreen } from "./util/splash-screen";

// We need module-global variables so that garbage collect won't shut down the
// providers before the app is shut down.
let appServiceContainer: AppServiceContainer | undefined;

// TODO: This function makes no sense in this module; find a better place!
/**
 * Retrieve the single App Service Container.
 *
 * @return  {AppServiceContainer}  The app service container.
 */
export function getAppServiceContainer(): AppServiceContainer {
  if (appServiceContainer === undefined || !appServiceContainer.isBooted) {
    throw new Error("Do not access the app service container before boot");
  }

  return appServiceContainer;
}

/**
 * Returns true after the app service container is booted.
 *
 * @return  {boolean}  Whether the app service container is booted.
 */
export function isAppServiceContainerReady(): boolean {
  return appServiceContainer !== undefined && appServiceContainer.isBooted;
}

export function setAppServiceContainer(container: AppServiceContainer) {
  appServiceContainer = container;
}

export class AppServiceContainer {
  private readonly _appearanceProvider: AppearanceProvider;
  private readonly _assetsProvider: AssetsProvider;
  private readonly _citeprocProvider: CiteprocProvider;
  private readonly _commandProvider: CommandProvider;
  private readonly _configProvider: ConfigProvider;
  private readonly _cssProvider: CssProvider;
  private readonly _linkProvider: LinkProvider;
  private readonly _logProvider: LogProvider;
  private readonly _menuProvider: MenuProvider;
  private readonly _recentDocsProvider: RecentDocumentsProvider;
  private readonly _referenceProvider: ReferenceProvider;
  private readonly _documentLintProvider: DocumentLintProvider;
  private readonly _tagProvider: TagProvider;
  private readonly _targetProvider: TargetProvider;
  private readonly _trayProvider: TrayProvider;
  private readonly _updateProvider: UpdateProvider;
  private readonly _windowProvider: WindowProvider;
  private readonly _workspaceService: WorkspaceServiceProvider;
  private readonly _fsal: FSAL;
  private readonly _documentManager: DocumentManager;
  private readonly _agentHTTPProvider: AgentHTTPProvider;
  private readonly _lrtProvider: LongRunningTaskProvider;
  private readonly _searchProvider: SearchProvider;
  private _isBooted: boolean;

  constructor() {
    // NOTE: We need to instantiate the providers according to their dependence
    // on other providers.
    this._isBooted = false;

    // First section: Crucial providers
    this._logProvider = new LogProvider();
    installErrorReporter((message, details) => {
      this._logProvider.error(message, details);
    });
    // A provider made before the window provider tells the author of a
    // failed write through it; the write happens after this constructor.
    const onStoreWriteFailure: StoreWriteFailureHandler = (filePath, failure) => {
      showStoreWriteFailure(this._logProvider, this._windowProvider, filePath, failure);
    };
    this._configProvider = new ConfigProvider(
      this._logProvider,
      installedTranslationDirectories(),
      onStoreWriteFailure,
    );
    this._workspaceService = new WorkspaceServiceProvider(
      this._logProvider,
      this._configProvider,
      {
        userData: app.getPath("userData"),
        home: app.getPath("home"),
        translationDirectories: installedTranslationDirectories(),
      },
      onStoreWriteFailure,
      (title, message, contents) => {
        this._windowProvider.showErrorMessage(title, message, contents);
      },
    );
    this._lrtProvider = new LongRunningTaskProvider(this._logProvider); // Not really crucial, but the FSAL needs access
    this._fsal = new FSAL(this._logProvider, this._configProvider, this._lrtProvider);

    // Now according to their dependencies
    this._recentDocsProvider = new RecentDocumentsProvider(this._logProvider, this._configProvider);
    this._assetsProvider = new AssetsProvider(
      this._logProvider,
      this._configProvider,
      BUNDLED_EXPORT_MATHJAX,
      BUNDLED_EXPORT_REVEALJS,
    );
    this._cssProvider = new CssProvider(this._logProvider);

    this._appearanceProvider = new AppearanceProvider(this._logProvider, this._configProvider);

    this._targetProvider = new TargetProvider(this._logProvider, this._fsal, onStoreWriteFailure);
    this._linkProvider = new LinkProvider(this._logProvider, this._configProvider, this._fsal);
    // The document provider accesses only the FSAL in its constructor
    this._documentManager = new DocumentManager(this);
    // The search provider reads open buffers through the document authority
    // and replaces through it, so it is constructed after it.
    this._searchProvider = new SearchProvider(
      this._logProvider,
      this._fsal,
      this._configProvider,
      this._documentManager,
      app.getPath("userData"),
    );
    // The references provider reads live buffers through the document
    // authority (issue #53), so it is constructed right after it; the
    // manager reaches back through the container's references getter at
    // runtime only, never during construction.
    this._referenceProvider = new ReferenceProvider(
      this._logProvider,
      this._fsal,
      this._documentManager,
      () => this._configProvider.get().references.authorityReportDebounceMs,
      app.getPath("userData"),
    );
    this._documentLintProvider = new DocumentLintProvider({
      log: this._logProvider,
      config: this._configProvider,
      buffers: this._documentManager,
      references: this._referenceProvider,
      links: this._linkProvider,
      fsal: this._fsal,
      tikzFigures: {
        check: async (request, signal) =>
          await askTikzFigures(
            this._workspaceService,
            { command: "check", payload: request },
            signal,
          ),
        templateHash: async () =>
          await askTikzFigures(this._workspaceService, { command: "template-hash" }),
      },
      lrt: this._lrtProvider,
      homeDirectory: app.getPath("home"),
      env: process.env,
      userDataDirectory: app.getPath("userData"),
      onDrain: () => {
        broadcastIPCMessage("document-lint-changed");
      },
    });
    this._tagProvider = new TagProvider(
      this._logProvider,
      this._documentManager,
      this._configProvider,
      this._fsal,
      onStoreWriteFailure,
    );
    this._windowProvider = new WindowProvider(
      this._logProvider,
      this._configProvider,
      this._documentManager,
    );

    this._citeprocProvider = new CiteprocProvider(
      this._logProvider,
      this._configProvider,
      BUNDLED_LOCALE_DIRECTORY,
      BUNDLED_DATABASE_LOADER_THREAD,
    );
    this._agentHTTPProvider = new AgentHTTPProvider(
      this._logProvider,
      this._documentManager,
      this,
      { homeDirectory: app.getPath("home"), env: process.env },
      this._citeprocProvider,
    );
    this._trayProvider = new TrayProvider(
      this._logProvider,
      this._configProvider,
      this._windowProvider,
    );

    // The command provider only needs the container for running the commands,
    // none of which will run during the boot cycle.
    this._commandProvider = new CommandProvider(this);
    this._menuProvider = new MenuProvider(
      this._logProvider,
      this._configProvider,
      this._recentDocsProvider,
      this._commandProvider,
      this._windowProvider,
      this._documentManager,
    );
    this._updateProvider = new UpdateProvider(
      this._logProvider,
      this._configProvider,
      this._windowProvider,
      releaseLocations(PACKAGE_JSON.homepage),
    );
  }

  /**
   * Boots up all service providers which need to be ready before the
   * application can be used.
   */
  async boot(): Promise<void> {
    // NOTE: We need to boot the providers in roughly the same order as we
    // instantiate them to ensure that their boot functions work properly. We
    // can't do this in the exact same order, because the dependencies are only
    // required for the variables, while the boot function may access them in
    // different order.

    await this._informativeBoot(this._logProvider, "LogProvider");
    // We boot the CSS provider very early just so that it can create the CSS
    // file. This is not really critical, but prevents an error upon first start
    // when the onboarding dialog is shown by the ConfigProvider, which will
    // request the custom CSS file.
    await this._informativeBoot(this._cssProvider, "CSSProvider");
    await this._informativeBoot(this._configProvider, "ConfigProvider");
    await this._informativeBoot(this._workspaceService, "WorkspaceService");

    // If the booting isn't done after 1 second, begin displaying a splash
    // screen to indicate to the user that things are happening, even if the
    // main window(s) don't yet show. NOTE: We have to defer showing the splash
    // screen until AFTER the config provider has been booted, as that one may
    // show an onboarding window.
    const timeout = setTimeout(() => {
      showSplashScreen(this.log);
    }, 1000);

    await this._informativeBoot(this._fsal, "FSAL");

    await this._informativeBoot(this._recentDocsProvider, "RecentDocsProvider");
    await this._informativeBoot(this._assetsProvider, "AssetsProvider");

    await this._informativeBoot(this._appearanceProvider, "AppearanceProvider");

    // Reindex every file if necessary. Needs to come after appearance provider
    // and CSS provider (due to splashscreen), and before anything that accesses
    // the FSAL.

    await this.fsal.reindexFiles((absPath, currentPercent) => {
      updateSplashScreen(trans("Indexing %s…", path.basename(absPath)), currentPercent);
    });

    await this._informativeBoot(this._targetProvider, "TargetProvider");
    await this._informativeBoot(this._linkProvider, "LinkProvider");
    await this._informativeBoot(this._referenceProvider, "ReferenceProvider");
    await this._informativeBoot(this._searchProvider, "SearchProvider");

    // Boot the commands before the window provider to ensure the handler for
    // application requests from windows is registered before any window opens
    await this._informativeBoot(this._commandProvider, "CommandProvider");
    await this._informativeBoot(this._windowProvider, "WindowManager");

    await this._informativeBoot(this._tagProvider, "TagProvider");
    await this._informativeBoot(this._trayProvider, "TrayProvider");
    await this._informativeBoot(this._citeprocProvider, "CiteprocProvider");

    await this._informativeBoot(this._documentManager, "DocumentManager");
    await this._informativeBoot(this._documentLintProvider, "DocumentLintProvider");
    await this._informativeBoot(this._agentHTTPProvider, "AgentHTTPProvider");
    await this._informativeBoot(this._menuProvider, "MenuProvider");
    await this._informativeBoot(this._updateProvider, "UpdateProvider");

    await this._informativeBoot(this._lrtProvider, "Long-Running Tasks Provider");

    this._menuProvider.set(); // TODO

    this.log.info("[AppServiceContainer] Boot successful!");
    this._isBooted = true;

    // Now that the config provider is definitely set up, let's see if we
    // should copy the interactive tutorial to the documents directory.
    if (this.config.isFirstStart()) {
      this.log.info("[AppServiceContainer] Copying over the interactive tutorial!");
      this.commands
        .run("tutorial-open", undefined)
        .catch((err) => this.log.error("[AppServiceContainer] Could not open tutorial", err));
    }

    clearTimeout(timeout);
    closeSplashScreen();

    // After everything has been booted up, show the windows
    this.windows.maybeShowWindows();
  }

  public get isBooted() {
    return this._isBooted;
  }

  // Getters for the various providers
  public get appearance(): AppearanceProvider {
    return this._appearanceProvider;
  }
  public get assets(): AssetsProvider {
    return this._assetsProvider;
  }
  public get citeproc(): CiteprocProvider {
    return this._citeprocProvider;
  }
  public get config(): ConfigProvider {
    return this._configProvider;
  }
  public get css(): CssProvider {
    return this._cssProvider;
  }
  public get links(): LinkProvider {
    return this._linkProvider;
  }
  public get log(): LogProvider {
    return this._logProvider;
  }
  public get menu(): MenuProvider {
    return this._menuProvider;
  }
  public get recentDocs(): RecentDocumentsProvider {
    return this._recentDocsProvider;
  }
  public get references(): ReferenceProvider {
    return this._referenceProvider;
  }
  public get documentLint(): DocumentLintProvider {
    return this._documentLintProvider;
  }
  public get search(): SearchProvider {
    return this._searchProvider;
  }
  public get tags(): TagProvider {
    return this._tagProvider;
  }
  public get targets(): TargetProvider {
    return this._targetProvider;
  }
  public get tray(): TrayProvider {
    return this._trayProvider;
  }
  public get updates(): UpdateProvider {
    return this._updateProvider;
  }
  public get windows(): WindowProvider {
    return this._windowProvider;
  }
  public get workspaceService(): WorkspaceServiceProvider {
    return this._workspaceService;
  }
  public get fsal(): FSAL {
    return this._fsal;
  }
  /** The FSAL slice the Agent API's workspace-entry routes call. */
  public get workspaceFsal(): AgentApiHost["workspaceFsal"] {
    return {
      isDir: this._fsal.isDir.bind(this._fsal),
      readDirectoryRecursively: this._fsal.readDirectoryRecursively.bind(this._fsal),
      createDir: this._fsal.createDir.bind(this._fsal),
      createFile: this._fsal.createFile.bind(this._fsal),
    };
  }
  public get documents(): DocumentManager {
    return this._documentManager;
  }
  public get agentHTTP(): AgentHTTPProvider {
    return this._agentHTTPProvider;
  }
  public get commands(): CommandProvider {
    return this._commandProvider;
  }
  public get lrt(): LongRunningTaskProvider {
    return this._lrtProvider;
  }

  /**
   * Prepares quitting the app by shutting down the service providers
   */
  async shutdown(): Promise<void> {
    await this._safeShutdown(this._lrtProvider, "Long-running Task Provider");
    await this._safeShutdown(this._commandProvider, "CommandProvider");
    await this._safeShutdown(this._agentHTTPProvider, "AgentHTTPProvider");
    await this._safeShutdown(this._documentLintProvider, "DocumentLintProvider");
    await this._safeShutdown(this._documentManager, "DocumentManager");
    await this._safeShutdown(this._fsal, "FSAL");

    await this._safeShutdown(this._windowProvider, "WindowManager");
    await this._safeShutdown(this._trayProvider, "TrayProvider");
    await this._safeShutdown(this._updateProvider, "UpdateProvider");
    await this._safeShutdown(this._cssProvider, "CSSProvider");
    await this._safeShutdown(this._targetProvider, "TargetProvider");
    await this._safeShutdown(this._linkProvider, "LinkProvider");
    await this._safeShutdown(this._referenceProvider, "ReferenceProvider");
    await this._safeShutdown(this._tagProvider, "TagProvider");
    await this._safeShutdown(this._searchProvider, "SearchProvider");
    await this._safeShutdown(this._menuProvider, "MenuProvider");
    await this._safeShutdown(this._recentDocsProvider, "RecentDocsProvider");
    await this._safeShutdown(this._citeprocProvider, "CiteprocProvider");
    await this._safeShutdown(this._assetsProvider, "AssetsProvider");
    await this._safeShutdown(this._appearanceProvider, "AppearanceProvider");
    await this._safeShutdown(this._workspaceService, "WorkspaceService");
    await this._safeShutdown(this._configProvider, "ConfigProvider");
    await this._safeShutdown(this._logProvider, "LogProvider");
    this._isBooted = false;
  }

  /**
   * A utility function to safely shut down providers. (If one throws an error
   * all others still should be able to shut down)
   *
   * @param  {ProviderContract}  provider  The provider to shut down
   */
  private async _safeShutdown<T extends ProviderContract>(
    provider: T,
    displayName: string,
  ): Promise<void> {
    try {
      await provider.shutdown();
    } catch (err: unknown) {
      const title = `Error shutting down ${displayName}`;
      const message = `Could not shut down ${displayName}: ${err instanceof Error ? err.message : "unknown error"}`;
      dialog.showErrorBox(title, message);
      this._logProvider.error(`[AppServiceContainer] ${message}`, err);
    }
  }

  /**
   * Similar to safeShutdown, this utility function provides a similar
   * experience during boot. The only difference is that errors won't be caught
   * here, since an error in any provider indicates that it is not safe to
   * continue to boot the app.
   *
   * @param  {ProviderContract}  provider  The provider to boot
   */
  private async _informativeBoot<T extends ProviderContract>(
    provider: T,
    displayName: string,
  ): Promise<void> {
    try {
      const start = performance.now();
      updateSplashScreen(trans("Booting %s…", displayName), 0);
      await provider.boot();
      this._logProvider.verbose(
        `[AppServiceContainer] Booted ${displayName} in ${Math.round(performance.now() - start)}ms`,
      );
    } catch (err: unknown) {
      const title = `Error starting ${displayName}`;
      const message = `Could not start ${displayName}: ${err instanceof Error ? err.message : "unknown error"}`;
      // The box stops the main process until the author answers it, and the
      // app exits after it: the cause is in the logfile before the box shows.
      this._logProvider.error(`[AppServiceContainer] ${message}`, err);
      await this._logProvider.flush();
      dialog.showErrorBox(title, message);
      throw err; // Re-Throw since we need to quit the app now.
    }
  }
}
