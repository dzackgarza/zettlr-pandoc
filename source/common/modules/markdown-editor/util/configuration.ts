/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Editor Configuration
 * CVM-Role:        Utility
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Since configuration for CodeMirror mainly works via
 *                  StateFields and StateEffects, in order to reduce the amount
 *                  of boiler plate, we define all configuration options as an
 *                  easily query-able object similarly to CM5 -- only now with
 *                  full type support.
 *
 * END HEADER
 */

import { EditorState, StateEffect, StateField } from "@codemirror/state";
import { editorHost } from "@dzack/pandoc-editor/host";
import type { CitationDatabase } from "@dzack/pandoc-editor/references/citation-database";
import { CITEPROC_MAIN_DB } from "@dzack/pandoc-editor/references/citation-database";
import { equationMenus } from "@dzack/pandoc-editor/renderers/render-math";
import {
  defaultEditorSettings,
  type EditorSettings,
  type RenderingConfiguration,
  renderingConfiguration,
} from "@dzack/pandoc-editor/settings";
import { renderingField, renderingUpdateEffect } from "@dzack/pandoc-editor/util/configuration";
import _ from "underscore";
import { equationMenu } from "../context-menu/equation-menu";
import { type CustomEditorShortcut } from "../keymaps/shortcuts";
import { zettlrHost } from "../zettlr-host";

export interface AutocorrectOptions {
  active: boolean;
  matchWholeWords: boolean;
  magicQuotes: { primary: string; secondary: string };
  replacements: Array<{ key: string; value: string }>;
}

export interface EditorConfiguration extends RenderingConfiguration {
  appLang: string;
  autocompleteSuggestEmojis: boolean;
  autocompleteWithEnter: boolean;
  autocompleteWithTab: boolean;
  autocorrect: AutocorrectOptions;
  autoCloseBrackets: boolean;
  idRE: string;
  idGen: string;
  indentUnit: number;
  indentWithTabs: boolean;
  alwaysIndentLineOnTab: boolean;
  linkPreference: "always" | "never" | "withID";
  zknLinkFormat: "link|title" | "title|link";
  zknAddFileTitle: boolean;
  linkWithIDIfPossible: boolean;
  metadata: {
    path: string;
    id: string;
    library: CitationDatabase;
  };
  boldFormatting: "**" | "__";
  italicFormatting: "*" | "_";
  highlightFormatting: "span" | "==";
  citeStyle: "in-text" | "in-text-suffix" | "regular";
  inputMode: "default" | "vim" | "emacs";
  muteLines: boolean;
  readabilityAlgorithm: "dale-chall" | "gunning-fog" | "coleman-liau" | "automated-readability";
  readabilityMode: boolean;
  typewriterMode: boolean;
  distractionFree: boolean;
  lintLanguageTool: boolean;
  darkMode: boolean;
  darkModeEditor: "match" | "light" | "dark";
  margins: "S" | "M" | "L";
  highlightWhitespace: boolean;
  showMarkdownLineNumbers: boolean;
  countChars: boolean;
  shortcuts: CustomEditorShortcut[];
}

export function getDefaultConfig(): EditorConfiguration {
  return {
    appLang: "en-US",
    autocorrect: {
      active: true,
      matchWholeWords: false,
      magicQuotes: {
        primary: '"…"',
        secondary: "'…'",
      },
      replacements: [],
    },
    autocompleteSuggestEmojis: false,
    autocompleteWithEnter: false,
    autocompleteWithTab: true,
    autoCloseBrackets: true,
    renderingMode: "preview",
    previewModeShowSyntaxWhenCursorIsAdjacent: true,
    renderCitations: true,
    renderIframes: true,
    renderImages: true,
    renderLinks: true,
    renderMath: true,
    renderTasks: true,
    renderHeadings: true,
    renderTables: true,
    renderEmphasis: true,
    renderPandoc: true,
    renderHorizontalRules: true,
    imagePreviewWidth: 100,
    imagePreviewHeight: 100,
    idRE: "(\\d{14})",
    idGen: "",
    indentUnit: 4,
    indentWithTabs: false,
    alwaysIndentLineOnTab: false,
    linkPreference: "always",
    zknLinkFormat: "link|title",
    linkWithIDIfPossible: false,
    zknAddFileTitle: true,
    metadata: {
      path: "",
      id: "",
      library: CITEPROC_MAIN_DB,
    },
    boldFormatting: "**",
    italicFormatting: "_",
    highlightFormatting: "==",
    citeStyle: "regular",
    muteLines: true,
    readabilityAlgorithm: "dale-chall",
    inputMode: "default",
    readabilityMode: false,
    typewriterMode: false,
    distractionFree: false,
    lintLanguageTool: false,
    darkMode: false,
    darkModeEditor: "match",
    theme: "berlin",
    margins: "M",
    highlightWhitespace: false,
    showMarkdownLineNumbers: false,
    countChars: false,
    shortcuts: [],
  };
}

