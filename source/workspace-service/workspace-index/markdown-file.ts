/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        parseFile function
 * CVM-Role:        Utility function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Parses a file, retrieving it from cache, if possible.
 *
 * END HEADER
 */

import safeAssign from "@common/util/safe-assign";
// Import the interfaces that we need
import { getFilesystemMetadata } from "@providers/fsal/util/get-fs-metadata";
import path from "path";
import type { ServiceLogger } from "../main-process";
import type DescriptorCache from "./descriptor-cache";
import type { MarkdownFileParser } from "./file-parser";
import type { IndexedMarkdownFile } from "./indexed-file";
import { readFileText } from "./read-file-text";

/**
 * Applies a cached file, saving time where the file is not being parsed.
 * @param {IndexedMarkdownFile} origFile The file object
 * @param {any} cachedFile The cache object to apply
 */
function applyCache(
  cachedFile: IndexedMarkdownFile,
  origFile: IndexedMarkdownFile,
): IndexedMarkdownFile {
  return safeAssign(cachedFile, origFile);
}

/**
 * Caches a file, but removes circular structures beforehand.
 * @param {Object} origFile The file to cache
 */
function cacheFile(origFile: IndexedMarkdownFile, cacheAdapter: DescriptorCache): void {
  cacheAdapter.set(origFile.path, structuredClone(origFile));
}

/**
 * Parses an absolute file path into a file descriptor, applying cache if appropriate
 *
 * @param   {string}                     filePath  The absolute file path
 * @param   {DescriptorCache}                  cache     The cache connector for retrieval without parsing
 * @param   {DirDescriptor}              parent    The parent descriptor (if non-root file)
 *
 * @return  {Promise<IndexedMarkdownFile>}            Resolves with a file descriptor
 */
export async function parse(
  filePath: string,
  cache: DescriptorCache | null,
  parser: MarkdownFileParser,
  logger?: ServiceLogger,
): Promise<IndexedMarkdownFile> {
  // First of all, prepare the file descriptor
  let file: IndexedMarkdownFile = {
    dir: path.dirname(filePath), // Containing dir
    path: filePath,
    name: path.basename(filePath),
    ext: path.extname(filePath),
    size: 0,
    id: "", // The ID, if there is one inside the file.
    tags: [], // All tags that are to be found inside the file's contents.
    links: [], // Any outlinks
    fileLinks: [],
    citekeys: [],
    type: "file",
    wordCount: 0,
    charCount: 0,
    modtime: 0, // Modification time
    creationtime: 0, // Creation time
    firstHeading: null,
    firstSentence: null,
    parsedWith: undefined,
    yamlTitle: undefined,
    aliases: [],
    frontmatter: null, // May contain frontmatter variables
    // DELIBERATELY NON-AUTHORITATIVE placeholder (review B21): the parser
    // replaces this empty snapshot with the document's actual reference
    // surface (issue #1). It survives only for files the parser skips
    // (e.g. the >10 MB guard below). Its sourceHash '' can never equal a
    // real 'fnv1a-…' hash, so hash-fenced workspace edits structurally
    // refuse to touch a document that carries it.
    references: {
      documentPath: filePath,
      sourceHash: "",
      definitions: [],
      occurrences: [],
      texLabels: [],
      misnamed: [],
      unknownPrefixes: [],
      numbered: [],
      numberedAt: [],
    },
  };

  // In any case, we need the most recent times.
  try {
    // Get lstat
    const metadata = await getFilesystemMetadata(filePath);
    file.modtime = metadata.modtime;
    file.creationtime = metadata.birthtime;
    file.size = metadata.size;
  } catch (err) {
    if (err instanceof Error) {
      err.message = "Error reading file " + filePath;
    }
    throw err; // Re-throw
  }

  if (file.size > 10_000_000) {
    logger?.warning(`Skipped parsing of file "${file.path}": Too large (>10 MB)`);
    return file;
  }

  // Before reading in the full file and parsing it,
  // let's check if the file has been changed
  let hasCache = false;
  const cachedFile = cache?.get(file.path);
  // If the modtime is still the same, we can apply the cache
  if (
    cachedFile !== undefined &&
    cachedFile.modtime === file.modtime &&
    cachedFile.type === "file" &&
    cachedFile.parsedWith === parser.identity
  ) {
    file = applyCache(cachedFile, file);
    hasCache = true;
  }

  if (!hasCache) {
    // Read in the file, parse the contents and make sure to cache the file
    const content = await readFileText(filePath);
    if (typeof content !== "string") {
      // A file without text is not cached: the next request reads it again.
      file.readError = content;
      cache?.del(file.path);
      return file;
    }
    parser.parse(file, content);
    if (cache !== null) {
      cacheFile(file, cache);
    }
  }

  return file;
}
