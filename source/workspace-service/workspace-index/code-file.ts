/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        parseFile function
 * CVM-Role:        Utility function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Parses a code file, retrieving it from cache, if possible.
 *
 * END HEADER
 */

import { LATEX_EXT } from "@common/util/file-extention-checks";
import { texReferenceSnapshot } from "@dzack/pandoc-editor/references/tex-references";
import { hasExt } from "@dzack/pandoc-editor/util/file-extension";
import { getFilesystemMetadata } from "@providers/fsal/util/get-fs-metadata";
import path from "path";
import type DescriptorCache from "./descriptor-cache";
import type { IndexedCodeFile } from "./indexed-file";
import { readFileText } from "./read-file-text";

/**
 * The version of what the index reads in a LaTeX file. A change to it must
 * move it, so that cached descriptors of another version are read again.
 */
const LATEX_READER = "latex-2";

/** The identity of the reader of a code file; only a LaTeX file has one. */
export function codeFileReader(filePath: string): string | undefined {
  return hasExt(filePath, LATEX_EXT) ? LATEX_READER : undefined;
}

/**
 * Caches a file, but removes circular structures beforehand.
 * @param {IndexedCodeFile} origFile The file to cache
 */
function cacheFile(origFile: IndexedCodeFile, cacheAdapter: DescriptorCache): void {
  cacheAdapter.set(origFile.path, structuredClone(origFile));
}

export async function parse(
  filePath: string,
  cache: DescriptorCache | null,
): Promise<IndexedCodeFile> {
  // First of all, prepare the file descriptor
  let file: IndexedCodeFile = {
    dir: path.dirname(filePath), // Containing dir
    path: filePath,
    name: path.basename(filePath),
    ext: path.extname(filePath),
    size: 0,
    type: "code",
    modtime: 0, // Modification time
    creationtime: 0, // Creation time
  };

  // In any case, we need the most recent times.
  try {
    const metadata = await getFilesystemMetadata(filePath);
    file.modtime = metadata.modtime;
    file.size = metadata.size;
    file.creationtime = metadata.birthtime;
  } catch (err) {
    if (err instanceof Error) {
      err.message = "Error reading file " + filePath;
    }
    throw err; // Re-throw
  }

  // Before reading in the full file and parsing it,
  // let's check if the file has been changed
  let hasCache = false;
  const cachedFile = cache?.get(file.path);
  // If the modtime is still the same, we can apply the cache.
  if (
    cachedFile !== undefined &&
    cachedFile.modtime === file.modtime &&
    cachedFile.type === "code" &&
    cachedFile.parsedWith === codeFileReader(filePath)
  ) {
    file = { ...cachedFile, ...file };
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
    const reader = codeFileReader(filePath);
    if (reader !== undefined) {
      file.parsedWith = reader;
      file.references = texReferenceSnapshot(filePath, content);
    }
    if (cache !== null) {
      cacheFile(file, cache);
    }
  }

  return file;
}
