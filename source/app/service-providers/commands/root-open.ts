/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        RootOpen command
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This command handles opening root files or workspaces.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import { CODE_EXT } from "@common/util/file-extention-checks";
import { ignorePath } from "@common/util/ignore-path";
import { type DirDescriptor } from "@dts/common/fsal";
import { MD_EXT } from "@dzack/pandoc-editor/util/file-extension";
import { app } from "electron";
import type { AppServiceContainer } from "source/app/app-service-container";
import { canonicalPath } from "source/app/util/real-path";
import ZettlrCommand from "./zettlr-command";

export default class RootOpen extends ZettlrCommand {
  constructor(app: AppServiceContainer) {
    super(app);
  }

  /**
   * Opens new roots. If called using 'roots-add' it will only open the provided
   * roots. If called using either 'root-open-files' or 'root-open-workspaces'
   * it will ask the user to select paths.
   *
   * @param  {string}   evt    The event name
   * @param  {string[]} roots  Optionally a list of roots to also add
   *
   * @return {Promise<boolean>} Resolves with a boolean
   */
  async run(evt: string, roots: string[] = []): Promise<boolean> {
    // The caller can run this command using 'roots-add' to simply add a few
    // roots to the application without prompting the user
    if (evt === "root-open-files") {
      roots.push(...(await this.openFiles()));
    } else if (evt === "root-open-workspaces") {
      roots.push(...(await this.openWorkspaces()));
    }

    await this.handleAddRoots(roots);
    return true;
  }

  /**
   * Asks the user to provide paths to files which should be opened
   *
   * @return  {<Promise><string>[]}  The selected paths
   */
  private async openFiles(): Promise<string[]> {
    // The user wants to open another file or directory.
    const filter = [
      {
        name: trans("Markdown Files"),
        extensions: MD_EXT.map((x) => x.slice(1)),
      },
      {
        name: trans("Code Files"),
        extensions: CODE_EXT.map((x) => x.slice(1)),
      },
    ];

    return await this._app.windows.askFile(filter, true);
  }

  /**
   * Asks the user to provide paths to workspaces which should be opened
   *
   * @return  {Promise<string>[]}  The selected paths
   */
  private async openWorkspaces(): Promise<string[]> {
    return await this._app.windows.askDir(trans("Open workspace"), null);
  }

  /**
   * Why a folder cannot be a workspace, or undefined when it can be one.
   *
   * @param   {string}  folder  The absolute path of the folder
   *
   * @return  {string|undefined}  The cause of the refusal
   */
  private workspaceRefusal(folder: string): string | undefined {
    if (folder === app.getPath("home")) {
      return trans("the home folder cannot be a workspace");
    }
    if (ignorePath(folder)) {
      return trans("the app hides a folder of its path");
    }
    return undefined;
  }

  /**
   * Handles a list of files and folders that the user in any way wants to add
   * to the app.
   *
   * @param  {string[]} pathlist An array of absolute paths
   */
  private async handleAddRoots(pathlist: string[]): Promise<void> {
    // As long as it's not a forbidden file or ignored directory, add it.
    if (pathlist.length === 0) {
      return; // No need to add anything
    }

    let newFile = null;
    let newDir: undefined | DirDescriptor;
    let rootsChanged = false;

    // Make sure there's at least one window
    if (this._app.documents.windowCount() === 0) {
      this._app.documents.newWindow();
    }

    // Always open these files in the focused main window OR the first one
    const firstWin = this._app.windows.getFirstMainWindow();
    const winKey =
      firstWin !== undefined
        ? (this._app.windows.getMainWindowKey(firstWin) ?? this._app.documents.windowKeys()[0])
        : this._app.documents.windowKeys()[0];

    const leafId = this._app.documents.leafIds(winKey)[0];
    const refusals: string[] = [];

    for (const requestedPath of pathlist) {
      // A root and its documents are named by their real paths (#57).
      const absPath = await canonicalPath(requestedPath);
      const isFile = await this._app.fsal.isFile(absPath);
      const isDir = await this._app.fsal.isDir(absPath);
      if (!isFile && !isDir) throw new Error(`Cannot open missing path: ${absPath}`);
      const refusal = isDir ? this.workspaceRefusal(absPath) : undefined;
      if (refusal !== undefined) {
        refusals.push(trans("Could not open %s: %s.", absPath, refusal));
        continue;
      }
      // First check if this thing is already added. If so, simply write
      // the existing file/dir into the newFile/newDir vars. They will be
      // opened accordingly.
      if (
        isFile &&
        (newFile = await this._app.fsal.getDescriptorForAnySupportedFile(absPath)) !== undefined
      ) {
        // Open the file immediately
        await this._app.documents.openFile(winKey, leafId, newFile.path, true);
        // Also set the newDir variable so that Zettlr will automatically
        // navigate to the directory. The directory of the latest file will
        // remain open afterwards.
        newDir = await this._app.fsal.getAnyDirectoryDescriptor(newFile.dir);
      } else if (isDir && this._app.config.get().app.openWorkspaces.includes(absPath)) {
        // Do nothing
      } else {
        // The path is not yet loaded -> load it now. NOTE: Adding a path will
        // automatically load it if it was a directory.
        const addedToConfig = this._app.config.addPath(absPath);
        if (!addedToConfig) {
          throw new Error(`Could not open ignored root: ${absPath}`);
        }
        rootsChanged = true;

        if (!isFile) {
          continue; // We are done here
        }

        try {
          // If it was a file and not a directory, immediately open it.
          const file = await this._app.fsal.getDescriptorForAnySupportedFile(absPath);
          if (file !== undefined && file.type !== "other") {
            await this._app.documents.openFile(winKey, leafId, file.path, true);
          } else {
            throw new Error(`Could not load document: ${absPath}`);
          }
        } catch (err) {
          // Something went wrong, so remove the path again. The command
          // dispatcher shows the cause in the window.
          this._app.config.removePath(absPath);
          throw err;
        }
      }
    }

    // Open the newly added path(s) directly.
    if (newDir !== undefined) {
      this._app.config.set("openDirectory", newDir.path);
    }

    // Adding a workspace can make Quarto/project bibliographies available to
    // documents that were already open as standalone files. The config event
    // starts FSAL's background reindex, but Citeproc otherwise has no reason to
    // recompute its database union until another file is opened. Synchronizing
    // here makes roots-add complete only once the new root's bibliography
    // surface is available; FSAL materializes the descriptors from current
    // config as this call needs them.
    if (rootsChanged) {
      await this._app.documents.synchronizeDatabases();
    }

    // The other paths are open; the dispatcher shows each refused folder.
    if (refusals.length > 0) {
      throw new Error(refusals.join("\n"));
    }
  }
}
