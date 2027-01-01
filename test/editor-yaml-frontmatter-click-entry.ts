import { standardKeymap } from "@codemirror/commands";
import { codeFolding, foldedRanges } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { foldGutter } from "@dzack/pandoc-editor/plugins/fold-gutter";
import { defaultLight, editorTheme } from "@dzack/pandoc-editor/theme/editor";
import { renderYamlFrontmatter } from "source/common/modules/markdown-editor/renderers/render-yaml-frontmatter";
import { configField } from "source/common/modules/markdown-editor/util/configuration";

const doc = `---
title: Cursor mapping proof
tags:
  - moduli
  - compactification
author:
  - name: A. Author
    affiliation: NCTS
draft: false
---

# Body
Body text stays put.
${"\nA paragraph.\n".repeat(60)}`;

interface Point {
  x: number;
  y: number;
}

interface YamlClickTarget extends Point {
  from: number;
  to: number;
}

interface YamlClickState {
  anchor: number;
  line: number;
  doc: string;
  folded: boolean;
  focused: boolean;
  scrollTop: number;
}

declare global {
  interface Window {
    yamlClickReady: Promise<void>;
    yamlClickTarget: (text: string) => YamlClickTarget;
    yamlTitleTarget: () => Point;
    yamlClickState: () => YamlClickState;
    yamlClickReset: () => void;
  }
}

async function mount(): Promise<void> {
  const host = document.querySelector<HTMLElement>("#editor");
  if (host === null) throw new Error("Editor host is missing");
  // The caret in the body: between "Body " and "text".
  const bodyAnchor = (text: string): number => text.indexOf("Body text") + "Body ".length;
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: bodyAnchor(doc) },
      extensions: [
        markdownParser(),
        EditorView.lineWrapping,
        editorTheme,
        defaultLight,
        configField,
        codeFolding(),
        foldGutter,
        renderYamlFrontmatter,
        keymap.of(standardKeymap),
      ],
    }),
    parent: host,
  });
  view.focus();

  window.yamlClickReset = () => {
    const anchor = bodyAnchor(view.state.doc.toString());
    view.dispatch({ selection: { anchor }, scrollIntoView: true });
  };
  window.yamlClickTarget = (text) => {
    const from = view.state.doc.toString().indexOf(text);
    if (from < 0) throw new Error(`Missing text target: ${text}`);
    const coords = view.coordsAtPos(from + Math.floor(text.length / 2));
    if (coords === null) throw new Error(`No screen coordinates for: ${text}`);
    return {
      x: (coords.left + coords.right) / 2,
      y: (coords.top + coords.bottom) / 2,
      from,
      to: from + text.length,
    };
  };
  window.yamlTitleTarget = () => {
    const title = view.contentDOM.querySelector(".yaml-frontmatter-heading");
    if (title === null) throw new Error("The card has no title");
    const rect = title.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  };
  window.yamlClickState = () => ({
    anchor: view.state.selection.main.anchor,
    line: view.state.doc.lineAt(view.state.selection.main.head).number,
    doc: view.state.doc.toString(),
    folded: foldedRanges(view.state).size > 0,
    focused: document.activeElement === view.contentDOM,
    scrollTop: view.scrollDOM.scrollTop,
  });

  await document.fonts.ready;
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}

window.yamlClickReady = mount();
