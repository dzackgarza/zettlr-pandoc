export const CITEPROC_MAIN_DB = "main";

export type CitationDatabase = string | string[];

/** A file that the citation provider needs and could not load. */
export interface CitationResourceProblem {
  /**
   * `style`: the file of `export.cslStyle`. `library`: the file of
   * `export.cslLibrary`. `bibliography`: a file that a document or a Quarto
   * book names as its bibliography. `labels`: the filter of ~/.pandoc that
   * takes the labels of the works from LaTeX.
   */
  resource: "style" | "library" | "bibliography" | "labels";
  /** The path as the setting, the document or the book names it. */
  path: string;
  /** The cause, as the failed read or the failed parse gave it. */
  cause: string;
}
