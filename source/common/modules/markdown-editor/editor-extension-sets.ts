/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Editor extension sets
 * CVM-Role:        Utility
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file contains several sets of extensions that can be
 *                  added to Codemirror 6 instances. These are bundled into
 *                  logical units as we need to access them frequently and
 *                  Zettlr does not have the need for the granular control over
 *                  extensions that Codemirror 6 offers.
 *
 * END HEADER
 */

import { json } from "@codemirror/lang-json";
import { yaml } from "@codemirror/lang-yaml";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { type Diagnostic, lintGutter } from "@codemirror/lint";
import { Compartment, EditorState, type Extension, Prec } from "@codemirror/state";
import {
  type DOMEventHandlers,
  drawSelection,
  dropCursor,
  EditorView,
  lineNumbers,
  type ViewUpdate,
} from "@codemirror/view";
import {
  jsonDiagnosticProvider,
  yamlDiagnosticProvider,
} from "@common/diagnostics/providers/structured-data";
import { cmShortcutToElectron } from "@common/util/shortcuts";
import { markdownEditor } from "@dzack/pandoc-editor";
import {
  bracketMatching,
  codeFolding,
  indentOnInput,
  indentUnit,
  StreamLanguage,
} from "@dzack/pandoc-editor/language";
import { foldGutter } from "@dzack/pandoc-editor/plugins/fold-gutter";
import { themed, useDarkModeEditor } from "@dzack/pandoc-editor/theme/index";
import { codeSyntaxHighlighter } from "@dzack/pandoc-editor/theme/syntax";
import { autocomplete } from "./autocomplete";
import { snippetsUpdateField } from "./autocomplete/snippets";
import { texCommandAutocomplete } from "./autocomplete/tex";
import { markdownFolding } from "./code-folding/markdown";
import { externalLinterExtension } from "./diagnostics/external-linter-adapter";
import {
  latexDiagnosticExtensions,
  markdownDiagnosticExtensions,
} from "./diagnostics/markdown-diagnostic-plugins";
import { bySeverity, documentProblems, isHint } from "./diagnostics/problems-panel";
import { zettlrKeymap } from "./keymaps";
import { getCustomShortcut } from "./keymaps/shortcuts";
import { activeTikzField } from "./plugins/active-tikz-block";
import { tagOpener } from "./plugins/click-listeners";
import { defaultContextMenu } from "./plugins/default-context-menu";
import { distractionFree } from "./plugins/distraction-free";
import { documentReferencesField } from "./plugins/document-references-field";
import { emacsPlugin } from "./plugins/emacs-mode";
import { footnoteBackground } from "./plugins/footnote-background";
import { footnoteGutter } from "./plugins/footnote-gutter";
import { highlightWhitespace } from "./plugins/highlight-whitespace";
import { bracketsOfText, insertedBrackets } from "./plugins/inserted-brackets";
import { jumpTarget } from "./plugins/jump";
import { type EditorRequests, languageDocument } from "./plugins/language-document";
import { showLineNumbers } from "./plugins/line-numbers";
import { modKeyLabel } from "./plugins/link-modifier";
import { mdPasteDropHandlers } from "./plugins/md-paste-drop-handlers";
import { pressBesideText } from "./plugins/press-beside-text";
import { projectInfoField } from "./plugins/project-info-field";
import { readabilityMode } from "./plugins/readability";
import referenceRenameOffer, { type ReferenceRenameIntent } from "./plugins/reference-rename-offer";
import { documentAuthority } from "./plugins/remote-doc";
import { revealUndoneChange } from "./plugins/reveal-undone-change";
import { wheelOverTooltips } from "./plugins/scroll-under-tooltip";
import { textStatistics } from "./plugins/statistics-fields";
import { tagClasses } from "./plugins/tag-classes";
import { textAnnotationsExtension } from "./plugins/text-annotations";
import { tableOfContents } from "./plugins/toc-field";
import { typewriter } from "./plugins/typewriter";
import { vimPlugin } from "./plugins/vim-mode";
import { wikilinkOpener, wikilinkResolutionsField } from "./plugins/wikilink-resolutions-field";
import { workspaceSearchMatches } from "./plugins/workspace-search-matches";
import { quickTexField } from "./quicktex";
import { zettlrRenderers } from "./renderers";
import { documentSearch } from "./search-panel";
import { diagnosticCountsField } from "./statusbar/diagnostics";
import { tikzEditSessionsField } from "./tikz-edit-sessions";
import { filePreview, footnoteHover, urlHover } from "./tooltips";
import { citationTooltips } from "./tooltips/citations";
import { closeHoverOutsideEditor } from "./tooltips/close-hover-outside-editor";
import { referenceTooltips } from "./tooltips/references";
import { configField, type EditorConfiguration, editorSettingsOf } from "./util/configuration";
import { undoHistory } from "./util/undo-history";
import { zettlrHost } from "./zettlr-host";

