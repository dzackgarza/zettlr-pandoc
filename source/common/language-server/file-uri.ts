/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        fileUriOf, pathOfFileUri
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The URI that names a file in the language server protocol, and
 *                  the path that it names. The window and the service write the
 *                  same URI for one path, so each can compare URIs as text. The
 *                  drive letter of a Windows path keeps its case, because the
 *                  workspace index knows the file by that path. Neither `vscode-uri`
 *                  (which makes the letter lower case) nor `url` of Node (which a
 *                  window does not have) gives both.
 *
 * END HEADER
 */

/** The `file:` URI of an absolute path. */
export function fileUriOf(absolutePath: string): string {
  const isWindowsPath = /^(?:[a-z]:[\\/]|\\\\)/iu.test(absolutePath);
  const parts = absolutePath.split(isWindowsPath ? /[\\/]/u : "/");
  const encoded = parts.map(encodeURIComponent);
  if (!isWindowsPath) {
    return `file://${encoded.join("/")}`;
  }
  // `C:\\notes` is `file:///C:/notes`, and `\\\\host\\share` is `file://host/share`.
  return parts[0] === ""
    ? `file:${encoded.join("/")}`
    : `file:///${[parts[0], ...encoded.slice(1)].join("/")}`;
}

/** The path of the file that a URI of `fileUriOf` names. */
export function pathOfFileUri(uri: string): string {
  const { host, pathname, protocol } = new URL(uri);
  if (protocol !== "file:") {
    throw new Error(`Not the URI of a file: ${uri}`);
  }
  const decoded = decodeURIComponent(pathname);
  if (host !== "") {
    return `//${host}${decoded}`.replaceAll("/", "\\");
  }
  return /^\/[a-z]:/iu.test(decoded) ? decoded.slice(1).replaceAll("/", "\\") : decoded;
}
