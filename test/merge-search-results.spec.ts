/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the merge of search results that arrive in batches
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The global search gives its results in batches. The list
 *                  keeps the order of the paths, and the newest result of a
 *                  file replaces the earlier one.
 *
 * END HEADER
 */

import {
  compareDocumentPaths,
  mergeSortedByDocumentPath,
} from "@common/util/merge-sorted-by-document-path";
import { strict as assert } from "assert";
import type { FileSearchResult } from "source/workspace-service/search/ipc-contract";

function result(documentPath: string, marker: number): FileSearchResult {
  return {
    documentPath,
    sourceHash: String(marker).padStart(64, "0"),
    replaceable: true,
    matches: [],
  };
}

describe("The results of the global search", function () {
  it("merges streamed search batches in path order and lets the newest file result replace an older one", function () {
    const existing = [result("/b.md", 1), result("/d.md", 1)];
    const incoming = [result("/c.md", 2), result("/b.md", 2), result("/a.md", 2)];
    const merged = mergeSortedByDocumentPath(existing, incoming);

    assert.deepEqual(
      merged.map((item) => item.documentPath),
      ["/a.md", "/b.md", "/c.md", "/d.md"],
    );
    assert.equal(
      merged.find((item) => item.documentPath === "/b.md")?.sourceHash,
      result("/b.md", 2).sourceHash,
    );
  });

  it("only grows at its end while a search reads the files in the order of the list", function () {
    const read = ["/a/B.md", "/a/a b.md", "/a/a.md", "/a-c/d.md", "/é.md"].sort(
      compareDocumentPaths,
    );
    let listed: FileSearchResult[] = [];
    for (const [position, documentPath] of read.entries()) {
      listed = mergeSortedByDocumentPath(listed, [result(documentPath, 1)]);
      assert.deepEqual(
        listed.map((item) => item.documentPath),
        read.slice(0, position + 1),
      );
    }
  });
});
