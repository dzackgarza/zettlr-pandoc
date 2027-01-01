/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LatexLabels
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The labels that a reference in a LaTeX file finds: those of
 *                  each file of its LaTeX document, and those of the documents
 *                  that `\externaldocument` names, with their prefix. A file
 *                  that the workspace does not have is looked for on the disk,
 *                  in the folder of the file that includes it and in those of
 *                  the files above, as LaTeX Workshop does.
 *
 * END HEADER
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { hasErrnoCode } from "@common/util/is-errno-exception";
import { texReferencesIn } from "@dzack/pandoc-editor/references/tex-references";
import type { LatexFile } from "@dzack/pandoc-editor/references/types";
import type { WorkspaceReferences } from "../references";
import { latexFileNames } from "../references/latex-documents";
import type { WatchedValues } from "./watched-values";

/** What a LaTeX file outside of the workspace has; null when there is no such file. */
export async function readLatexFile(file: string): Promise<LatexFile | null> {
  try {
    return texReferencesIn(await readFile(file, "utf8")).latex;
  } catch (error) {
    if (hasErrnoCode(error, "ENOENT", "ENOTDIR", "EISDIR")) {
      return null;
    }
    throw error;
  }
}

/** The files of a LaTeX document, and whether each of them is known. */
interface ReadDocument {
  files: Map<string, LatexFile>;
  hasMain: boolean;
  isWhole: boolean;
}

export class LatexLabels {
  constructor(
    private readonly references: Pick<WorkspaceReferences, "snapshots" | "latexDocuments">,
    /** The LaTeX files outside of the workspace. */
    private readonly others: Pick<WatchedValues<LatexFile | null>, "get">,
  ) {}

  /**
   * The labels that a reference in this file finds, or undefined when they are
   * not known here: no main file leads to the file, such as a style file or a
   * part of a document that is not there, or only LaTeX finds the name of a
   * file, because a macro makes it.
   */
  async of(documentPath: string): Promise<Set<string> | undefined> {
    const document = await this.read(documentPath);
    if (!document.hasMain || !document.isWhole) {
      return undefined;
    }
    const labels = new Set<string>();
    for (const [file, latex] of document.files) {
      for (const label of latex.labels) {
        labels.add(label);
      }
      for (const { file: name, prefix } of latex.externals) {
        const external =
          name === null ? undefined : await this.find(file, name, [path.dirname(documentPath)]);
        const { files, isWhole } =
          external === undefined
            ? { files: new Map<string, LatexFile>(), isWhole: false }
            : await this.read(external);
        if (!isWhole) {
          return undefined;
        }
        for (const label of [...files.values()].flatMap((part) => part.labels)) {
          labels.add(prefix + label);
        }
      }
    }
    return labels;
  }

  private async read(documentPath: string): Promise<ReadDocument> {
    const { above, files } = this.references.latexDocuments().documentOf(documentPath);
    const mains = new Set(above);
    const paths = new Set(files);
    const found: ReadDocument = { files: new Map(), hasMain: false, isWhole: true };
    for (const file of mains) {
      const main = (await this.fileAt(file))?.main;
      const named = main === undefined ? undefined : await this.find(file, main, []);
      if (named !== undefined) {
        mains.add(named); // The loop comes to it.
        paths.add(named);
      }
    }
    const folders = [...new Set([...mains].map((file) => path.dirname(file)))];
    for (const file of paths) {
      const latex = await this.fileAt(file);
      if (latex === null) {
        continue;
      }
      found.files.set(file, latex);
      found.hasMain ||= latex.isMain && mains.has(file);
      for (const input of latex.inputs) {
        const included = input === null ? undefined : await this.find(file, input, folders);
        if (included !== undefined) {
          paths.add(included);
        }
        found.isWhole &&= input !== null;
      }
    }
    return found;
  }

  private async fileAt(file: string): Promise<LatexFile | null> {
    return this.references.snapshots.get(file)?.latex ?? (await this.others.get(file));
  }

  /** The file that another one names, in the workspace or on the disk. */
  private async find(
    file: string,
    name: string,
    folders: readonly string[],
  ): Promise<string | undefined> {
    const included = this.references.latexDocuments().included(file, name);
    if (included !== undefined) {
      return included;
    }
    for (const folder of new Set([path.dirname(file), ...folders])) {
      for (const candidate of latexFileNames(folder, name)) {
        if ((await this.others.get(candidate)) !== null) {
          return candidate;
        }
      }
    }
    return undefined;
  }
}
