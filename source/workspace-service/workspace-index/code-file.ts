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

import safeAssign from "@common/util/safe-assign";
// Import the interfaces that we need
import type { CodeFileDescriptor } from "@dts/common/fsal";
import extractBOM from "@providers/fsal/util/extract-bom";
import { extractLinefeed } from "@providers/fsal/util/extract-linefeed";
import { getFilesystemMetadata } from "@providers/fsal/util/get-fs-metadata";
import path from "path";
import type DescriptorCache from "./descriptor-cache";
import { readFileText } from "./read-file-text";

/**
 * Applies a cached file, saving time where the file is not being parsed.
 * @param {CodeFileDescriptor} origFile The file object
 * @param {any} cachedFile The cache object to apply
 */
function applyCache(
  cachedFile: CodeFileDescriptor,
  origFile: CodeFileDescriptor,
): CodeFileDescriptor {
  return safeAssign(cachedFile, origFile);
}

/**
 * Caches a file, but removes circular structures beforehand.
 * @param {CodeFileDescriptor} origFile The file to cache
 */
function cacheFile(origFile: CodeFileDescriptor, cacheAdapter: DescriptorCache): void {
  cacheAdapter.set(origFile.path, structuredClone(origFile));
}

function parseFileContents(file: CodeFileDescriptor, content: string): void {
  // Determine linefeed to preserve on saving so that version control
  // systems don't complain.
  file.bom = extractBOM(content);
  file.linefeed = extractLinefeed(content);
}

export async function parse(
  filePath: string,
  cache: DescriptorCache | null,
): Promise<CodeFileDescriptor> {
  // First of all, prepare the file descriptor
  let file: CodeFileDescriptor = {
    dir: path.dirname(filePath), // Containing dir
    path: filePath,
    name: path.basename(filePath),
    ext: path.extname(filePath),
    size: 0,
    bom: "", // Default: No BOM
    type: "code",
    modtime: 0, // Modification time
    creationtime: 0, // Creation time
    linefeed: "\n",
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
    cachedFile.type === "code"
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
    parseFileContents(file, content);
    if (cache !== null) {
      cacheFile(file, cache);
    }
  }

  return file;
}
