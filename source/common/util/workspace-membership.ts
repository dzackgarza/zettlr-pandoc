/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        isInWorkspaces, isWorkspaceDocument
 * CVM-Role:        Utility functions
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Whether a path is an open file or is below an open
 *                  workspace, by the paths that the configuration holds.
 *
 * END HEADER
 */

import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import { isAtOrInsideRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";

export interface OpenRoots {
  openFiles: readonly string[];
  openWorkspaces: readonly string[];
}

/** Whether a path is an open file or an open workspace, or is inside an open workspace. */
export function isInWorkspaces(absPath: string, roots: OpenRoots): boolean {
  return (
    roots.openFiles.includes(absPath) ||
    roots.openWorkspaces.some((root) => isAtOrInsideRoot(absPath, root))
  );
}

/** Whether a path is a Markdown document of the open files and workspaces. */
export function isWorkspaceDocument(absPath: string, roots: OpenRoots): boolean {
  return hasMarkdownExt(absPath) && isInWorkspaces(absPath, roots);
}
