/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        IndexedMarkdownFile, IndexedDescriptor, IndexEvent, describe
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What the index holds for a listed path. A Markdown file has
 *                  its links and its references beside its descriptor. Only
 *                  the providers of this process read them, and their answers
 *                  are about one document. The main process and the windows get
 *                  the descriptor alone.
 *
 * END HEADER
 */

import type {
  AnyDescriptor,
  CodeFileDescriptor,
  DirDescriptor,
  MDFileDescriptor,
  OtherFileDescriptor,
} from "@dts/common/fsal";
import type { DocumentReferenceSnapshot } from "@dzack/pandoc-editor/references/types";

export interface IndexedMarkdownFile extends MDFileDescriptor {
  /** The target, as written, of each wikilink. */
  links: string[];
  /** The URL, as written, of each Markdown link and image that can name a file. */
  fileLinks: string[];
  /** The labels that the text defines and those that it refers to. */
  references: DocumentReferenceSnapshot;
  /**
   * The identity of the parser that read the file: its version and the
   * settings it read. A cached file of another parser is parsed again.
   */
  parsedWith?: string;
}

export interface IndexedCodeFile extends CodeFileDescriptor {
  /** The labels and the references of a LaTeX file; no other code file has them. */
  references?: DocumentReferenceSnapshot;
  /** The identity of the reader that read them, as `parsedWith` of a Markdown file. */
  parsedWith?: string;
}

export type IndexedDescriptor =
  DirDescriptor | IndexedMarkdownFile | IndexedCodeFile | OtherFileDescriptor;

export type IndexRemoval = {
  event: "unlink" | "unlinkDir";
  path: string;
};

/** One change of the listed paths, with what the index holds for the path now if it lists it. */
export type IndexEvent =
  { event: "add" | "addDir" | "change"; descriptor: IndexedDescriptor } | IndexRemoval;

/** The descriptor of a listed path, without what only this process reads. */
export function describe(indexed: IndexedDescriptor): AnyDescriptor {
  if (indexed.type === "code") {
    const { references, parsedWith, ...descriptor } = indexed;
    return descriptor;
  }
  if (indexed.type !== "file") {
    return indexed;
  }
  const { links, fileLinks, references, parsedWith, ...descriptor } = indexed;
  return descriptor;
}