/**
 * This interface describes the required properties which the extension sets
 * need to set up the proper extensions necessary for loading the specified
 * documents.
 */
export interface CoreExtensionOptions {
  initialConfig: EditorConfiguration;
  /** The path of the document. */
  filePath: string;
  /** The version at which the document authority gave the text. */
  startVersion: number;
  updateListener: (update: ViewUpdate) => void;
  domEventsListeners: DOMEventHandlers<unknown>;
  /** Called when the author takes the offer to rename an edited label. */
  renameListener: (intent: ReferenceRenameIntent) => void;
  /** The document at the language server, or null while it has none. */
  languageDocument: () => EditorRequests | null;
  /** Opens the wikilink whose text before `|` is the argument. */
  onWikiLink: (linkContents: string) => void;
  /** Opens the tag whose text after `#` is the argument. */
  onTag: (tag: string) => void;
}

/**
 * This compartment is being used to activate/disable the vim or emacs
 * keybindings dependent on the configuration.
 *
 * @var  {Compartment}
 */
export const inputModeCompartment = new Compartment();

function isDark(config: EditorConfiguration): boolean {
  return useDarkModeEditor(config.darkMode, config.darkModeEditor);
}

/**
 * This private function loads a set of core extensions that are required for
 * all Codemirror instances inside of Zettlr regardless of document type. These
 * include:
 *
 * - Default keymaps
 * - An undo/redo history
 * - Code folding (only the service provider)
 * - A fold gutter
 * - A custom cursor drawing extension
 * - An extension enabling multiple extensions
 * - Search functionality
 * - Tab size and indentation with spaces or tabs
 * - line wrapping
 * - A configuration field (which has some options that only apply to Md or code)
 * - An update listener that is notified on every update
 * - The document authority functions to sync docs remotely
 *
 * @param   {CoreExtensionOptions}  options  The main extension options
 *
 * @return  {Extension[]}                    An array of core extensions
 */
function getCoreExtensions(options: CoreExtensionOptions): Extension[] {
  const inputMode: Extension[] = [];
  if (options.initialConfig.inputMode === "vim") {
    inputMode.push(vimPlugin());
  } else if (options.initialConfig.inputMode === "emacs") {
    inputMode.push(emacsPlugin());
  }

  const autoCloseBracketsConfig: Extension[] = [];
  if (options.initialConfig.autoCloseBrackets) {
    autoCloseBracketsConfig.push(insertedBrackets());
  }

  return [
    languageDocument.of(options.languageDocument),
    diagnosticCountsField,
    EditorView.cursorScrollMargin.of({ x: 50, y: 50 }), // Corresponds to the padding set to the MainEditor.vue for now
    // Both vim and emacs modes need to be included first, before any other
    // keymap.
    inputModeCompartment.of(inputMode),
    // Then, include the default keymap
    zettlrKeymap(options.initialConfig.shortcuts, options.initialConfig),
    // CODE FOLDING
    codeFolding(),
    Prec.low(foldGutter), // The fold gutter should appear next to the text content
    // HISTORY
    undoHistory(),
    // SELECTIONS
    // Overrides the default browser selection drawing, allows styling
    drawSelection({ drawRangeCursor: false, cursorBlinkRate: 1200 }),
    highlightWhitespace(options.initialConfig.highlightWhitespace),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    // Ensure the cursor never completely sticks to the top or bottom of the editor
    // EditorView.scrollMargins.of(_view => { return { top: 30, bottom: 30 } }),
    documentSearch(),
    documentProblems(),
    // TAB SIZES/INDENTATION -> Depend on the configuration field
    EditorState.tabSize.from(configField, (val) => val.indentUnit),
    indentUnit.from(configField, (val) => (val.indentWithTabs ? "\t" : " ".repeat(val.indentUnit))),
    EditorView.lineWrapping, // Enable line wrapping,
    autoCloseBracketsConfig,

    // Add the configuration and preset it with whatever is in the cached
    // config.
    configField.init((_state) => structuredClone(options.initialConfig)),
    // The portable snippet catalogue is available in every editor type. The
    // Markdown autocomplete UI consumes it, while exact-prefix Tab/Space
    // expansion also works in LaTeX editors through the core keymap.
    snippetsUpdateField,
    quickTexField,

    // The updateListener is a custom extension we're using in order to be
    // able to emit events from this main class based on change events.
    EditorView.updateListener.of(options.updateListener),

    // The `DocumentConnection` of the document sends and receives the updates
    // that this counts.
    documentAuthority(options.startVersion),
    workspaceSearchMatches,
    jumpTarget,
    revealUndoneChange,
    pressBesideText,
    wheelOverTooltips,
  ];
}

