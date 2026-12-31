/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FSAL
 * CVM-Role:        Controller
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The file operations of the main process. What the open
 *                  workspaces hold is the concern of the workspace index in
 *                  the workspace service, and this provider tells it of the
 *                  operations that change its answers.
 *
 * END HEADER
 */

import { statPath } from "@common/util/examine-path";
import { hasCodeExt } from "@common/util/file-extention-checks";
import type { DirDescriptor, ProjectSettings } from "@dts/common/fsal";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import type ConfigProvider from "@providers/config";
import type LogProvider from "@providers/log";
import ProviderContract from "@providers/provider-contract";
import type WorkspaceServiceProvider from "@providers/workspace-service";
import { constants as FS_CONSTANTS, promises as fs } from "fs";
import path from "path";
import * as FSALDir from "./fsal-directory";
import FSALWatchdog from "./fsal-watchdog";
import { type DocumentFile, readDocumentFile } from "./util/document-file";
import { pathExists } from "./util/fs";
import { type FilesystemMetadata, getFilesystemMetadata } from "./util/get-fs-metadata";
import { safeDelete } from "./util/safe-delete";
import { createTextFile, writeTextFile } from "./util/write-text-file";

/** What the path of a file says about it. */
export interface FileDescription {
  path: string;
  dir: string;
  name: string;
  ext: string;
  /** A Markdown file, a code file, or a file that the editor does not open. */
  type: "file" | "code" | "other";
}

export default class FSAL extends ProviderContract {
  constructor(
    private readonly _logger: LogProvider,
    private readonly _config: ConfigProvider,
    private readonly service: Pick<WorkspaceServiceProvider, "invoke">,
  ) {
    super();
  }

  async boot(): Promise<void> {}

  async shutdown(): Promise<void> {}

  /**
   * Tells the workspace index of a change that this process made. The watcher
   * of the index is for the changes of other programs: chokidar reports one
   * change of a path in 50 ms and drops the others, so of two settings that
   * the author chooses one after the other the index could keep the first. A
   * service that is down reads the files again when it starts.
   */
  private tellIndex(command: "file-written" | "directory-changed", payload: string): void {
    this.service.invoke("workspace-index", { command, payload }).catch((failure) => {
      this._logger.error(`[FSAL] Could not tell the workspace index of ${payload}`, failure);
    });
  }

  /**
   * Returns a new, empty FSAL watchdog. Add the paths to watch by calling
   * `watchPath` on it.
   *
   * @return  {FSALWatchdog}  A new watchdog
   */
  public getWatchdog(): FSALWatchdog {
    return new FSALWatchdog(this._logger, this._config);
  }

  /**
   * Loads a given file as a string. May throw an error if the file does not
   * exist or if it is not a text file.
   *
   * @param   {string}           filePath  The file to load
   *
   * @return  {Promise<string>}            Resolves with UTF-8 encoded content.
   */
  public async readTextFile(filePath: string): Promise<string> {
    return fs.readFile(filePath, "utf-8");
  }

  /**
   * Writes a given file using the provided contents. A reader of the file
   * gets the text before the write or the text after it (see
   * `util/write-text-file.ts`). Rejects if the FSAL cannot write to the
   * given path.
   *
   * @param  {string}  filePath  The file to write
   * @param  {string | Buffer}  contents  The text, for UTF-8, or the bytes of
   *                                      a file with a format of its own.
   */
  public async writeTextFile(filePath: string, contents: string | Buffer): Promise<void> {
    await writeTextFile(filePath, contents);
    this.tellIndex("file-written", filePath);
  }

  /**
   * Tests the access to a given path with flags of `fs.constants`. A missing
   * path and a denied access answer false. Any other error of the access
   * check is a failure: the filesystem gave no answer, and the promise
   * rejects.
   *
   * @return  {Promise<boolean>}  Returns true if the file fulfills the criteria.
   */
  public async testAccess(absPath: string, flags: number): Promise<boolean> {
    return await pathExists(absPath, flags);
  }

  /**
   * Checks if the provided absolute path is a directory
   *
   * @param   {string}            absPath  The absolute path to the FS node
   *
   * @return  {Promise<boolean>}           Returns true, if absPath is a dir
   */
  public async isDir(absPath: string): Promise<boolean> {
    return statPath(absPath, true)?.isDirectory() === true;
  }

  /**
   * Checks if the provided absolute path is a file
   *
   * @param   {string}            absPath  The absolute path to the FS node
   *
   * @return  {Promise<boolean>}           Returns true, if absPath is a file
   */
  public async isFile(absPath: string): Promise<boolean> {
    return statPath(absPath, true)?.isFile() === true;
  }

