/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The contract of the links of the workspaces
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The requests about the wikilinks that no request of the
 *                  language server protocol has. The links of one document
 *                  are at the language server.
 *
 * END HEADER
 */

import type { PathMove } from "@common/util/path-move";
import type { UnsavedTexts } from "@dts/common/documents";
import type { WikilinkResolution } from "@dzack/pandoc-editor/util/wikilink-resolution";
import type { ExportInput, WikilinkExportMap } from "./export-map";
import type { RetargetedDocument } from "./retargeted-documents";

/** A wikilink target, and the document it resolves to when it names exactly one. */
export interface WikilinkEdge {
  target: string;
  path: string | undefined;
}

/** A document of the workspaces with its links to other documents. */
export interface LinkedDocument {
  path: string;
  /** The name that the file manager lists for it. */
  name: string;
  links: WikilinkEdge[];
}

/** What the target of a wikilink names, as Flowmark reads it. */
export type FlowmarkWikilinkResolution =
  | { status: "resolved"; path: string; canonical: string; relative: boolean }
  | { status: "ambiguous"; candidates: { path: string; canonical: string }[] }
  | { status: "missing" };

export type WorkspaceLinksIPCContract = {
  /** What a target, before its `#` and `|`, names in the document at `sourcePath`. */
  resolve: {
    request: { payload: { target: string; sourcePath: string } };
    response: WikilinkResolution;
  };
  /**
   * The line, from 1, of the heading of the document at `path` that the part
   * of a link after `#` names. Null when no heading has that text.
   */
  "heading-line": {
    request: { payload: { path: string; fragment: string } };
    response: number | null;
  };
  /**
   * The other documents that link to a document, and the ones it links to.
   * While files are still being read (`reading`), the answer has what was
   * read so far; `workspace-indexed` says when all of them are.
   */
  "related-documents": {
    request: { payload: { filePath: string } };
    response: { inbound: string[]; outbound: string[]; reading: boolean };
  };
  /** Each document of the workspaces with its links. */
  graph: {
    request: { payload?: undefined };
    response: LinkedDocument[];
  };
  /**
   * The written form of a wikilink to each of these files. A file that is no
   * Markdown document of a workspace has none and is not in the answer.
   */
  "written-targets": {
    request: { payload: { filePaths: string[] } };
    response: Record<string, string>;
  };
  /** What each wikilink target of a text names, for the lint of the text. */
  "resolve-text": {
    request: { payload: { text: string; sourcePath: string } };
    response: Record<string, FlowmarkWikilinkResolution>;
  };
  /** Where the wikilinks of an export lead. */
  "export-map": {
    request: { payload: { inputs: ExportInput[] } };
    response: WikilinkExportMap;
  };
  /**
   * The documents whose links would no longer name what they name now when
   * `move` is done, with the text that names it. The request comes before the
   * move; each path of the answer is the path after it. `unsavedTexts` has
   * the text of each open document that its file does not have.
   */
  "retarget-links": {
    request: { payload: { move: PathMove; unsavedTexts: UnsavedTexts } };
    response: RetargetedDocument[];
  };
};