/**
 * Detaches the editor configuration from renderer-owned reactive state before
 * CodeMirror extensions retain it.
 */
export function cloneEditorConfiguration(config: EditorConfiguration): EditorConfiguration {
  return {
    ...config,
    autocorrect: {
      ...config.autocorrect,
      magicQuotes: { ...config.autocorrect.magicQuotes },
      replacements: config.autocorrect.replacements.map(({ key, value }) => ({
        key,
        value,
      })),
    },
    metadata: { ...config.metadata },
    shortcuts: config.shortcuts.map(({ name, shortcut }) => ({ name, shortcut })),
  };
}

/**
 * The part of the configuration that the window owns. The editor owns the
 * rest: the document metadata, and the modes that its own commands toggle.
 */
export type EditorWindowConfiguration = Omit<
  EditorConfiguration,
  "metadata" | "readabilityMode" | "typewriterMode" | "linkPreference" | "margins"
>;

function renderingOf(config: EditorConfiguration): RenderingConfiguration {
  return renderingConfiguration(editorSettingsOf(config));
}

/** The settings that the shared editor takes, from the configuration of a Zettlr editor. */
export function editorSettingsOf(config: EditorConfiguration): EditorSettings {
  const defaults = defaultEditorSettings();
  return {
    ...defaults,
    display: {
      ...defaults.display,
      renderingMode: config.renderingMode,
      previewModeShowSyntaxWhenCursorIsAdjacent: config.previewModeShowSyntaxWhenCursorIsAdjacent,
      renderCitations: config.renderCitations,
      renderIframes: config.renderIframes,
      renderImages: config.renderImages,
      renderLinks: config.renderLinks,
      renderMath: config.renderMath,
      renderTasks: config.renderTasks,
      renderHTags: config.renderHeadings,
      renderEmphasis: config.renderEmphasis,
      renderPandoc: config.renderPandoc,
      renderHorizontalRules: config.renderHorizontalRules,
      imageWidth: config.imagePreviewWidth,
      imageHeight: config.imagePreviewHeight,
      theme: config.theme,
    },
    editor: { ...defaults.editor, enableTableHelper: config.renderTables },
    zkn: { linkFormat: config.zknLinkFormat },
  };
}

export const configUpdateEffect = StateEffect.define<EditorConfiguration>();
export const configField = StateField.define<EditorConfiguration>({
  provide: (field) => [
    renderingField.init((state) => renderingOf(state.field(field))),
    // The renderers of the shared editor read their own state, which follows
    // the configuration in the same transaction.
    EditorState.transactionFilter.of((transaction) => {
      const rendering = transaction.effects
        .filter((effect) => effect.is(configUpdateEffect))
        .map((effect) => renderingUpdateEffect.of(renderingOf(effect.value)));
      return rendering.length === 0 ? transaction : [transaction, { effects: rendering }];
    }),
    editorHost.of(zettlrHost),
    equationMenus.of(equationMenu),
  ],
  create(_state) {
    return getDefaultConfig();
  },
  update(val, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(configUpdateEffect)) {
        const newConfig = cloneEditorConfiguration(effect.value);
        // Perform some housekeeping
        // Make sure the replacements are sorted longest-key-first
        newConfig.autocorrect.replacements.sort((a, b) => b.key.length - a.key.length);
        // A configuration with the same values keeps its object, so an
        // extension that compares the field renders again only for a change.
        return _.isEqual(newConfig, val) ? val : newConfig;
      }
    }
    return val;
  },
});
