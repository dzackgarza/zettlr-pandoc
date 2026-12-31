/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        parseAttachment function
 * CVM-Role:        Utility function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The attachment dummy object builder.
 *
 * END HEADER
 */

import type { OtherFileDescriptor } from "@dts/common/fsal";
import { getFilesystemMetadata } from "@providers/fsal/util/get-fs-metadata";
import path from "path";
import type DescriptorCache from "./descriptor-cache";

export async function parse(absPath: string, cache: DescriptorCache): Promise<OtherFileDescriptor> {
  let attachment: OtherFileDescriptor = {
    path: absPath,
    name: path.basename(absPath),
    ext: path.extname(absPath),
    size: 0,
    dir: path.dirname(absPath),
    modtime: 0,
    creationtime: 0,
    type: "other",
  };

  try {
    const metadata = await getFilesystemMetadata(absPath);
    attachment.modtime = metadata.modtime;
    attachment.creationtime = metadata.birthtime;
    attachment.size = metadata.size;
  } catch (err) {
    if (err instanceof Error) {
      err.message = `Error reading file ${absPath};: ${err.message}`;
    }
    throw err; // Rethrow
  }

  if (!cache.has(attachment.path)) {
    cache.set(attachment.path, attachment);
  }

  return attachment;
}