/**
 * This private function returns a set of extensions required for all code
 * editors (but not the Markdown editors). These include:
 *
 * - The core extensions
 * - Line numbers
 * - Close-brackets support
 * - Bracket matching (highlighting)
 * - Indent on input (for proper indentation where applicable)
 * - The code syntax highlighter
 *
 * @param   {CoreExtensionOptions}  options  The main extension options
 *
 * @return  {Extension[]}                    An array of generic code extensions
 */
function getGenericCodeExtensions(options: CoreExtensionOptions): Extension[] {
  return [
    ...getCoreExtensions(options),
    themed(options.initialConfig.theme, isDark(options.initialConfig)),
    lineNumbers(),
    bracketMatching(),
    indentOnInput(),
    codeSyntaxHighlighter(),
  ];
}

/**
 * The gutter is presentation-only. Provider semantics and configuration do not
 * live in the editor. It shows any linter warnings and errors *except* wrongly
 * spelled words, since that would be weird, and hints, which name no fault.
 */
function diagnosticGutter(): Extension {
  const problemsOfTheGutter = (diagnostics: readonly Diagnostic[]): Diagnostic[] =>
    diagnostics.filter(
      (d) =>
        d.source !== "spellcheck" && d.source?.startsWith("language-tool") === false && !isHint(d),
    );
  return lintGutter({
    markerFilter: problemsOfTheGutter,
    tooltipFilter: (diagnostics) => problemsOfTheGutter(diagnostics).sort(bySeverity),
  });
}

/**
 * This public function returns a set of extensions required to run a default
 * Zettlr Markdown editor. These include:
 *
 * - The core extensions
 * - The autocompletion functionality
 * - A few extra keys (e.g. for copying as HTML)
 * - The Markdown parser and syntax highlighter
 * - Renderers for the partial WYSIWYG-highlights
 * - A set of extensions to the default syntax of the Codemirror plugin
 * - Document statistics that can be queried
 * - A typewriter mode
 * - A table of contents field
 * - Autocompletion support
 * - A readability mode
 * - The formatting toolbar
 * - Footnote previews on hover
 * - The paste handlers for image saving
 * - The default context menu with default Markdown formats
 * - A spellchecker
 *
 * @param   {CoreExtensionOptions}  options  The main config options
 *
 * @return  {Extension[]}                    An array of Markdown extensions
 */
