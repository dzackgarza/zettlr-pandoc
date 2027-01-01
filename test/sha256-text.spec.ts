/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        SHA-256 of text, tests
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The digest of Node.js and the one of a window agree on
 *                  every text, because the two processes compare them.
 *
 * END HEADER
 */

import { strictEqual } from "node:assert";
import { sha256InJavaScript, sha256Text } from "@dzack/pandoc-editor/util/sha256";

describe("sha256Text", function () {
  it("gives the digest of FIPS 180-2 for “abc”", function () {
    strictEqual(
      sha256Text("abc"),
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("is one function in a window and in Node.js, half a surrogate pair included", function () {
    for (const text of ["", "abc", "ℤ[√2] ≅ 𝔽₉\r\n", "a\ud800b", "x".repeat(100_000)]) {
      strictEqual(sha256Text(text), sha256InJavaScript(text));
    }
  });
});
