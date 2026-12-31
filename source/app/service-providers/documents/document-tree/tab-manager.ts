/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TabManager
 * CVM-Role:        Model
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The tab manager manages the open documents for a single
 *                  editor pane. Tab managers aren't instantiated standalone but
 *                  are meant to be contained within a document tree leaf.
 *
 * END HEADER
 */

import type { OpenDocument } from "@dts/common/documents";
import type { DocumentLocation } from "@dzack/pandoc-editor/references/types";

export interface TabManagerJSON {
  openFiles: OpenDocument[];
  activeFile: OpenDocument | null;
}

/**
 * One place in the history of a pane, as in the jump list of Vim: a file, and
 * where the author was in it when they left the place. A file can have several.
 * The current entry has no location, because the author moves; an entry of a
 * file whose editor said none opens the file where it was left. The history
 * lives as long as the window: toJSON() has { openFiles, activeFile } only.
 */
export interface HistoryEntry {
  path: string;
  location?: DocumentLocation;
}

/** The number of places that a pane keeps, as the jump list of Vim. */
const HISTORY_LIMIT = 100;

export class TabManager {
  private readonly _openFiles: OpenDocument[];
  private _activeFile: OpenDocument | null;
  private readonly _sessionHistory: HistoryEntry[];
  /** The entry of the active file, or null when the history does not have it yet. */
  private _currentEntry: HistoryEntry | null;
  /** The entries in the order in which the author was at them, the last at the end. */
  private _visited: HistoryEntry[];
  /** Whether the active file was opened at a target that its editor still goes to. */
  /** The place to which the last step went, while its entry is the current one. */
  private _steppedTo: DocumentLocation | undefined;
  private _opensAtTarget: boolean;

  constructor() {
    this._openFiles = [];
    this._activeFile = null;
    this._sessionHistory = [];
    this._currentEntry = null;
    this._visited = [];
    this._opensAtTarget = false;
  }

  // GETTERS AND SETTERS

  /**
   * Returns the list of currently opened files in this tab manager
   *
   * @return  {OpenDocument[]}  The currently open documents
   */
  public get openFiles(): OpenDocument[] {
    return this._openFiles;
  }

  /**
   * Sets the active file to the one given; can either be an OpenDocument or
   * a file path. Provide null to unset
   *
   * @param  {OpenDocument|string|null}  file  The new active file
   */
  public set activeFile(file: OpenDocument | string | null) {
    if (typeof file === "string") {
      const doc = this._openFiles.find((doc) => doc.path === file);
      if (doc === undefined) {
        return;
      }
      file = doc;
    }

    this._activeFile = file;
  }

  /**
   * Returns the current active file
   *
   * @return  {OpenDocument|null}  The active file or null
   */
  public get activeFile(): OpenDocument | null {
    return this._activeFile;
  }

  /**
   * The widened per-pane session history (issue #1 Phase 5): one
   * { path, location? } entry per session step, in order. Observability
   * surface for the documents provider; never mutate the returned entries.
   *
   * @return  {readonly HistoryEntry[]}  The session history entries
   */
  public get history(): readonly HistoryEntry[] {
    return this._sessionHistory;
  }

  /**
   * Whether a back() call would restore an older history entry.
   *
   * @return  {boolean}  True when history holds an entry before the current one
   */
  public get canGoBack(): boolean {
    return this._position() > 0;
  }

  /**
   * Whether a forward() call would restore a newer history entry.
   *
   * @return  {boolean}  True when history holds an entry after the current one
   */
  public get canGoForward(): boolean {
    const position = this._position();
    return position >= 0 && position < this._sessionHistory.length - 1;
  }

  // PUBLIC METHODS

