import { undo } from "@codemirror/commands";
import { foldEffect, foldedRanges } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { createPinia } from "pinia";
import type { EditorCommands } from "source/win-main/component-contracts";
import { type Component, createApp, nextTick } from "vue";

/** What the author has made of the tab of the shown document. */
export interface TabState {
  activePath: string | null;
  text: string;
  scrollTop: number;
  selection: { anchor: number; head: number };
  folds: Array<[number, number]>;
}

declare global {
  interface Window {
    tabPersistenceReady: Promise<void>;
    tabPersistenceNext: () => void;
    tabPersistencePrevious: () => void;
    /** Types a word, selects a range, folds a section and scrolls, as the author does. */
    tabPersistenceEdit: () => void;
    tabPersistenceUndo: () => void;
    tabPersistenceState: () => TabState;
    __tabProbeEmit: (channel: string, ...args: unknown[]) => void;
  }
}

const editorCommands: EditorCommands = {
  jumpToLine: false,
  moveSection: false,
  addKeywords: false,
  replaceSelection: false,
  insertPandoc: false,
  insertTable: false,
  executeCommand: false,
  setLanguageToolLanguage: false,
  data: undefined,
};

const paneContext = require.context("../source/win-main/", false, /EditorPane\.vue$/);

function editorPaneComponent(): Component {
  const paneKey = paneContext.keys().find((key) => key.includes("EditorPane"));
  if (paneKey === undefined) {
    throw new Error("source/win-main/EditorPane.vue is missing from the renderer bundle");
  }
  const paneModule = paneContext(paneKey) as { default?: unknown };
  if (paneModule.default === undefined) {
    throw new Error("source/win-main/EditorPane.vue has no default component export");
  }
  return paneModule.default as Component;
}

function shownEditor(): EditorView {
  const content = document.querySelector<HTMLElement>(".main-editor-wrapper .cm-content");
  const view = content === null ? null : EditorView.findFromDOM(content);
  if (view === null) {
    throw new Error("The pane has no editor");
  }
  return view;
}

async function mount(): Promise<void> {
  const host = document.querySelector("#app");
  if (host === null) {
    throw new Error("Tab persistence probe host is missing");
  }

  createApp(editorPaneComponent(), {
    leafId: "probe-leaf",
    windowId: "probe-window",
    editorCommands,
    rect: { left: 0, top: 0, width: 100, height: 100 },
  })
    .use(createPinia())
    .mount(host);

  await nextTick();
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  await new Promise<void>((resolve, reject) => {
    const started = performance.now();
    const poll = (): void => {
      const lines = document.querySelectorAll(".main-editor-wrapper .cm-line");
      if (Array.from(lines).some((line) => line.textContent?.includes("Alpha"))) {
        resolve();
        return;
      }
      if (performance.now() - started > 5000) {
        reject(new Error("Initial probe editor did not render"));
        return;
      }
      requestAnimationFrame(poll);
    };
    poll();
  });
}

window.tabPersistenceNext = () => {
  window.__tabProbeEmit("shortcut", "next-tab");
};

window.tabPersistencePrevious = () => {
  window.__tabProbeEmit("shortcut", "previous-tab");
};

window.tabPersistenceEdit = () => {
  const view = shownEditor();
  const at = view.state.doc.line(4).to;
  view.dispatch({ changes: { from: at, insert: " typed" }, userEvent: "input.type" });
  const section = view.state.doc.toString().indexOf("## Section");
  view.dispatch({
    selection: { anchor: at, head: at + " typed".length },
    effects: foldEffect.of({
      from: view.state.doc.lineAt(section).to,
      to: view.state.doc.length,
    }),
  });
  view.scrollDOM.scrollTop = 600;
};

window.tabPersistenceUndo = () => {
  undo(shownEditor());
};

window.tabPersistenceState = () => {
  const view = shownEditor();
  const folds: Array<[number, number]> = [];
  foldedRanges(view.state).between(0, view.state.doc.length, (from, to) => {
    folds.push([from, to]);
  });
  const { anchor, head } = view.state.selection.main;
  return {
    activePath: document.querySelector<HTMLElement>(".tab-container .active")?.dataset.path ?? null,
    text: view.state.doc.toString(),
    scrollTop: view.scrollDOM.scrollTop,
    selection: { anchor, head },
    folds,
  };
};

window.tabPersistenceReady = mount();