  /**
   * Creates the file at `filePath` with `content`. The creation replaces no
   * file (`createTextFile`): a path that has one rejects with `EEXIST`.
   */
  public async createFile(filePath: string, content: string): Promise<void> {
    await createTextFile(filePath, content);
    this.tellIndex("file-written", filePath);
  }

  /**
   * Copies the given source file to the target location.
   *
   * @param  {string}  sourceFile  The source file
   * @param  {string}  targetFile  The target path
   */
  public async copyFile(sourceFile: string, targetFile: string): Promise<void> {
    await fs.copyFile(sourceFile, targetFile);
    this.tellIndex("file-written", targetFile);
  }

  /**
   * Removes the given file from the system
   *
   * @param   {MDFileDescriptor}  src   The source file
   */
  public async removeFile(filePath: string): Promise<void> {
    const { deleteOnFail } = this._config.get().system;
    // NOTE: This function may be called after a file or folder has been deleted. In that
    // case the function only needs to remove the file or folder from the list of children
    // to avoid safeDelete throwing an error as the file or folder does no longer exist.
    if (await this.pathExists(filePath)) {
      await safeDelete(filePath, deleteOnFail, this._logger);
      await this.service.invoke("workspace-index", {
        command: "path-removed",
        payload: filePath,
      });
    }
  }

  /**
   * Reads in the filenames of the provided directory. May throw an error if the
   * directory cannot be read.
   *
   * @param   {string}             dirPath  The directory to read in
   *
   * @return  {Promise<string[]>}           The files in the directory.
   */
  public async readdir(dirPath: string): Promise<string[]> {
    return fs.readdir(dirPath, "utf-8");
  }

  /**
   * Sets the given directory settings
   *
   * @param  {DirDescriptor}                       src       The target directory
   * @param  {Partial<DirDescriptor['settings']>}  settings  The settings to apply
   */
  public async setDirectorySetting(
    src: DirDescriptor,
    settings: Partial<DirDescriptor["settings"]>,
  ): Promise<void> {
    await FSALDir.setSetting(src, settings);
    this.tellIndex("directory-changed", src.path);
  }

  /**
   * Binds the directory to the Quarto manifest that describes it, and derives
   * its project from that manifest.
   *
   * @param   {DirDescriptor}  src           The directory
   * @param   {string}         manifestPath  The manifest the user chose
   *
   * @return  {Promise<FSALDir.QuartoManifestBinding>}  The binding, or why there is none
   */
  public async bindQuartoManifest(
    src: DirDescriptor,
    manifestPath: string,
  ): Promise<FSALDir.QuartoManifestBinding> {
    const binding = await FSALDir.bindQuartoManifest(src, manifestPath);
    this.tellIndex("directory-changed", src.path);
    return binding;
  }

  /**
   * Removes the directory's binding to a Quarto manifest.
   *
   * @param   {DirDescriptor}  src  The directory
   */
  public async unbindQuartoManifest(src: DirDescriptor): Promise<void> {
    await FSALDir.unbindQuartoManifest(src);
    this.tellIndex("directory-changed", src.path);
  }

  /**
   * Re-derives a directory's ProjectSettings from its Quarto manifest and
   * publishes the directory's new descriptor. The watcher reports a manifest
   * edit as a change to the manifest file only, never to the directory whose
   * book it describes, so without this event no window sees the new book.
   */
  public async refreshQuartoProject(src: DirDescriptor): Promise<void> {
    await FSALDir.refreshQuartoProject(src);
    this.tellIndex("directory-changed", src.path);
  }

  /**
   * Creates a new project in this dir
   *
   * @param   {DirDescriptor}             src           The directory
   * @param   {Partial<ProjectSettings>}  initialProps  Any initial settings
   */
  public async createProject(
    src: DirDescriptor,
    initialProps: Partial<ProjectSettings>,
  ): Promise<void> {
    await FSALDir.makeProject(src, initialProps);
    this.tellIndex("directory-changed", src.path);
  }

  /**
   * Updates the given properties for this project
   *
   * @param   {DirDescriptor}    src      The project dir
   * @param   {ProjectSettings}  options  New options
   */
  public async updateProject(src: DirDescriptor, options: ProjectSettings): Promise<void> {
    if (JSON.stringify(src.settings.project) === JSON.stringify(options)) {
      return;
    }
    // Updates the project properties on a directory.
    await FSALDir.updateProjectProperties(src, options);
    this.tellIndex("directory-changed", src.path);
  }

