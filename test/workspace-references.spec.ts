/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Workspace references tests
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Which text of a document the labels of the workspace come
 *                  from, and who hears of a label that changed.
 *
 * END HEADER
 */

import "./provision-renderer-window-seams";
import { LanguageClient } from "@common/modules/language-client/language-client";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import { getConfigTemplate } from "@providers/config/get-config-template";
import { strict as assert } from "assert";
import { ServiceConfig } from "source/workspace-service/service-config";
import { setImmediate as nextTurn } from "timers/promises";
import {
  IndexedFiles,
  LanguageService,
  openTestDocument,
  type TestDocument,
} from "./language-service-seam";

const A = "/workspace/a.md";
const B = "/workspace/b.md";

function theorem(key: string, terms = ""): string {
  return `::: {.theorem #${key}${terms}}\nIt holds.\n:::\n`;
}

describe("The references of the workspaces", function () {
  let indexed: IndexedFiles;
  let service: LanguageService;
  /** The labels that changed since the last call, with the document. */
  let changes: Array<[string, string[]]>;

  function save(filePath: string, text: string): void {
    indexed.write(filePath, { references: extractReferences(filePath, text) });
  }

  /** The documents that define the label. */
  function sites(label: string): readonly string[] {
    return service.references.sites.get(label) ?? [];
  }

  async function edit(document: TestDocument, text: string): Promise<void> {
    document.dispatch({ changes: { from: 0, to: document.state.doc.length, insert: text } });
    await document.languageDocument?.headings(); // Sends the text before.
  }

  beforeEach(function () {
    indexed = new IndexedFiles();
    service = new LanguageService(indexed, new ServiceConfig(getConfigTemplate("en-US")), "");
    changes = [];
    service.references.onDefinitionsChanged((labels, documentPath) => {
      changes.push([documentPath, labels]);
    });
  });

  afterEach(function () {
    service.close();
  });

  it("takes the labels of an open text before those of the file, until each window closed it", async function () {
    save(A, theorem("thm:saved"));
    const clients = [0, 1].map(() => new LanguageClient((take) => take(service.connect())));
    const [first, second] = clients.map((client) =>
      openTestDocument(client, A, theorem("thm:saved")),
    );
    await edit(first, theorem("thm:open"));
    assert.deepEqual([sites("thm:open"), sites("thm:saved")], [[A], []]);
    save(A, theorem("thm:elsewhere"));
    assert.deepEqual([sites("thm:open"), sites("thm:elsewhere")], [[A], []]);

    first.languageDocument?.close();
    await edit(second, theorem("thm:second"));
    assert.deepEqual([sites("thm:open"), sites("thm:second")], [[], [A]]);
    // A window that ends closes nothing by itself.
    service.ends[1].close();
    while (sites("thm:second").length > 0) {
      await nextTurn();
    }
    assert.deepEqual(sites("thm:elsewhere"), [A]);
  });

  it("keeps the labels of an open document whose file is deleted or outside the workspaces", async function () {
    save(A, theorem("thm:a"));
    const client = new LanguageClient((take) => take(service.connect()));
    await edit(openTestDocument(client, A, ""), theorem("thm:a"));
    await edit(openTestDocument(client, "/elsewhere/c.md", ""), theorem("thm:c"));
    indexed.remove(A);
    assert.deepEqual([sites("thm:a"), sites("thm:c")], [[A], ["/elsewhere/c.md"]]);
  });

  it("names each label that has other definitions, and no other", function () {
    save(A, theorem("thm:a") + theorem("thm:both"));
    save(B, theorem("thm:both") + "It uses @thm:a.\n");
    changes = [];
    save(A, "Some text.\n\n" + theorem("thm:a") + theorem("thm:both"));
    assert.deepEqual(changes, []);
    save(B, "Now without a reference.\n");
    assert.deepEqual(changes, [[B, ["thm:both"]]]);
    save(A, theorem("thm:a", ' title="Genus [forms]"') + theorem("thm:both"));
    indexed.remove(A);
    assert.deepEqual(changes.at(-1), [A, ["thm:a", "thm:both"]]);
    assert.deepEqual([...service.references.sites], []);
  });

  it("counts each definition of a label that a document defines twice", function () {
    save(A, theorem("thm:a") + theorem("thm:a"));
    assert.deepEqual(sites("thm:a"), [A, A]);
    save(A, theorem("thm:a"));
    assert.deepEqual(sites("thm:a"), [A]);
  });
});