export function getMarkdownExtensions(options: CoreExtensionOptions): Extension[] {
  return [
    ...getCoreExtensions(options),
    bracketsOfText,
    // These handlers deal with Markdown specific stuff, for example, pasting
    // HTML should not add the verbatim HTML code, but rather convert it to
    // Markdown prior. Additionally, images should get preferential treatment.
    EditorView.domEventHandlers(mdPasteDropHandlers),
    // We need our custom keymaps first
    // The parser generates the AST for the document ...
    // The gutters show from the left in the order of this list.
    showLineNumbers(options.initialConfig.showMarkdownLineNumbers),
    diagnosticGutter(),
    markdownEditor({
      host: zettlrHost,
      settings: editorSettingsOf(options.initialConfig),
      view: {
        renderingMode: options.initialConfig.renderingMode,
        dark: isDark(options.initialConfig),
      },
      hostRenderers: zettlrRenderers,
    }),
    markdownDiagnosticExtensions(),
    // Some statistics we need for Markdown documents
    textStatistics.extension,
    typewriter(options.initialConfig.typewriterMode),
    distractionFree,
    tableOfContents.extension,
    activeTikzField,
    projectInfoField,
    // The resolved workspace reference view (issue #1 Phase 4): the single
    // typed state source for reference chips, definition badges, reference
    // hovers, and reference diagnostics. Fed by MainEditor.vue.
    documentReferencesField,
    // The file of each wikilink target (WikilinkCheck), and how to open a
    // wikilink: the state of the wikilink chips.
    wikilinkResolutionsField,
    wikilinkOpener.of(options.onWikiLink),
    tagOpener.of(options.onTag),
    // The diagrams that Visual TikZ Editor has open.
    tikzEditSessionsField,
    // Offers to rename an edited label in all documents (#340).
    referenceRenameOffer({
      documentPath: options.filePath,
      onRename: options.renameListener,
      shortcut: (state) =>
        cmShortcutToElectron(
          getCustomShortcut("md-rename-label-everywhere", state.field(configField).shortcuts),
        )?.replace("CmdOrCtrl", modKeyLabel()),
    }),
    markdownFolding, // Should be before footnoteGutter
    autocomplete,
    readabilityMode,
    footnoteHover,
    footnoteGutter, // Should be after markdownFolding
    textAnnotationsExtension(), // Locator gutter markers + span highlights (M5)
    urlHover,
    filePreview,
    citationTooltips,
    referenceTooltips,
    closeHoverOutsideEditor,
    footnoteBackground, // Tint the lines that belong to a footnote body
    defaultContextMenu, // A default context menu
    tagClasses(), // Apply a custom class to each tag so that users can style them (#4589)
    EditorView.domEventHandlers(options.domEventsListeners),
  ];
}

/**
 * This public function returns a set of extensions required to display LaTeX
 * documents in Zettlr editors. These include the core extensions, the generic
 * code extensions as well as the LaTeX syntax highlighter.
 *
 * @param   {CoreExtensionOptions}  options  The default options
 *
 * @return  {Extension[]}                    An array of options for LaTeX files
 */
export function getTexExtensions(options: CoreExtensionOptions): Extension[] {
  return [
    ...getGenericCodeExtensions(options),
    bracketsOfText,
    StreamLanguage.define(stex),
    texCommandAutocomplete,
    diagnosticGutter(),
    latexDiagnosticExtensions(),
  ];
}

/**
 * This public function returns a set of extensions required to display YAML
 * documents in Zettlr editors. These include the core extensions, the generic
 * code extensions as well as the YAML syntax highlighter.
 *
 * @param   {CoreExtensionOptions}  options  The default options
 *
 * @return  {Extension[]}                    An array of options for YAML files
 */
export function getYAMLExtensions(options: CoreExtensionOptions): Extension[] {
  return [
    ...getGenericCodeExtensions(options),
    yaml(),
    texCommandAutocomplete,
    externalLinterExtension({
      provider: yamlDiagnosticProvider,
      context: () => undefined,
    }),
  ];
}

/**
 * This public function returns a set of extensions required to display JSON
 * documents in Zettlr editors. These include the core extensions, the generic
 * code extensions as well as the JSON syntax highlighter.
 *
 * @param   {CoreExtensionOptions}  options  The default options
 *
 * @return  {Extension[]}                    An array of options for JSON files
 */
export function getJSONExtensions(options: CoreExtensionOptions): Extension[] {
  return [
    ...getGenericCodeExtensions(options),
    json(),
    externalLinterExtension({
      provider: jsonDiagnosticProvider,
      context: () => ({
        allowComments: false,
        allowTrailingComma: false,
      }),
    }),
  ];
}