  /**
   * Sorts the openFiles according to pathArray.
   *
   * @param  {string[]}  pathArray  An array with absolute paths to sort with
   *
   * @return {boolean}              The new sorting
   */
  public sortOpenFiles(pathArray: string[]): boolean {
    // Only sort if something changed
    if (pathArray.length === this._openFiles.length) {
      let somethingChanged = false;
      for (let i = 0; i < pathArray.length; i++) {
        if (this._openFiles[i].path !== pathArray[i]) {
          somethingChanged = true;
          break;
        }
      }

      if (!somethingChanged) {
        return false;
      }
    }

    // Simply re-sort based on the new paths
    this._openFiles.sort((a, b) => {
      return pathArray.indexOf(a.path) - pathArray.indexOf(b.path);
    });

    this.movePinnedTabsLeft();

    return true;
  }

  /**
   * This function (re)sorts the open files solely based on their pinned status
   */
  private movePinnedTabsLeft(): void {
    // Also make sure that pinned tabs are all grouped to the left before sync
    this._openFiles.sort((a, b) => {
      if (a.pinned && !b.pinned) {
        return -1;
      }
      if (!a.pinned && b.pinned) {
        return 1;
      }
      return 0;
    });
  }

  /**
   * Opens a file within this tab manager.
   *
   * @param   {string}   filePath       The absolute file path
   * @param   {boolean}  modifyHistory  Optional. Only used internally.
   * @param   {boolean}  atTarget       Whether the file opens at a place that
   *                                    the author asked for, and not at the one
   *                                    that they left in it
   *
   * @return  {Promise<boolean>}        True upon successful opening
   */
  public openFile(filePath: string, modifyHistory = true, atTarget = false): boolean {
    if (this.activeFile?.path === filePath) {
      return false;
    }
    const openFile = this._openFiles.find((file) => file.path === filePath);

    if (modifyHistory) {
      this._enterNewPlace(filePath, atTarget);
    }

    // If the file is already open, we just set it as the active one and be done
    // with it, no further action needed
    if (openFile !== undefined) {
      this.activeFile = openFile;
      return true;
    }

    const file: OpenDocument = { path: filePath, pinned: false };

    if (this._activeFile !== null) {
      // ... behind our active file
      const idx = this._openFiles.indexOf(this._activeFile);
      this._openFiles.splice(idx + 1, 0, file);
    } else {
      // ... or at the end
      this._openFiles.push(file);
    }

    // Update all required states. Especially make sure to re-sort this to
    // ensure the new file (unpinned) doesn't end up in between several pinned
    // files.
    this.sortOpenFiles(this._openFiles.map((d) => d.path));
    this.movePinnedTabsLeft();

    this.activeFile = file;

    return true;
  }

  /**
   * Closes the given file if it's in fact open. This function deals with every
   * potential problem such as retrieving user consent to closing the file if it
   * is modified.
   *
   * @param   {MDFileDescriptor|CodeFileDescriptor}  file  The file to be closed
   *
   * @return  {boolean}                                    Whether or not the file was closed
   */
  public closeFile(file: OpenDocument | string): boolean {
    if (typeof file === "string") {
      const doc = this._openFiles.find((doc) => doc.path === file);
      if (doc !== undefined) {
        file = doc;
      } else {
        return false;
      }
    }
    if (!this._openFiles.includes(file)) {
      return false; // All good, we didn't even have to close the file.
    }

    if (file.pinned) {
      // TODO this._app.log.warning(`[Document Provider] Refusing to close pinned file ${file.path}`)
      return false;
    }

    // Retrieve the index of the active file and whether it's an active file
    const activeFileIdx =
      this._activeFile === null ? -1 : this._openFiles.indexOf(this._activeFile);
    const isActive = this._activeFile === file;

    // Then remove the file from the list of open files
    this._openFiles.splice(this._openFiles.indexOf(file), 1);

    // Now, if we just closed the active file, we need to make another file
    // active, or none, if there are no more open files active.
    if (!isActive) {
      return true;
    } else {
      this.activeFile = null;
    }

    // The tab that the author used last before this one becomes active, as in
    // VS Code (`workbench.editor.focusRecentEditorAfterClose`). A tab that the
    // author did not use in this session has no place in that order: the
    // neighbour becomes active.
    const usedLast = this._visited.findLast(({ path }) =>
      this._openFiles.some((open) => open.path === path),
    );
    if (usedLast !== undefined) {
      this._goToEntry(usedLast);
    }
    this.activeFile = usedLast?.path ?? this._openFiles.at(Math.max(0, activeFileIdx - 1)) ?? null;

    return true;
  }

