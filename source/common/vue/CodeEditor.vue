<template>
  <div class="code-editor-wrapper">
    <div v-bind:id="wrapperId"></div>
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        CodeEditor
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Renders a small CodeMirror instance. This component can be
 *                  used wherever we need a code editor rather than the complex,
 *                  big main editor instance that is used in the main window.
 *
 * END HEADER
 */

// import { trans } from '@common/i18n-renderer'

import { autocompletion } from "@codemirror/autocomplete";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { yaml } from "@codemirror/lang-yaml";
import {
  bracketMatching,
  codeFolding,
  indentOnInput,
  indentUnit,
  StreamLanguage,
} from "@codemirror/language";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { lintGutter } from "@codemirror/lint";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { drawSelection, dropCursor, EditorView, lineNumbers } from "@codemirror/view";
import {
  jsonDiagnosticProvider,
  yamlDiagnosticProvider,
} from "@common/diagnostics/providers/structured-data";
import { externalLinterExtension } from "@common/modules/markdown-editor/diagnostics/external-linter-adapter";
import { insertedBrackets } from "@common/modules/markdown-editor/plugins/inserted-brackets";
import { pressBesideText } from "@common/modules/markdown-editor/plugins/press-beside-text";
import { wheelOverTooltips } from "@common/modules/markdown-editor/plugins/scroll-under-tooltip";
import { documentSearch } from "@common/modules/markdown-editor/search-panel";
import { showStatusbarEffect, statusbar } from "@common/modules/markdown-editor/statusbar";
import { undoHistory } from "@common/modules/markdown-editor/util/undo-history";
import { plainLinkHighlighter } from "@common/modules/markdown-utils/plain-link-highlighter";
import { foldGutter } from "@dzack/pandoc-editor/plugins/fold-gutter";
import { darkMode, darkModeEffect } from "@dzack/pandoc-editor/theme/dark-mode";
import { defaultDark, defaultLight } from "@dzack/pandoc-editor/theme/editor";
import { codeSyntaxHighlighter } from "@dzack/pandoc-editor/theme/syntax";
import { useConfigStore } from "source/pinia";
import { onMounted, ref, toRef, watch } from "vue";
import { zettlrKeymap } from "../modules/markdown-editor/keymaps";
import { type CustomEditorShortcut } from "../modules/markdown-editor/keymaps/shortcuts";
import {
  highlightWhitespace,
  highlightWhitespaceEffect,
} from "../modules/markdown-editor/plugins/highlight-whitespace";

const configStore = useConfigStore();

type SupportedLanguage = "css" | "yaml" | "jsonc" | "lua";

/**
 * We have to define the CodeMirror instance outside of Vue, since the Proxy-
 * fication messes with CodeMirror. Thus, we must prevent it from falling prey
 * to Vue's proxy
 *
 * @var {CodeMirror.Editor}
 */
const cmInstance = new EditorView();

// TODO: This could break if we ever have more than one code editor on the same page
const wrapperId = ref<string>("code-editor");

const cleanFlag = ref<boolean>(true);

// The compartment of the extensions that decide whether the author can
// change the text.
const readOnly = new Compartment();

function readOnlyExtensions(readonly: boolean): Extension {
  return [EditorState.readOnly.of(readonly), EditorView.editable.of(!readonly)];
}

function getExtensions(mode: SupportedLanguage): Extension[] {
  const { editor, shortcuts } = configStore.config;

  const shortcutList = Object.entries(shortcuts.editor)
    .map(([name, shortcut]) => ({ name, shortcut }))
    .filter((shortcut): shortcut is CustomEditorShortcut => shortcut.shortcut !== undefined);

  let numSpaces = editor.indentUnit;
  let useTabs = editor.indentWithTabs;

  if (mode === "yaml") {
    useTabs = false;
  }

  const extensions = [
    zettlrKeymap(shortcutList, editor),
    readOnly.of(readOnlyExtensions(props.readonly === true)),
    documentSearch(),
    codeFolding(),
    foldGutter,
    undoHistory(),
    pressBesideText,
    wheelOverTooltips,
    highlightWhitespace(editor.showWhitespace),
    drawSelection({ drawRangeCursor: false, cursorBlinkRate: 1000 }),
    dropCursor(),
    statusbar,
    EditorState.allowMultipleSelections.of(true),
    EditorState.tabSize.of(numSpaces),
    indentUnit.of(useTabs ? "\t" : " ".repeat(numSpaces)),
    // Ensure the cursor never completely sticks to the top or bottom of the editor
    EditorView.scrollMargins.of((_view) => {
      return { top: 30, bottom: 30 };
    }),
    lintGutter(),
    lineNumbers(),
    insertedBrackets(),
    bracketMatching(),
    indentOnInput(),
    autocompletion(),
    codeSyntaxHighlighter(), // This comes from the main editor component
    darkMode({
      darkMode: configStore.config.darkMode,
      lightThemes: [defaultLight],
      darkThemes: [defaultDark],
    }),
    plainLinkHighlighter,
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        // Tell the main component that the contents have changed
        cleanFlag.value = false;
        emit("update:modelValue", cmInstance.state.doc.toString());
      }
    }),
  ];

  switch (mode) {
    case "yaml":
      return [
        ...extensions,
        yaml(),
        externalLinterExtension({
          provider: yamlDiagnosticProvider,
          context: () => undefined,
        }),
      ];
    case "css":
      return [...extensions, css()];
    case "jsonc":
      return [
        ...extensions,
        json(),
        externalLinterExtension({
          provider: jsonDiagnosticProvider,
          context: () => ({
            allowComments: true,
            allowTrailingComma: true,
          }),
        }),
      ];
    case "lua":
      return [...extensions, StreamLanguage.define(lua)];
  }
}

