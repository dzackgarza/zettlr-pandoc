/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        sha256Text
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The one SHA-256-of-text function in the application.
 *
 *                  Content hashes are a wire contract: the renderer computes
 *                  the hash it binds a review decision to, and main compares
 *                  that string against its own working text. Every caller
 *                  takes this function, so there is one encoding of the
 *                  text. The digest itself comes from Node.js where it is
 *                  there: main hashes whole documents while the user types,
 *                  and OpenSSL does that seventy times as fast as
 *                  JavaScript. A window has no synchronous digest of its
 *                  own (Web Crypto answers with a promise), so it takes the
 *                  one of @noble/hashes.
 *
 * END HEADER
 */

import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

const node = globalThis.process?.getBuiltinModule?.("node:crypto");

/** The lowercase hex SHA-256 of `text` encoded as UTF-8. */
export const sha256Text: (text: string) => string =
  node === undefined ? sha256InJavaScript : (text) => node.hash("sha256", text);

/** The digest of a process without Node.js. Exported for its test. */
export function sha256InJavaScript(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}
