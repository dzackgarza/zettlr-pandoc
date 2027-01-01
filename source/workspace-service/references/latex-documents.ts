/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LatexDocuments
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Which LaTeX files are one LaTeX document, as LaTeX Workshop
 *                  and TeXstudio find it: a main file with each file that it
 *                  includes or that names it as its main file, and those
 *                  that these include. The document of a
 *                  file is that of each main file above it, so a section that
 *                  two papers include finds the labels of both, and neither
 *                  paper finds those of the other. It imports nothing of Node,
 *                  since the visual tests put it in a page.
 *
 * END HEADER
 */

import type { LatexFile } from "@dzack/pandoc-editor/references/types";
import { pathDirname, resolvePath } from "@dzack/pandoc-editor/util/renderer-path-polyfill";

export interface LatexDocument {
  /** The file itself and the files that lead to it. */
  above: ReadonlySet<string>;
  /** Each file of the document. */
  files: ReadonlySet<string>;
}

/** The paths that the name of an included file can stand for in a folder, in the order of TeX. */
export function latexFileNames(folder: string, name: string): string[] {
  const named = resolvePath(folder, name);
  return [`${named}.tex`, named];
}

/** The files that these ones lead to, with them. */
function reached(
  from: Iterable<string>,
  links: ReadonlyMap<string, ReadonlySet<string>>,
): Set<string> {
  const files = new Set(from);
  for (const file of files) {
    for (const next of links.get(file) ?? []) {
      files.add(next); // The loop comes to it.
    }
  }
  return files;
}

export class LatexDocuments {
  private readonly includes = new Map<string, Set<string>>();
  private readonly includedBy = new Map<string, Set<string>>();
  private readonly documents = new Map<string, LatexDocument>();

  constructor(private readonly files: ReadonlyMap<string, LatexFile>) {
    for (const [file, { inputs, main }] of files) {
      for (const input of inputs) {
        this.include(file, input === null ? undefined : this.included(file, input));
      }
      if (main !== undefined) {
        this.include(this.mainOf(file, main), file);
      }
    }
  }

  private include(file: string | undefined, included: string | undefined): void {
    if (file === undefined || included === undefined) {
      return;
    }
    for (const [links, from, to] of [
      [this.includes, file, included],
      [this.includedBy, included, file],
    ] as const) {
      const others = links.get(from) ?? new Set();
      links.set(from, others.add(to));
    }
  }

  /**
   * The file that an inclusion names. LaTeX reads it from the folder of the
   * main file, which is that of the including file or one above it.
   */
  included(file: string, input: string): string | undefined {
    for (let folder = pathDirname(file); ; folder = pathDirname(folder)) {
      const found = latexFileNames(folder, input).find((name) => this.files.has(name));
      if (found !== undefined || folder === pathDirname(folder)) {
        return found;
      }
    }
  }

  /** The main file that a file names for itself, from its own folder. */
  mainOf(file: string, main: string): string | undefined {
    return latexFileNames(pathDirname(file), main).find((name) => this.files.has(name));
  }

  documentOf(file: string): LatexDocument {
    let document = this.documents.get(file);
    if (document === undefined) {
      const above = reached([file], this.includedBy);
      document = { above, files: reached(above, this.includes) };
      this.documents.set(file, document);
    }
    return document;
  }
}
