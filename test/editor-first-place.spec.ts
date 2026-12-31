/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the place that an author gets in a new document
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Where the caret is, and what the author sees, in a document
 *                  that they open for the first time.
 *
 * END HEADER
 */

import "./document-collaboration-ipc-double";
import { EditorView } from "@codemirror/view";
import { DocumentType } from "@dts/common/documents";
import { strict as assert } from "assert";
import MarkdownEditor from "source/common/modules/markdown-editor";
import { getDefaultConfig } from "source/common/modules/markdown-editor/util/configuration";

const FRONT_MATTER = "---\ntitle: A note\n---\n";

describe("A document that the author opens for the first time", function () {
  let editor: MarkdownEditor;

  async function open(content: string): Promise<{ line: number; card: boolean }> {
    const never = new Promise<never>(() => {});
    editor = new MarkdownEditor(
      new EditorView(),
      "leaf",
      "window",
      "/tmp/first.md",
      {
        fetchDoc: async () => ({ content, type: DocumentType.Markdown, startVersion: 0 }),
        pullUpdates: async () => await never,
        pushUpdates: async () => true,
        fetchPlace: async () => undefined,
        keepPlace: () => {},
        leavePlace: () => {},
      },
      getDefaultConfig(),
    );
    await editor.ready;
    editor.show();
    const { state, dom } = editor.instance;
    return {
      line: state.doc.lineAt(state.selection.main.head).number,
      card: dom.querySelector(".yaml-frontmatter-card") !== null,
    };
  }

  afterEach(function () {
    editor.instance.destroy();
  });

  it("shows the card of its front matter, with the caret on the line after it", async function () {
    assert.deepEqual(await open(`${FRONT_MATTER}\nText.\n`), { line: 4, card: true });
  });

  it("has the caret at its start without front matter", async function () {
    assert.deepEqual(await open("Text.\n\n---\nkey: value\n---\n\nMore.\n"), {
      line: 1,
      card: true,
    });
  });
});
