/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Workspace wikilink resolution
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Resolves a `[[target]]` wikilink to one workspace document
 *                  by durable keys, after Obsidian's link model
 *                  (https://help.obsidian.md/links): a link names a document,
 *                  not a location, so moving a file does not break it.
 *
 * END HEADER
 */

import path from "path-browserify";
import type { WikilinkFormat } from "../markdown-utils/index";
import { hasMarkdownExt } from "./file-extension";
import { splitWikilinkTarget } from "./wikilink-target";

/** What a document is known by. */
export interface WikilinkDocument {
  /** Absolute path of the document. */
  path: string;
  /** The workspace root that contains the document. */
  root: string;
  /** The Zettelkasten ID, or '' when the document has none. */
  id: string;
  /** The YAML `title`. */
  title: string | undefined;
  /** The YAML `aliases`. */
  aliases: string[];
}

export type WikilinkResolution =
  | {
      status: "resolved";
      path: string;
      /** The written form: the shortest unique path suffix of `path`. */
      canonical: string;
      /** The target named a path relative to the linking document. */
      relative: boolean;
    }
  | { status: "ambiguous"; candidates: string[] }
  | { status: "missing" };

/**
 * The index of the heading that a `#fragment` names: the first heading whose
 * text is the fragment, ignoring case. -1 when no heading has that text.
 */
export function fragmentHeadingIndex(
  headings: Array<{ content: string }>,
  fragment: string,
): number {
  return headings.findIndex(
    (heading) => heading.content.trim().toLowerCase() === fragment.toLowerCase(),
  );
}

function isRelativeTarget(target: string): boolean {
  return target.startsWith("./") || target.startsWith("../") || path.isAbsolute(target);
}

function withoutMarkdownExt(filePath: string): string {
  return hasMarkdownExt(filePath) ? filePath.slice(0, -path.extname(filePath).length) : filePath;
}

function normalizedKey(target: string): string {
  return withoutMarkdownExt(target.split(path.sep).join("/")).toLowerCase();
}

function addTo(map: Map<string, Set<string>>, key: string, documentPath: string): void {
  const entries = map.get(key);
  if (entries === undefined) {
    map.set(key, new Set([documentPath]));
  } else {
    entries.add(documentPath);
  }
}

function removeFrom(map: Map<string, Set<string>>, key: string, documentPath: string): void {
  const entries = map.get(key);
  entries?.delete(documentPath);
  if (entries?.size === 0) {
    map.delete(key);
  }
}

function sameDocument(a: WikilinkDocument, b: WikilinkDocument): boolean {
  return (
    a.root === b.root &&
    a.id === b.id &&
    a.title === b.title &&
    a.aliases.length === b.aliases.length &&
    a.aliases.every((alias, index) => alias === b.aliases[index])
  );
}

/**
 * The workspace's wikilink keys. A target resolves in tiers, and the first
 * tier with a match decides: the Zettelkasten ID, then the workspace-relative
 * path, then a path suffix (`note`, `dir/note`), then a YAML alias, then the
 * YAML title. The workspace-relative path comes before the suffixes, as in
 * Obsidian, so that it names its document even when it is also the end of a
 * deeper path (`x/note` and `y/x/note`). Matching ignores case and the Markdown extension. Two
 * matches in the deciding tier make the link ambiguous; a link never
 * silently picks one of them.
 */
export class WikilinkIndex {
  private readonly documents = new Map<string, WikilinkDocument>();
  private readonly byPath = new Map<string, Set<string>>();
  private readonly ids = new Map<string, Set<string>>();
  private readonly workspacePaths = new Map<string, Set<string>>();
  private readonly suffixes = new Map<string, Set<string>>();
  private readonly aliases = new Map<string, Set<string>>();
  private readonly titles = new Map<string, Set<string>>();
  private readonly tiers = [
    this.ids,
    this.workspacePaths,
    this.suffixes,
    this.aliases,
    this.titles,
  ];

  constructor(documents: Iterable<WikilinkDocument> = []) {
    for (const document of documents) {
      this.set(document);
    }
  }

  /** The paths of the documents. */
  paths(): Iterable<string> {
    return this.documents.keys();
  }

  /**
   * Adds the document, or replaces what the index knew of it. Returns whether
   * the index changed.
   */
  set(document: WikilinkDocument): boolean {
    const known = this.documents.get(document.path);
    if (known !== undefined && sameDocument(known, document)) {
      return false;
    }
    if (known !== undefined) {
      this.changeKeys(known, removeFrom);
    }
    this.documents.set(document.path, document);
    this.changeKeys(document, addTo);
    return true;
  }

  /** Removes a document. Returns whether the index had it. */
  delete(documentPath: string): boolean {
    const known = this.documents.get(documentPath);
    if (known === undefined) {
      return false;
    }
    this.documents.delete(documentPath);
    this.changeKeys(known, removeFrom);
    return true;
  }

  private changeKeys(document: WikilinkDocument, change: typeof addTo): void {
    change(this.byPath, withoutMarkdownExt(document.path), document.path);
    if (document.id !== "") {
      change(this.ids, document.id.toLowerCase(), document.path);
    }
    const workspacePath = normalizedKey(path.relative(document.root, document.path));
    change(this.workspacePaths, workspacePath, document.path);
    const segments = workspacePath.split("/");
    for (let start = segments.length - 1; start >= 0; start--) {
      change(this.suffixes, segments.slice(start).join("/"), document.path);
    }
    for (const alias of document.aliases) {
      change(this.aliases, alias.toLowerCase(), document.path);
    }
    if (document.title !== undefined) {
      change(this.titles, document.title.toLowerCase(), document.path);
    }
  }

  /**
   * Resolves `target`, the part of a wikilink before `#` and `|`, written in
   * the document at `sourcePath`.
   */
  resolve(target: string, sourcePath: string): WikilinkResolution {
    // `[[#heading]]` names a heading of the linking document
    if (target === "") {
      return this.has(sourcePath)
        ? {
            status: "resolved",
            path: sourcePath,
            canonical: this.canonical(sourcePath),
            relative: false,
          }
        : { status: "missing" };
    }
    if (isRelativeTarget(target)) {
      const absolute = path.resolve(path.dirname(sourcePath), target);
      const documentPath = [...(this.byPath.get(withoutMarkdownExt(absolute)) ?? [])].at(-1);
      if (documentPath === undefined) {
        return { status: "missing" };
      }
      return {
        status: "resolved",
        path: documentPath,
        canonical: this.canonical(documentPath),
        relative: true,
      };
    }
    const matches = this.match(normalizedKey(target));
    if (matches.length === 0) {
      return { status: "missing" };
    }
    if (matches.length > 1) {
      return { status: "ambiguous", candidates: matches.sort() };
    }
    return {
      status: "resolved",
      path: matches[0],
      canonical: this.canonical(matches[0]),
      relative: false,
    };
  }

  /** The written form of a link to `documentPath`. */
  canonical(documentPath: string): string {
    const document = this.documents.get(documentPath);
    if (document === undefined) {
      throw new Error(`No workspace document at ${documentPath}`);
    }
    return this.shortestUniqueSuffix(document);
  }

  has(documentPath: string): boolean {
    return this.documents.has(documentPath);
  }

  private match(key: string): string[] {
    for (const tier of this.tiers) {
      const matches = tier.get(key);
      if (matches !== undefined) {
        return [...matches];
      }
    }
    return [];
  }

  /**
   * The shortest path suffix that resolves to `document` alone, in the file's
   * own spelling. When even the workspace-relative path is shared (the same
   * path in two workspaces), that path is the form, and links written with
   * it are reported as ambiguous.
   */
  private shortestUniqueSuffix(document: WikilinkDocument): string {
    const segments = withoutMarkdownExt(path.relative(document.root, document.path)).split(
      path.sep,
    );
    for (let start = segments.length - 1; start >= 0; start--) {
      const suffix = segments.slice(start).join("/");
      const matches = this.match(suffix.toLowerCase());
      if (matches.length === 1 && matches[0] === document.path) {
        return suffix;
      }
    }
    return segments.join("/");
  }
}

/**
 * How a workspace reads its wikilinks: the link format of the settings
 * (`zkn.linkFormat`), which decides the target of `[[a|b]]`, and the index
 * that resolves a target.
 */
export interface WikilinkReading {
  index: WikilinkIndex;
  linkFormat: WikilinkFormat;
}
