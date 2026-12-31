/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        imageSourceUri tester
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The place from which a window loads the image of a
 *                  document, for each way to write its source.
 *
 * END HEADER
 */

import assert from "node:assert/strict";

import { imageSourceUri } from "../source/common/util/image-source-uri";

const base = "/home/foo/documents";

describe("Utility#imageSourceUri()", function () {
  for (const [source, expected] of [
    ["figures/curve.png", "safe-file:///home/foo/documents/figures/curve.png"],
    // A path that the author has not finished asks no host.
    ["figures.old/curve.pn", "safe-file:///home/foo/documents/figures.old/curve.pn"],
    ["<figures/a curve.png>", "safe-file:///home/foo/documents/figures/a%20curve.png"],
    ["../curve.png", "safe-file:///home/foo/curve.png"],
    ["/home/bar/curve.png", "safe-file:///home/bar/curve.png"],
    ["https://www.example.com/curve.png", "https://www.example.com/curve.png"],
    ["data:image/png;base64,iVBORw0KGgo=", "data:image/png;base64,iVBORw0KGgo="],
  ]) {
    it(`loads ${source} from ${expected}`, function () {
      assert.equal(imageSourceUri(source, base), expected);
    });
  }
});
