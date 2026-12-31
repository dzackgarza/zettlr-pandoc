/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The title and the listed name of a document
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A document has two names, and each surface shows one of
 *                  them (#203). The title is what a tab, the window and the
 *                  Book module show. The listed name follows the settings of
 *                  the file manager, and the file manager, the launcher, the
 *                  graph, the hover preview and the sort by name show it.
 *                  The file parser gives `yamlTitle`, `firstHeading` and
 *                  `firstSentence` trimmed, and never empty.
 *
 * END HEADER
 */

import type { AnyDescriptor, FileNameDisplay, ListedFile } from "@dts/common/fsal";

/** The file name, without the extension of a Markdown file when the setting hides it. */
export function listedFileName(
  descriptor: AnyDescriptor | ListedFile,
  showMarkdownExtensions: boolean,
): string {
  if (descriptor.type !== "file" || showMarkdownExtensions) {
    return descriptor.name;
  }
  return descriptor.name.slice(0, descriptor.name.length - descriptor.ext.length);
}

/** A document as a list, a tree or a search shows it. */
export interface DocumentLabel {
  name: string;
  /**
   * The rest of what names the document: the file name when `name` is a title,
   * and the title when `name` is the file name. Undefined when it says no more
   * than `name`.
   */
  addition?: string;
  /** Which of the two is the file name: a narrow row cuts the title first. */
  fileNameIs: "name" | "addition";
}

/**
 * The label of a document. Its name is the YAML title or the first heading,
 * each where `fileNameDisplay` asks for it, and else the file name. Titles
 * repeat (each folder has a README with a like heading), and an author looks
 * for a file by the name that it has on disk, so the label always carries the
 * file name.
 */
export function documentLabel(
  descriptor: AnyDescriptor | ListedFile,
  display: FileNameDisplay,
  showMarkdownExtensions: boolean,
): DocumentLabel {
  const fileName = listedFileName(descriptor, showMarkdownExtensions);
  if (descriptor.type !== "file") {
    return { name: fileName, fileNameIs: "name" };
  }
  const { yamlTitle, firstHeading } = descriptor;
  const chosen =
    (display.includes("title") ? yamlTitle : undefined) ??
    (display.includes("heading") ? firstHeading : null);
  const known = chosen ?? yamlTitle ?? firstHeading;
  if (known === null || known === fileName || known === listedFileName(descriptor, false)) {
    return { name: fileName, fileNameIs: "name" };
  }
  return chosen === null
    ? { name: fileName, addition: known, fileNameIs: "name" }
    : { name: chosen, addition: fileName, fileNameIs: "addition" };
}

/** The name that the file manager lists, without its addition. */
export function listedDocumentName(
  descriptor: AnyDescriptor | ListedFile,
  display: FileNameDisplay,
  showMarkdownExtensions: boolean,
): string {
  return documentLabel(descriptor, display, showMarkdownExtensions).name;
}

/** The title that the author gave a document: the YAML title, else the first heading. */
export function authoredTitle(descriptor: AnyDescriptor | ListedFile): string | undefined {
  return descriptor.type === "file"
    ? (descriptor.yamlTitle ?? descriptor.firstHeading ?? undefined)
    : undefined;
}

/**
 * The title of a document: the YAML title, the first heading, the first
 * sentence, the file name without its extension. No setting changes it.
 */
export function documentTitle(descriptor: AnyDescriptor | ListedFile): string {
  if (descriptor.type !== "file") {
    return descriptor.name;
  }
  const title = authoredTitle(descriptor);
  if (title !== undefined) {
    return title;
  }
  if (descriptor.firstSentence !== null) {
    return descriptor.firstSentence;
  }
  return listedFileName(descriptor, false);
}