  /**
   * This function is a convenience when the path of a file has changed without
   * the file being deleted or otherwise removed from the app. NOTE that you
   * still have to emit any events to notify the editors of this change.
   *
   * @param   {string}  oldPath  The old path
   * @param   {string}  newPath  The new path
   *
   * @return  {boolean}          False if the file was not open here
   */
  public replaceFilePath(oldPath: string, newPath: string): boolean {
    const file = this.openFiles.find((doc) => doc.path === oldPath);
    if (file === undefined) {
      return false;
    }

    file.path = newPath;
    if (this.activeFile?.path === oldPath) {
      this.activeFile = file;
    }

    for (const entry of this._sessionHistory) {
      if (entry.path === oldPath) {
        entry.path = newPath;
        if (entry.location !== undefined) {
          entry.location = { ...entry.location, documentPath: newPath };
        }
      }
    }

    return true;
  }

  /**
   * Stamps the current entry with the place that the author leaves now, so that
   * a later back() or forward() restores it.
   *
   * @param   {DocumentLocation}  location  The place in the active file
   */
  public updateCurrentHistoryLocation(location: DocumentLocation): void {
    const current = this._current();
    if (current?.path === location.documentPath) {
      this._stamp(current, location);
    }
  }

  /** Gives an entry its place. The others of the same line go, as in the jump list of Vim. */
  private _stamp(stamped: HistoryEntry, location: DocumentLocation): void {
    stamped.location = location;
    const { line } = location.selection.head;
    this._forget(
      (entry) =>
        entry !== stamped &&
        entry.path === stamped.path &&
        entry.location?.selection.head.line === line,
    );
  }

  /**
   * A command took the author to another place of the active file. Back returns
   * to the place that they left, as Ctrl-O of Vim does after a jump. The jump to
   * the target at which the file opened is not one of its own: it only says
   * where the author was in the file before.
   *
   * @param   {DocumentLocation}  location  The place that the author left
   */
  public jumped(location: DocumentLocation): void {
    if (this._activeFile?.path !== location.documentPath) {
      return;
    }
    if (this._opensAtTarget) {
      this._opensAtTarget = false;
      this.leftFile(location);
      return;
    }
    const left = this._current();
    this._enterNewPlace(location.documentPath, true);
    this._opensAtTarget = false;
    if (left !== null) {
      this._stamp(left, location);
    }
  }

  /**
   * Another file became the active one: the entry of the file that the author
   * left gets their place in it.
   *
   * @param   {DocumentLocation}  location  The place that the author left
   */
  public leftFile(location: DocumentLocation): void {
    const left = this._visited.findLast(
      (entry) => entry !== this._currentEntry && entry.path === location.documentPath,
    );
    if (left !== undefined) {
      this._stamp(left, location);
    }
  }

  /**
   * Drops the entries of the files that no longer exist, as VS Code does.
   *
   * @param   {(path: string) => boolean}  isGone  Whether a file no longer exists
   */
  public dropFiles(isGone: (path: string) => boolean): void {
    const open = new Set(this._openFiles.map(({ path }) => path));
    const paths = new Set(this._sessionHistory.map(({ path }) => path));
    const gone = new Set([...paths].filter((path) => !open.has(path) && isGone(path)));
    this._forget(({ path }) => gone.has(path));
  }

  /**
   * Goes back in the session history and opens the previous file
   *
   * @return  {HistoryEntry|null}  The restored { path, location } entry, or
   *                               null at the history boundary
   */
  public back(): HistoryEntry | null {
    return this._moveThroughHistory(-1);
  }

  /**
   * Goes forward in the session history and opens the next file
   *
   * @return  {HistoryEntry|null}  The restored { path, location } entry, or
   *                               null at the history boundary
   */
  public forward(): HistoryEntry | null {
    return this._moveThroughHistory(1);
  }

