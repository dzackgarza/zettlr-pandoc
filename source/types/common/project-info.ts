/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ProjectInfo
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What an editor shows of the Project that its document is in.
 *
 * END HEADER
 */

export interface ProjectInfo {
  name: string; // Project name
  files: Array<{ path: string; displayName: string }>; // All files in the project
  navigation: ProjectInfoNavigationItem[];
  wordCount: number; // Total words across project files
  charCount: number; // Total characters across project files
}

/**
 * A part that a file names has the title of that file, and the file is the
 * first of its `chapters`.
 */
export type ProjectInfoNavigationItem =
  | { kind: "chapter"; path: string; displayName: string }
  | { kind: "part"; title: string; chapters: Array<{ path: string; displayName: string }> };