function setContents(contents: string, mode: SupportedLanguage): void {
  const state = EditorState.create({
    doc: contents,
    extensions: getExtensions(mode),
  });

  cmInstance.setState(state);
  // Immediately show the statusbar
  cmInstance.dispatch({ effects: showStatusbarEffect.of(true) });
}

interface Props {
  modelValue: string;
  mode: SupportedLanguage;
  readonly?: boolean;
}

const props = defineProps<Props>();

const emit = defineEmits<(e: "update:modelValue", newContents: string) => void>();

// Switch the darkMode variable in the editor based on the config
configStore.$subscribe((_mutation, state) => {
  cmInstance.dispatch({
    effects: [
      darkModeEffect.of({ darkMode: state.config.darkMode }),
      highlightWhitespaceEffect.of(state.config.editor.showWhitespace),
    ],
  });
});

watch(toRef(props, "modelValue"), () => {
  // Assign new contents, but only if not the same as the current contents
  if (cmInstance.state.doc.toString() !== props.modelValue) {
    setContents(props.modelValue, props.mode);
  }
});

watch(toRef(props, "readonly"), () => {
  cmInstance.dispatch({
    effects: readOnly.reconfigure(readOnlyExtensions(props.readonly === true)),
  });
});

onMounted(() => {
  const wrapper = document.getElementById(wrapperId.value);

  if (wrapper !== null) {
    wrapper.replaceWith(cmInstance.dom);
  }

  setContents(props.modelValue, props.mode);
});

// Utility functions for those accessing this module
function isClean(): boolean {
  return cleanFlag.value;
}

function markClean(): void {
  cleanFlag.value = true;
}

defineExpose({ markClean, isClean });
</script>

<style lang="less">
// We're using this solarized theme here: https://ethanschoonover.com/solarized/
@base03:    #002b36;
@base02:    #073642;
@base01:    #586e75;
@base00:    #657b83;
@base0:     #839496;
@base1:     #93a1a1;
@base2:     #eee8d5;
@base3:     #fdf6e3;
@yellow:    #b58900;
@orange:    #cb4b16;
@red:       #dc322f;
@magenta:   #d33682;
@violet:    #6c71c4;
@blue:      #268bd2;
@cyan:      #2aa198;
@green:     #859900;

body {
  .code-editor-wrapper {
    overflow: auto;
    height: 100%;
    margin: 20px 0px;
    background-color: white;
    border: 1px solid rgb(173, 173, 173);
  }

  .cm-editor.cm-focused {
    outline: none !important;
  }

  .cm-editor {
    .cm-scroller { overflow: auto; }
    .cm-content { cursor: text; }
    height: 100%;

    // margin: 20px 0px;
    // background-color: white;
    // border: 1px solid rgb(173, 173, 173);
    color: @base00;
    .cm-separator         { color: @base00; }
    .cm-punctuation       { color: @base00; }

    .cm-content-span      { color: @base0; }
    .cm-brace             { color: @base0; }
    .cm-square-bracket    { color: @base0; }

    .cm-comment           { color: @base1; }
    .cm-line-comment      { color: @base1; }
    .cm-block-comment     { color: @base1; }
    .cm-unit              { color: @base1; }

    .cm-string            { color: @green; }
    .cm-string-2          { color: @green; }
    .cm-keyword           { color: @green; }
    .cm-operator-keyword  { color: @green; }
    .cm-atom              { color: @green; }

    .cm-property-name     { color: @blue; }
    .cm-tag               { color: @blue; }
    .cm-qualifier         { color: @blue; }
    .cm-builtin           { color: @blue; }

    .cm-number            { color: @violet; }
    .cm-class-name        { color: @violet; }
    .cm-label-name        { color: @violet; }

    .cm-code-mark         { color: @magenta; }
    .cm-property          { color: @magenta; }

    .cm-variable-2        { color: @yellow; }
    .cm-variable          { color: @yellow; }

    .cm-tag-name          { color: @cyan; }
    .cm-deref-operator    { color: @cyan; }

    .cm-attribute         { color: @orange; }

    .cm-type              { color: @red; }

    .cm-gutters {
      background-color: @base2;
      color: @base1;
    }

    // Hide pilcrows
    .cm-pilcrow {
      opacity: 0;
    }
  }

  &.dark {
    .code-editor-wrapper {
      border-color: rgb(100, 100, 100);
    }

    .cm-editor {
      background-color: rgb(65, 65, 65);
      color: @base3;
      .cm-comment    { color: @base00; }
      .cm-line-comment { color: @base00; }
      .cm-block-comment { color: @base00; }
      .cm-gutters {
        background-color: @base03;
        color: @base00;
        border-color: rgb(100, 100, 100);
      }
    }
  }
}
</style>