  /**
   * Deletes the project in this dir
   *
   * @param   {DirDescriptor}  src  The target directory
   */
  public async removeProject(src: DirDescriptor): Promise<void> {
    await FSALDir.removeProject(src);
    this.tellIndex("directory-changed", src.path);
  }

  /**
   * Creates a new directory
   *
   * @param   {DirDescriptor}  src      Where to create the dir
   * @param   {string}         newName  How to name it
   */
  public async createDir(dirPath: string): Promise<void> {
    await fs.mkdir(dirPath);
  }

  /**
   * Deletes the given directory
   *
   * @param   {DirDescriptor}  src  The dir to remove
   */
  public async removeDir(dirPath: string): Promise<void> {
    const deleteOnFail: boolean = this._config.get("system.deleteOnFail");
    if (await this.pathExists(dirPath)) {
      await safeDelete(dirPath, deleteOnFail, this._logger);
      await this.service.invoke("workspace-index", {
        command: "path-removed",
        payload: dirPath,
      });
    }
  }

  /**
   * This function renames or moves a file or folder from oldPath to newPath.
   *
   * @param  {string}  oldPath  The current path of the object
   * @param  {string}  newPath  The wanted new path
   */
  public async rename(oldPath: string, newPath: string): Promise<void> {
    await fs.rename(oldPath, newPath);
    // A rule that names the old path keeps its meaning: a hidden folder stays
    // hidden under its new name.
    await this.service.invoke("workspace-index", {
      command: "path-moved",
      payload: { from: oldPath, to: newPath },
    });
  }

  /**
   * This is a convenience function to retrieve the file contents (as a string)
   * of any file that is supported by Zettlr, meaning you can use this function
   * to load the contents of any Markdown file, any JSON or YAML file, or any
   * TeX file (+ maybe others in the future).
   *
   * @throws When the path was a directory or an unsupported file (unsupported
   *         includes attachments)
   *
   * @param   {string<string>}   absPath  The path to the file
   *
   * @return  {Promise<string>}           Resolves with a string
   */
  public async loadAnySupportedFile(absPath: string): Promise<string> {
    return (await this.readDocument(absPath)).text;
  }

  /**
   * Reads a Markdown file or a code file for the editor.
   *
   * @throws when the path is no such file, or the file cannot be read
   */
  public async readDocument(absPath: string): Promise<DocumentFile> {
    if ((await this.describeFile(absPath)).type === "other") {
      throw new Error(`[FSAL] Cannot load file ${absPath}: Unsupported`);
    }
    return await readDocumentFile(absPath);
  }

  /**
   * What the path of a file says about it.
   *
   * @throws if the path is not a file
   */
  public async describeFile(absPath: string): Promise<FileDescription> {
    if (await this.isDir(absPath)) {
      throw new Error(`[FSAL] Cannot load file ${absPath} as it is a directory`);
    }
    if (!(await this.isFile(absPath))) {
      throw new Error(`There is no file or folder at ${absPath}.`);
    }
    return {
      path: absPath,
      dir: path.dirname(absPath),
      name: path.basename(absPath),
      ext: path.extname(absPath),
      type: hasMarkdownExt(absPath) ? "file" : hasCodeExt(absPath) ? "code" : "other",
    };
  }

  /**
   * The descriptor of a directory, read from disk.
   *
   * @throws if the path is not a directory
   */
  public async getAnyDirectoryDescriptor(absPath: string): Promise<DirDescriptor> {
    if (!(await this.isDir(absPath))) {
      throw new Error(`[FSAL] Cannot load directory ${absPath}: Not a directory`);
    }
    return await FSALDir.parse(absPath);
  }

  /**
   * Checks if a given path exists on the file system. Optional flags can be
   * passed to check specific access rights. By default, will check for general
   * access (i.e., the process can see the file), and read access, but not write
   * access. Use fs.constants as flags. An error of the access check other
   * than a missing path or a denied access rejects.
   *
   * @param   {string}            absPath  The path to check
   * @param   {number|undefined}  flags    Optional mode check flags
   *
   * @return  {Promise<boolean>}           Resolves to true or false
   */
  public async pathExists(
    absPath: string,
    flags: number = FS_CONSTANTS.F_OK | FS_CONSTANTS.R_OK,
  ): Promise<boolean> {
    return await pathExists(absPath, flags);
  }

  /**
   * Returns an object with fundamental file system metadata for the provided
   * absPath. May throw on error.
   *
   * @param   {string}                       absPath  The path to access.
   *
   * @return  {Promise<FilesystemMetadata>}           Returns the metadata.
   * @throws
   */
  public getFilesystemMetadata(absPath: string): Promise<FilesystemMetadata> {
    return getFilesystemMetadata(absPath);
  }
}
