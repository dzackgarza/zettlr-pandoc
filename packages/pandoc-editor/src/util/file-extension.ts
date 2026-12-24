export const MD_EXT = [".md", ".rmd", ".qmd", ".markdown", ".txt", ".mdx", ".mkd"];

/**
 * Checks if the provided `filePath` has a filename extension from the list of
 * `extensions`. The case of the path and of an extension does not count
 * (`Paper.PDF` is a PDF), and an extension of a setting may omit its dot.
 *
 * @param   {string}    filePath    The file path in question
 * @param   {string[]}  extensions  The list of filename extensions to check
 *
 * @return  {boolean}               Whether the file has one of these extensions
 */
export function hasExt(filePath: string, extensions: string[]): boolean {
  const name = filePath.toLowerCase();
  return extensions.some((ext) => {
    const lower = ext.trim().toLowerCase();
    const normalized = lower === "" || lower.startsWith(".") ? lower : `.${lower}`;
    return normalized !== "" && name.endsWith(normalized);
  });
}

/**
 * Has the given path a valid Markdown file extension?
 *
 * @param   {string}   filePath  The path to check
 *
 * @return  {boolean}            True or false
 */
export function hasMarkdownExt(filePath: string): boolean {
  return hasExt(filePath, MD_EXT);
}