  /** The entry of the active file. A file of the last session gets its own now. */
  private _current(): HistoryEntry | null {
    const path = this._activeFile?.path;
    if (path !== undefined && this._currentEntry?.path !== path) {
      const entry: HistoryEntry = { path };
      this._sessionHistory.push(entry);
      this._goToEntry(entry);
    }
    return this._currentEntry;
  }

  /** The index of the current entry, or -1 without one. */
  private _position(): number {
    const current = this._current();
    return current === null ? -1 : this._sessionHistory.indexOf(current);
  }

  /**
   * Makes an entry the current one. It has no location while the author is
   * there, because they move.
   */
  private _goToEntry(entry: HistoryEntry): void {
    this._visited = [...this._visited.filter((visited) => visited !== entry), entry];
    this._currentEntry = entry;
    this._opensAtTarget = false;
    this._steppedTo = undefined;
    entry.location = undefined;
  }

  private _forget(isForgotten: (entry: HistoryEntry) => boolean): void {
    for (const entry of this._sessionHistory.filter(isForgotten)) {
      this._sessionHistory.splice(this._sessionHistory.indexOf(entry), 1);
      this._visited.splice(this._visited.indexOf(entry), 1);
    }
  }

  /**
   * The author goes to a place that is not a step in the history. The new entry
   * is the last one, with the entry that they leave before it, as Vim does when
   * a jump starts inside its jump list. The place to which a step went stays in
   * the list too, if the author moved on from there. A file that opens at the
   * place that the author left in it has that place in the new entry, and not in
   * an older one.
   */
  private _enterNewPlace(path: string, atTarget: boolean): void {
    const left = this._current();
    if (left !== null) {
      const { path: leftPath } = left;
      const place = this._steppedTo;
      const stays: HistoryEntry[] =
        place === undefined ? [] : [{ path: leftPath, location: place }];
      this._sessionHistory.splice(this._sessionHistory.indexOf(left), 1, ...stays);
      this._sessionHistory.push(left);
      this._visited.splice(this._visited.indexOf(left), 0, ...stays);
    }
    if (!atTarget) {
      const same = this._visited.findLast((entry) => entry.path === path);
      this._forget((entry) => entry === same);
    }
    const entry: HistoryEntry = { path };
    this._sessionHistory.push(entry);
    this._goToEntry(entry);
    this._opensAtTarget = atTarget;
    const surplus = new Set(this._sessionHistory.slice(0, -HISTORY_LIMIT));
    this._forget((old) => surplus.has(old));
  }

  /**
   * Moves through history using the specified direction
   *
   * @param   {number}  direction  The direction to take. Negative = back, positive = forward
   *
   * @return  {HistoryEntry|null}  The entry navigated to, or null when the
   *                               move was out of bounds
   */
  private _moveThroughHistory(direction: number): HistoryEntry | null {
    const position = this._position();
    const entry = this._sessionHistory.at(Math.max(0, position + direction));
    if (position === -1 || position + direction < 0 || entry === undefined) {
      return null;
    }

    // Return a widened { path, location } copy (both keys always present) so
    // the documents provider can broadcast the exact location to restore.
    const restored = { path: entry.path, location: entry.location };
    this._goToEntry(entry);
    this._steppedTo = restored.location;
    // Open that file, but tell the opener explicitly not to modify the state
    this.openFile(entry.path, false);
    return restored;
  }

  /**
   * Sets the pinned status for the given file.
   *
   * @param   {string}   filePath        The absolute path to the file
   * @param   {boolean}  shouldBePinned  Whether the file should be pinned.
   */
  public setPinnedStatus(filePath: string, shouldBePinned: boolean): void {
    const idx = this._openFiles.findIndex((doc) => doc.path === filePath);
    if (idx > -1) {
      this._openFiles[idx].pinned = shouldBePinned;
      this.movePinnedTabsLeft();
    }
  }

  // API METHODS

  /**
   * Returns a JSON serializable representation of the tab manager instance
   *
   * @return  {TabManagerJSON}     The JSON data
   */
  public toJSON(): TabManagerJSON {
    return {
      openFiles: this._openFiles,
      activeFile: this._activeFile,
    };
  }
}
