/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        getBibliographyForDescriptor, bibliographyFiles
 * CVM-Role:        Utility function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     A simple utility function making it easy to retrieve a file's
 *                  citation library.
 *
 * END HEADER
 */

import type { AnyDescriptor, MDFileDescriptor, ProjectSettings } from "@dts/common/fsal";
import type { CitationDatabase } from "@dzack/pandoc-editor/references/citation-database";
import { CITEPROC_MAIN_DB } from "@dzack/pandoc-editor/references/citation-database";

/**
 * Resolves the descriptor for a directory path, if it is known.
 */
export type DirectoryLookup = (dirPath: string) => Promise<AnyDescriptor | undefined>;

export interface ResolvedProjectContext {
  rootPath: string;
  project: ProjectSettings;
}

/**
 * The closest Project that holds the directory `directoryPath`, the directory
 * itself included. A file has the Project of its folder, so this also
 * answers for a document whose file is gone.
 */
export async function resolveProjectContextForDirectory(
  directoryPath: string,
  lookup: DirectoryLookup,
): Promise<ResolvedProjectContext | null> {
  let current = directoryPath;
  while (true) {
    const directory = await lookup(current);
    if (directory?.type !== "directory") {
      return null;
    }
    if (directory.settings.project !== null) {
      return { rootPath: directory.path, project: directory.settings.project };
    }
    if (directory.dir === directory.path) {
      return null;
    }
    current = directory.dir;
  }
}

/**
 * Takes a descriptor and returns the appropriate citation library for it. NOTE:
 * You still have to check whether there is a library loaded, this simply returns
 * a path (or the CITEPROC_MAIN_DB constant).
 *
 * @param   {MDFileDescriptor}  descriptor  The descriptor, or the front
 *                                          matter of a document
 *
 * @return  {string}                        The appropriate library
 */
export function getBibliographyForDescriptor(
  descriptor: Pick<MDFileDescriptor, "frontmatter">,
  project: ProjectSettings | null = null,
): CitationDatabase {
  const frontmatter: unknown = descriptor.frontmatter;
  if (typeof frontmatter === "object" && frontmatter !== null && "bibliography" in frontmatter) {
    const library = (frontmatter as { bibliography?: unknown }).bibliography;

    if (typeof library === "string" && library.trim() !== "") {
      return library.trim();
    }

    if (
      Array.isArray(library) &&
      library.length > 0 &&
      library.every((item): item is string => typeof item === "string")
    ) {
      return library.map((item) => item.trim());
    }
  }

  if (project?.manifest.kind === "quarto" && project.manifest.bibliographies.length > 0) {
    const bibliographies = [...project.manifest.bibliographies];
    if (!bibliographies.includes(CITEPROC_MAIN_DB)) {
      bibliographies.push(CITEPROC_MAIN_DB);
    }
    return bibliographies;
  }

  return CITEPROC_MAIN_DB;
}

/**
 * The files of a citation database: `CITEPROC_MAIN_DB` is the main library
 * (`export.cslLibrary`), and a main library of '' is no file.
 */
export function bibliographyFiles(database: CitationDatabase, mainLibrary: string): string[] {
  return (Array.isArray(database) ? database : [database])
    .map((entry) => (entry === CITEPROC_MAIN_DB ? mainLibrary : entry))
    .filter((entry) => entry !== "");
}
