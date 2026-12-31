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
 * Walks up the parent directories of a file and returns the settings of the
 * closest enclosing project, using only the descriptors already in the given
 * map. Returns null if no project is found -- which includes the case where the
 * map is not populated yet (e.g., during boot), so callers that can await IO
 * should use resolveProjectForDescriptor instead.
 *
 * @param   {MDFileDescriptor}            descriptor     The file
 * @param   {Map<string, AnyDescriptor>}  descriptorMap  Known descriptors
 *
 * @return  {ProjectSettings|null}                       The project settings
 */
export function resolveProjectForDescriptorSync(
  descriptor: MDFileDescriptor,
  descriptorMap: Map<string, AnyDescriptor>,
): ProjectSettings | null {
  let directory = descriptorMap.get(descriptor.dir);
  while (directory?.type === "directory") {
    if (directory.settings.project !== null) {
      return directory.settings.project;
    }
    if (directory.dir === directory.path) {
      break;
    }
    directory = descriptorMap.get(directory.dir);
  }
  return null;
}

/**
 * Same as resolveProjectForDescriptorSync, but falls back to the given lookup
 * for every directory the map does not know yet.
 *
 * @param   {MDFileDescriptor}            descriptor     The file
 * @param   {Map<string, AnyDescriptor>}  descriptorMap  Known descriptors
 * @param   {DirectoryLookup}             lookup         The fallback lookup
 *
 * @return  {Promise<ProjectSettings|null>}              The project settings
 */
export async function resolveProjectContextForDescriptor(
  descriptor: MDFileDescriptor,
  descriptorMap: Map<string, AnyDescriptor>,
  lookup: DirectoryLookup,
): Promise<ResolvedProjectContext | null> {
  return await resolveProjectContextForDirectory(descriptor.dir, descriptorMap, lookup);
}

/**
 * The closest Project that holds the directory `directoryPath`, the directory
 * itself included. A file has the Project of its folder, so this also
 * answers for a document whose file is gone.
 */
export async function resolveProjectContextForDirectory(
  directoryPath: string,
  descriptorMap: Map<string, AnyDescriptor>,
  lookup: DirectoryLookup,
): Promise<ResolvedProjectContext | null> {
  let current = directoryPath;
  while (true) {
    const directory = descriptorMap.get(current) ?? (await lookup(current));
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

export async function resolveProjectForDescriptor(
  descriptor: MDFileDescriptor,
  descriptorMap: Map<string, AnyDescriptor>,
  lookup: DirectoryLookup,
): Promise<ProjectSettings | null> {
  const context = await resolveProjectContextForDescriptor(descriptor, descriptorMap, lookup);
  return context === null ? null : context.project;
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
