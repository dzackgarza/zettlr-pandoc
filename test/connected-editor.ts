/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        An editor view connected to a document authority
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     A view of one document on the production connection
 *                  (`DocumentConnection`), without the other extensions of the
 *                  application's editor. `destroy` ends the connection too.
 *
 * END HEADER
 */

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  DocumentConnection,
  documentAuthority,
  type PullUpdateCallback,
  type PushUpdateCallback,
} from "source/common/modules/markdown-editor/plugins/remote-doc";
import {
  configField,
  getDefaultConfig,
} from "source/common/modules/markdown-editor/util/configuration";

export function connectedEditor(
  filePath: string,
  content: string,
  startVersion: number,
  pull: PullUpdateCallback,
  push: PushUpdateCallback,
): EditorView {
  const config = getDefaultConfig();
  const view = new EditorView({
    parent: document.body,
    state: EditorState.create({
      doc: content,
      extensions: [
        configField.init(() => ({ ...config, metadata: { ...config.metadata, path: filePath } })),
        documentAuthority(startVersion),
        EditorView.updateListener.of((update) => {
          connection.stateChanged(update.startState);
        }),
      ],
    }),
  });
  const connection = new DocumentConnection(view, filePath, pull, push);
  const destroy = view.destroy.bind(view);
  view.destroy = () => {
    connection.close();
    destroy();
  };
  return view;
}
