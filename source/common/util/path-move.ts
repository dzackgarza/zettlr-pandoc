/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        PathMove, movedPath
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A move of a file or a directory, and where it takes a path.
 *
 * END HEADER
 */

import { isAtOrInsideRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";

/** A file or a directory that moved from `from` to `to`. */
export interface PathMove {
  from: string;
  to: string;
}

/** Where `filePath` is after `move`: moved with it, or where it was. */
export function movedPath(filePath: string, move: PathMove): string {
  return isAtOrInsideRoot(filePath, move.from)
    ? move.to + filePath.slice(move.from.length)
    : filePath;
}
