/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DocumentReferencesRequest, ReferenceDefinitionRequest
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The requests about the cross-references and the
 *                  citations of a document. The standard has no request for the
 *                  number of a label, for the reading of a citation, or for a
 *                  definition with all that a preview of it shows.
 *
 * END HEADER
 */

import type { IssuedReferenceRenamePreview } from "@dts/common/reference-rename";
import type { Citation } from "@dzack/pandoc-editor/parser/citation-parser";
import type { PrintedReference } from "@dzack/pandoc-editor/references/reference-numbering";
import type {
  DefinitionPlace,
  ProjectReferenceStatus,
  ReferenceDefinition,
  ReferenceOccurrence,
  SourceRange,
} from "@dzack/pandoc-editor/references/types";
import {
  type PartialResultParams,
  type Range,
  RequestType,
  RequestType0,
  type TextDocumentIdentifier,
} from "vscode-languageserver-protocol";

/**
 * What Pandoc reads in one citation. The text of the citation decides it alone,
 * except `workLabel` of an item, which an editor adds.
 */
export type CitationReading = Pick<Citation, "source" | "composite" | "items">;

/** What an editor shows of the references of one text. */
export interface ShownReferences {
  /** Each label that the text defines, with the count of the references to it. */
  definitions: ReadonlyArray<{ key: string; range: SourceRange; citations: number }>;
  /**
   * What a reference to each label prints, for the labels that the text cites
   * and that have one definition: the word and number of the PDF. Both are
   * empty for a label on something that the PDF does not number.
   */
  numbers: ReadonlyMap<string, PrintedReference>;
  /** The form of each term of those labels, by `label/selector`. */
  terms: ReadonlyMap<string, string>;
  /**
   * The cited labels that a block has with a prefix that no reference finds,
   * such as `q:main`, each with the label that the block should have. They are
   * no works of a bibliography.
   */
  misnamed: ReadonlyMap<string, string>;
}

/** `ShownReferences` in the answer of the server, with the citations. */
export interface DocumentReferences {
  definitions: Array<{ key: string; range: Range; citations: number }>;
  numbers: Array<[label: string, printed: PrintedReference]>;
  terms: Array<[term: string, form: string]>;
  misnamed: Array<[label: string, corrected: string]>;
  /**
   * The alphabetic labels of the cited works (`CiteItem.workLabel`), by the
   * cited key. Empty for a citation style that prints no labels. Absent while
   * LaTeX makes them: a refresh of the answer follows.
   */
  labels?: Array<[key: string, label: string]>;
  /**
   * The citations of the document that are one to Pandoc. Absent while Pandoc
   * did not read one of them, or their labels are absent: a refresh of the
   * answer follows.
   */
  citations?: CitationReading[];
  /** Why Pandoc did not read the citations of this text. */
  citationError?: string;
}

export interface DocumentReferencesParams {
  textDocument: TextDocumentIdentifier;
}

export const DocumentReferencesRequest = new RequestType<
  DocumentReferencesParams,
  DocumentReferences,
  void
>("zettlr/documentReferences");

export interface ReferenceDefinitionParams {
  /** The document that cites the label. */
  textDocument: TextDocumentIdentifier;
  label: string;
}

export interface LocatedDefinition {
  definition: ReferenceDefinition;
  /** How the defining document belongs to the Project of the citing one. */
  projectStatus: ProjectReferenceStatus;
}

/** Null for a label that no document defines, or more than one. */
export const ReferenceDefinitionRequest = new RequestType<
  ReferenceDefinitionParams,
  LocatedDefinition | null,
  void
>("zettlr/referenceDefinition");

/** What an author types to find a definition, and what the list shows of the matches. */
export interface DefinitionQuery {
  text: string;
  /** Whether the text is part of the label, or of all that the block says. */
  matches: "label" | "block";
  /** The number of the matches that the list shows. */
  limit: number;
}

export interface SearchDefinitionsParams extends PartialResultParams {
  query: DefinitionQuery;
  /** The document to which the Project status of each definition is. */
  textDocument?: TextDocumentIdentifier;
}

/** A definition in a list for an author. */
export interface ListedDefinition {
  definition: ReferenceDefinition;
  /** Absent when the request names no document. */
  projectStatus?: ProjectReferenceStatus;
}

/** Whether a definition is in the file or the Project that the search is for. */
export function isCurrentProjectDefinition({ projectStatus }: ListedDefinition): boolean {
  return projectStatus === "same-file" || projectStatus === "in-active-project";
}

export interface DefinitionMatches {
  /** The best matches, no more than the limit of the query. */
  definitions: ListedDefinition[];
  /** The number of all matches. */
  total: number;
}

/**
 * The definitions of the workspaces that match a typed text. The server finds
 * and ranks them, since it holds them: a workspace has thousands, and a list
 * shows a few. While files of the workspaces are still being read, the partial
 * results are the matches in those that are read, each one in place of the one
 * before.
 */
export const SearchDefinitionsRequest = new RequestType<
  SearchDefinitionsParams,
  DefinitionMatches,
  void
>("zettlr/searchDefinitions");

/** Each label that a document of the workspaces defines, once. */
export const DefinedLabelsRequest = new RequestType0<string[], void>("zettlr/definedLabels");

export interface ReferenceOccurrencesParams extends PartialResultParams {
  label: string;
}

/**
 * Each reference to a label in the workspaces, in the order of the documents.
 * The partial results are as those of `SearchDefinitionsRequest`.
 */
export const ReferenceOccurrencesRequest = new RequestType<
  ReferenceOccurrencesParams,
  ReferenceOccurrence[],
  void
>("zettlr/referenceOccurrences");

export interface RenameReferenceParams {
  oldKey: string;
  newKey: string;
  /** The definition where the author wrote the new key in place of the old one. */
  authored?: DefinitionPlace;
}

/**
 * The preview of the rename of a label. The answer to `textDocument/rename` of
 * the protocol has no text of a file from before the edit, and no reason of a
 * refusal that a window can translate.
 */
export const RenameReferenceRequest = new RequestType<
  RenameReferenceParams,
  IssuedReferenceRenamePreview,
  void
>("zettlr/renameReference");
