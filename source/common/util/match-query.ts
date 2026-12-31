/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        matchQuery
 * CVM-Role:        Utility Function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     A utility function that generates a function which can be
 *                  used to match descriptors against a query. The query string
 *                  should be passed prior and can contain the "#"-sign as a
 *                  special character which, if it's alone, matches any file
 *                  that contains tags, or, if it's followed by characters,
 *                  matches tags that include these.
 *
 * END HEADER
 */

import type { AnyDescriptor, MDFileDescriptor } from "@dts/common/fsal";

/** Whether a query word names what a file shows of itself: its tags, title or first heading. */
function fileMatches(file: MDFileDescriptor, word: string): boolean {
  // A "#" alone matches each file with tags.
  if (word.startsWith("#") && file.tags.some((tag) => tag.includes(word.slice(1)))) {
    return true;
  }
  const { yamlTitle, firstHeading } = file;
  return [yamlTitle, firstHeading].some((label) => label?.toLowerCase().includes(word));
}

/**
 * Returns a filter of descriptors (Markdown files, code files, directories)
 * for a query. Each word of the query must be in the name of the item, in its
 * title, its first heading or its tags, or in the path of the folder that
 * holds it. The search reads the same of an item whatever the lists show of it.
 *
 * @param   {string}    query     The words, in lower case
 * @param   {Function}  folderOf  The path of the folder that holds an item, from
 *                                the folder that the search is of
 *
 * @return  {Function}            Whether a descriptor matches
 */
export default function matchQuery(
  query: string,
  folderOf: (item: AnyDescriptor) => string,
): (item: AnyDescriptor) => boolean {
  const words = query.split(" ").filter((word) => word !== "");
  return (item) =>
    words.every(
      (word) =>
        item.name.toLowerCase().includes(word) ||
        (item.type === "file" && fileMatches(item, word)) ||
        folderOf(item).toLowerCase().includes(word),
    );
}
