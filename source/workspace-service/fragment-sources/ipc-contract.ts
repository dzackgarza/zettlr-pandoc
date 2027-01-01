/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Fragment sources IPC Contract
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The request of an export for what a fragment uses of the
 *                  citation libraries and of the macros (`cited-sources.ts`).
 *
 * END HEADER
 */

export interface FragmentSourcesRequest {
  /** The Markdown of the fragment. */
  text: string;
  /** The paths of the citation libraries. */
  libraries: string[];
  /** The path of the macro input (`MACRO_INPUT`), if the export has one. */
  macroInput?: string;
}

export interface FragmentSources {
  /** For each library the entries that the fragment cites, or null if Pandoc reads the file itself. */
  libraries: Array<string | null>;
  /** The macro input with the definitions that the fragment uses. */
  macros: string;
}

export type FragmentSourcesIPCContract = {
  get: {
    request: { payload: FragmentSourcesRequest };
    response: FragmentSources;
  };
};
