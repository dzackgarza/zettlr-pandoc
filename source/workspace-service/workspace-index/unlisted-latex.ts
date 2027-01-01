/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        UnlistedLatex
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The LaTeX files of the workspaces that only the file type
 *                  settings keep out of the lists. Those settings say what
 *                  an author wants to see in the file manager, and by default
 *                  that is Markdown. A LaTeX file refers to the labels of the
 *                  workspace all the same, and a rename that passes over it
 *                  in silence breaks it. So the index reads these files for
 *                  the references, and no list, search or event has them.
 *
 * END HEADER
 */

import { isInsideRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import type { IndexedCodeFile } from "./indexed-file";

export class UnlistedLatex {
  private readonly files = new Map<string, IndexedCodeFile>();
  private readonly listeners: Array<(paths: string[]) => void> = [];
  /** The last queued read. One runs after the other, so an older text never replaces a newer one. */
  private reading: Promise<void> = Promise.resolve();

  /**
   * @param  {Function}  read  Reads a file; undefined when it is gone or the
   *                           index lists it.
   */
  constructor(private readonly read: (absPath: string) => Promise<IndexedCodeFile | undefined>) {}

  /** Listens for the paths of files that appeared, changed or went. */
  onChange(listener: (paths: string[]) => void): void {
    this.listeners.push(listener);
  }

  get(absPath: string): IndexedCodeFile | undefined {
    return this.files.get(absPath);
  }

  /** Reads these files again. */
  async follow(paths: readonly string[]): Promise<void> {
    this.reading = this.reading.then(async () => {
      for (const absPath of paths) {
        const file = await this.read(absPath);
        if (file === undefined) {
          this.files.delete(absPath);
        } else {
          this.files.set(absPath, file);
        }
      }
      this.tell(paths);
    });
    await this.reading;
  }

  /** Reads the files below a workspace root: those in `found` and those that were there before. */
  async followRoot(root: string, found: readonly string[]): Promise<void> {
    const before = [...this.files.keys()].filter((absPath) => isInsideRoot(absPath, root));
    await this.follow([...new Set([...before, ...found])]);
  }

  /** Forgets each file that is in none of the workspaces. */
  keepBelow(roots: readonly string[]): void {
    const gone = [...this.files.keys()].filter(
      (absPath) => !roots.some((root) => isInsideRoot(absPath, root)),
    );
    for (const absPath of gone) {
      this.files.delete(absPath);
    }
    this.tell(gone);
  }

  private tell(paths: readonly string[]): void {
    if (paths.length > 0) {
      for (const listener of this.listeners) {
        listener([...paths]);
      }
    }
  }
}
