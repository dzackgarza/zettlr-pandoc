// Installs process-wide test doubles; it must load before the modules that read them.
import "./provision-renderer-window-seams";
import { strict as assert } from "node:assert";
import "./provision-renderer-window-seams";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { proseCompletionMenuItem } from "source/common/modules/markdown-editor/context-menu/default-menu";
import type { DictionaryProviderIPCContract } from "source/workspace-service/dictionary/ipc-contract";
import { documentCollaborationIpcDouble } from "./document-collaboration-ipc-double";

type AddProseCompletion = DictionaryProviderIPCContract["add-prose-completion"];

interface AddProseCompletionMessage {
  command: "add-prose-completion";
  payload: AddProseCompletion["request"]["payload"];
}

describe("portable prose completion context action", function () {
  let request: PromiseWithResolvers<{ channel: string; message: AddProseCompletionMessage }>;

  beforeEach(function () {
    request = Promise.withResolvers();
    documentCollaborationIpcDouble.setServiceResponder(async (channel, message) => {
      request.resolve({ channel, message: message as AddProseCompletionMessage });
      return { added: true, filePath: "/portable/prose.txt" };
    });
  });

  const views: EditorView[] = [];

  afterEach(function () {
    documentCollaborationIpcDouble.reset();
    for (const view of views.splice(0)) {
      view.destroy();
    }
  });

  function viewFor(doc: string, anchor: number, head = anchor): EditorView {
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor, head },
        extensions: [markdownParser()],
      }),
    });
    views.push(view);
    return view;
  }

  it("adds a selected multi-word phrase when the menu is opened inside that selection", async function () {
    const doc = "Use on the other hand in this sentence.";
    const from = doc.indexOf("on the other hand");
    const to = from + "on the other hand".length;
    const view = viewFor(doc, from, to);
    const item = proseCompletionMenuItem(view, from + 4);
    assert.ok(item !== undefined && item.type === "normal");
    assert.strictEqual(item.label, "Add to prose completion dictionary");
    item.action?.();
    assert.deepStrictEqual(await request.promise, {
      channel: "dictionary-provider",
      message: {
        command: "add-prose-completion",
        payload: { entry: "on the other hand" },
      },
    });
  });

  it("adds the clicked word instead of an unrelated selection elsewhere", async function () {
    const doc = "selected phrase and therefore here";
    const from = 0;
    const to = "selected phrase".length;
    const clicked = doc.indexOf("therefore") + 3;
    const view = viewFor(doc, from, to);
    const item = proseCompletionMenuItem(view, clicked);
    assert.ok(item !== undefined && item.type === "normal");
    item.action?.();
    assert.strictEqual((await request.promise).message.payload.entry, "therefore");
  });
});
