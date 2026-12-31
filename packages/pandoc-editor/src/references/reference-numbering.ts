/**
 * Deterministic editor-local numbering for workspace references.
 *
 * These numbers are presentation aids only. Export filters and writers retain
 * full ownership of exported numbering, which may differ. The editor number
 * has three components:
 *
 *   project-or-standalone-group.document.family-local-ordinal
 *
 * Project roots are ordered by path. A document belongs to the innermost
 * Project root that holds it. Files inside a Project use the authored
 * ProjectSettings.files order; omitted files follow in path order. Documents
 * outside every Project share one final standalone group and are path ordered.
 * Within a document, each reference family has its own counter in source
 * order. Thus the second figure in the first document of the first Project is
 * `Figure 1.1.2`, while the first lemma there is `Lemma 1.1.1`.
 *
 * The first two components depend on the documents and the Projects only, so
 * an edit inside a document changes ordinals of that document alone.
 *
 * Renderer-safe: no Node built-ins, filesystem access, or CodeMirror imports.
 */

import { containingRoot } from "./project-reference-status";
import type { ProjectRootSpec, ReferenceDefinition, ReferenceFamily } from "./types";

function normalizedPath(value: string): string {
  const slashes = value.replace(/\\/g, "/").replace(/\/+$/g, "");
  return slashes === "" ? "/" : slashes;
}

function pathInRoot(rootPath: string, relativePath: string): string {
  const root = normalizedPath(rootPath);
  const relative = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
  return root === "/" ? `/${relative}` : `${root}/${relative}`;
}

/** Compares two documents or Projects by the path that `pathOf` gives. */
function byPath<T>(pathOf: (item: T) => string): (a: T, b: T) => number {
  return (a, b) => normalizedPath(pathOf(a)).localeCompare(normalizedPath(pathOf(b)));
}

/**
 * The first two components of the numbers of each document, as `group.document`.
 *
 * @param   {string[]}           documentPaths  The documents with a uniquely defined label
 * @param   {ProjectRootSpec[]}  projectRoots   Every Project of the workspaces
 */
export function documentNumbers(
  documentPaths: Iterable<string>,
  projectRoots: readonly ProjectRootSpec[],
): Map<string, string> {
  const roots = [...projectRoots].sort(byPath((root) => root.rootPath));
  const documentsByRoot = new Map<ProjectRootSpec | undefined, string[]>();
  for (const documentPath of [...documentPaths].sort(byPath((path) => path))) {
    const root = containingRoot(documentPath, roots);
    const documents = documentsByRoot.get(root);
    if (documents === undefined) {
      documentsByRoot.set(root, [documentPath]);
    } else {
      documents.push(documentPath);
    }
  }

  const numbers = new Map<string, string>();
  for (const [root, documents] of documentsByRoot) {
    const group = root === undefined ? roots.length + 1 : roots.indexOf(root) + 1;
    const listed = new Map(
      root?.files.map((file, index) => [
        normalizedPath(pathInRoot(root.rootPath, file)),
        index + 1,
      ]),
    );
    let last = root?.files.length ?? 0;
    for (const documentPath of documents) {
      const ordinal = listed.get(normalizedPath(documentPath)) ?? ++last;
      numbers.set(documentPath, `${group}.${ordinal}`);
    }
  }
  return numbers;
}

/**
 * The last component of the number of each label, from the definitions of one
 * document that no other definition of the same label contradicts.
 */
export function familyOrdinals(definitions: readonly ReferenceDefinition[]): Map<string, number> {
  const ordinals = new Map<string, number>();
  const counts = new Map<ReferenceFamily, number>();
  const inSourceOrder = [...definitions].sort(
    (a, b) => a.range.from - b.range.from || a.key.localeCompare(b.key),
  );
  for (const { family, key } of inSourceOrder) {
    const ordinal = (counts.get(family) ?? 0) + 1;
    counts.set(family, ordinal);
    ordinals.set(key, ordinal);
  }
  return ordinals;
}
