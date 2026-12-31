/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        documentPreview
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The front matter of a Markdown file and the first lines of
 *                  its text, for the hover previews of links and for the
 *                  export. Both come from the syntax tree, so they are read
 *                  in the workspace service and not in the main process.
 *
 * END HEADER
 */

import extractYamlFrontmatter from "@common/util/extract-yaml-frontmatter";
import { readDocumentFile } from "@providers/fsal/util/document-file";
import type { DocumentPreview } from "./ipc-contract";

const MAX_LENGTH = 300;
const MAX_LINES = 10;

/** The front matter and the opening of the file, as they are on disk now. */
export async function documentPreview(filePath: string): Promise<DocumentPreview> {
  const { frontmatter, content } = extractYamlFrontmatter((await readDocumentFile(filePath)).text);

  let opening = "";
  for (const line of content.split("\n", MAX_LINES)) {
    const remaining = MAX_LENGTH - opening.length;
    if (remaining < 0) {
      break;
    }
    opening += line.length <= remaining ? line + "\n" : line.slice(0, remaining) + "…";
  }
  return { frontmatter, opening };
}
