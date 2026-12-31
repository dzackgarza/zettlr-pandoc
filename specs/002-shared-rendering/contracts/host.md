# Contract: host service interface

File: `PE/host.ts`. Short forms are those of [research.md](../research.md). The editor takes the host as a required argument, and each member is required (FR-003). No member changes which renderer runs. Two members can be `null`: `checks.userDictionary` and `checks.ignoredRules`. The null value states that this app has no such command (FR-086), so its menu entry is absent.

Each member enters the interface with the task that has its first caller; the interface below is the complete one after T051.

## 1. Interface

```ts
import type { Completion, CompletionContext, CompletionSource } from "@codemirror/autocomplete";
import type { EditorState } from "@codemirror/state";
import type { EditorView, KeyBinding } from "@codemirror/view";
import type { CiteItem } from "./parser/citation-parser";
import type { CitationDatabase } from "./references/citation-database";
import type { CreateReferenceLabelRequest } from "./plugins/create-reference-label";
import type { DocumentLocation, ReferenceLabel, SourceRange } from "./references/types";
import type { EditorReferences } from "./plugins/document-references-field";
import type { WikilinkResolution, WikilinkResolutions } from "./plugins/wikilink-resolutions-field";
import type { MarkdownParserConfig } from "./parser/markdown-parser";
import type { TikzEditEvent, TikzEditOutcome, TikzRenderRequest, TikzRenderResult } from "./tikz/types";
import type { ReferenceKeyEditPromptIntent } from "./plugins/reference-key-edit-prompt";
import type { EditorSettings } from "./settings";
import type { ViewModeState } from "./view-mode";
import type { ExternalDiagnostic } from "./checks/types";

export type Unsubscribe = () => void;
export type FailureCause = Error | string;
export type MathMode = "display" | "inline";
export type MenuPosition = { x: number; y: number } | DOMRect;

interface ItemState { id?: string; enabled?: boolean; action?: () => void }
export interface NormalItem extends ItemState { type: "normal"; label: string; sublabel?: string; accelerator?: string }
export interface ChoiceItem extends ItemState { type: "checkbox" | "radio"; label: string; checked: boolean; accelerator?: string }
export interface SeparatorItem { type: "separator" }
export interface SubmenuItem { type: "submenu"; id?: string; label: string; enabled?: boolean; submenu: MenuItem[] }
export type MenuItem = NormalItem | ChoiceItem | SeparatorItem | SubmenuItem;

export interface BibliographyLayout {
  bibstart: string; bibend: string; entryspacing: number; linespacing: number; hangingindent: boolean;
}
export interface ImageRequest { url: string; alternativeText: string; documentPath: string }
export type ImageSource = { status: "ready"; uri: string } | { status: "unavailable"; message: string };
export interface LinkDescription { uri: string; label: string; local: boolean }
export interface LinkPreview { title: string; summary?: string; image?: string }
export type WikilinkPreview =
  | { status: "resolved"; title: string; filePath: string; previewMarkdown: string; wordCount: number; modtime: number }
  | Exclude<WikilinkResolution, { status: "resolved" }>;
export interface ReferenceTarget { documentPath: string; range: SourceRange }

export type CheckId = "flowmark" | "spellcheck" | "language-tool";
export interface LanguageToolRequest { language: string; disabledRules: readonly string[] }
export interface LanguageToolReport { detectedLanguage: string; supportedLanguages: string[]; lastError?: string }
export interface CheckReport { diagnostics: ExternalDiagnostic[]; languageTool: LanguageToolReport | null }
export interface IgnoredRule { id: string; description: string; category: string }
export interface ChecksService {
  active(check: CheckId): boolean;
  run(check: CheckId, text: string, languageTool: LanguageToolRequest): Promise<CheckReport>;
  onStale(listener: (check: CheckId) => void): Unsubscribe;
  documentLanguage(text: string): string;
  suggest(word: string): Promise<string[]>;
  userDictionary: { add(word: string): Promise<void> } | null;
  ignoredRules: { add(rule: IgnoredRule): Promise<void> } | null;
}

export interface EditorHost {
  ui: {
    translate(message: string, ...values: (string | number)[]): string;
    notify(message: string, kind: "info" | "error"): void;
    reportError(message: string, cause?: FailureCause): void;
    formatDate(timestamp: number): string;
    readonly platform: "darwin" | "win32" | "linux";
  };
  menus: {
    show(position: MenuPosition, items: MenuItem[]): () => void;
    textItems(view: EditorView, position: number): MenuItem[];
  };
  math: {
    render(equation: string, element: HTMLElement, mode: MathMode): void;
    toHTML(equation: string, mode: MathMode): string;
  };
  citations: {
    render(database: CitationDatabase, items: CiteItem[], composite: boolean): Promise<string | undefined>;
    bibliography(database: CitationDatabase, keys: string[]): Promise<[BibliographyLayout, string[]] | undefined>;
    documentDatabase(documentPath: string): Promise<CitationDatabase>;
    openAttachment(citekey: string, documentPath: string): Promise<void>;
    onChanged(listener: () => void): Unsubscribe;
  };
  documents: {
    references(documentPath: string, publish: (references: EditorReferences) => void): Unsubscribe;
    wikilinks(documentPath: string, publish: (resolutions: WikilinkResolutions) => void): Unsubscribe;
    labels(documentPath: string, publish: (labels: ReferenceLabel[]) => void): Unsubscribe;
  };
  completion: {
    citations(context: CompletionContext, query: string): Completion[];
    label(label: ReferenceLabel): { insertable: boolean; inserted(): void; panelActions: { name: string; run(view: EditorView): void }[] };
    sources: readonly CompletionSource[];
  };
  references: {
    open(view: EditorView, target: ReferenceTarget, source: DocumentLocation): Promise<void>;
    showUses(key: string): void;
    createLabel(view: EditorView, request: CreateReferenceLabelRequest): void;
    renameKey(view: EditorView, intent: ReferenceKeyEditPromptIntent): void;
  };
  tikz: {
    render(request: TikzRenderRequest): Promise<TikzRenderResult>;
    onRendersChanged(listener: () => void): Unsubscribe;
    editorName(language: "tikz" | "tikzcd"): string;
    extract(documentPath: string, source: string): Promise<string | null>;
    openEditor(request: { id: string; docPath: string; language: "tikz" | "tikzcd"; source: string }): Promise<TikzEditOutcome>;
    closeEditor(id: string): Promise<void>;
    onEditEvent(listener: (event: TikzEditEvent) => void): Unsubscribe;
  };
  images: {
    source(request: ImageRequest): ImageSource | Promise<ImageSource>;
    htmlSource(url: string, documentPath: string): string;
    open(url: string, documentPath: string): Promise<void>;
    copy(url: string, documentPath: string): Promise<void>;
    reveal(url: string, documentPath: string): Promise<void>;
  };
  links: {
    describe(url: string, documentPath: string): LinkDescription;
    open(url: string, documentPath: string): Promise<void>;
    preview(uri: string): Promise<LinkPreview | undefined>;
  };
  wikilinks: {
    open(linkContents: string, documentPath: string, newTab?: boolean): Promise<void>;
    preview(linkContents: string, documentPath: string): Promise<WikilinkPreview>;
    offersNewTab(): boolean;
  };
  tags: { open(tag: string): void };
  frames: { allowedHosts(): readonly string[]; allowHost(hostname: string): void };
  tables: {
    cellBindings(state: EditorState): readonly KeyBinding[];
  };
  checks: ChecksService;
}

export interface MarkdownEditorOptions {
  host: EditorHost;
  settings: EditorSettings;
  view: ViewModeState;
  access: "edit" | "read";
  language?: MarkdownParserConfig;
}
```

`WikilinkResolution` is the type of Z/source/common/util/wikilink-resolution.ts:37-47. A `catch` in the package converts its value to `FailureCause` in one function; the application does that today inside `reportError` (Z/source/common/util/error-reporting.ts:34-38, :87).

## 2. Call site of each member

| Member | Derived from |
| --- | --- |
| ui.translate | Z/source/common/i18n-renderer.ts:65 |
| ui.notify | ME/renderers/render-tikz.ts:356 |
| ui.reportError | Z/source/common/util/error-reporting.ts:87; ME/renderers/render-citations.ts:258 |
| ui.formatDate | ME/tooltips/file-preview.ts:159 |
| ui.platform | ME/context-menu/citation-menu.ts:80; ME/context-menu/link-image-menu.ts:167 |
| menus.show | Z/source/common/modules/window-register/application-menu-helper.ts:150 |
| menus.textItems | ME/plugins/default-context-menu.ts:60 (Annotate for AI…); the entry that adds a word to the prose completion dictionary, ME/context-menu/default-menu.ts. Cards return an empty list. |
| math.render, math.toHTML | PE/renderers/render-math.ts:30; Z/source/common/util/mathtex-to-html.ts:241, :249; Z/source/common/modules/markdown-utils/markdown-to-html.ts:24 |
| citations.render | ME/renderers/render-citations.ts:113; contract Z/source/app/service-providers/citeproc/index.ts:63 |
| citations.bibliography | ME/tooltips/citations.ts:48; contract Z/source/app/service-providers/citeproc/index.ts:67 |
| citations.documentDatabase | ME/tooltips/file-preview.ts:130; Z/source/common/util/document-citation-database.ts:16 |
| citations.openAttachment | ME/context-menu/citation-menu.ts:83 |
| citations.onChanged | ME/renderers/render-citations.ts:59 |
| documents.references | ME/plugins/document-references-field.ts; the answer of the language server to `zettlr/documentReferences` (Z/source/workspace-service/language-server/document-references.ts), which `ServerAnswer` asks for in ME/index.ts |
| documents.wikilinks | ME/plugins/wikilink-resolutions-field.ts; the answer of the language server to `textDocument/documentLink` |
| documents.labels | ME/autocomplete/references.ts; the answer of the language server to `textDocument/completion` (Z/source/workspace-service/language-server/reference-completion.ts). `ReferenceLabel` is an item without `data`, which holds the fields on the Project. |
| completion.citations | ME/autocomplete/citations.ts:153: the options before the labels in the list for `@`. Cards return an empty list. |
| completion.label | ME/autocomplete/references.ts (insertion by the status of the Project), :131-146 (button of the panel). On a card each label is insertable, `inserted` does nothing, and the panel has no action (FR-022). |
| completion.sources | ME/autocomplete/index.ts:154-168 without the source for `@`. Cards return an empty list. |
| references.open | ME/util/reference-navigation.ts:335-347 |
| references.showUses | ME/renderers/render-reference-definitions.ts:263; ME/index.ts:459 |
| references.createLabel | ME/plugins/create-reference-label.ts:64, :508; ME/index.ts:473 |
| references.renameKey | ME/plugins/reference-key-edit-prompt.ts:47 |
| tikz.render | ME/tikz-render-client.ts:19; Z/packages/tikz-render/src/tikz-render.ts:257 |
| tikz.onRendersChanged | New. A card shows a cached SVG after the diagram job ends (C/specs/001-in-app-review/spec.md:624). Zettlr returns a subscription without events. |
| tikz.editorName | New: FR-052. Button text `Edit in NAME`. |
| tikz.extract | ME/renderers/render-tikz.ts:324; Z/source/app/service-providers/commands/tikz-edit.ts:44 |
| tikz.openEditor, closeEditor, onEditEvent | ME/tikz-edit-client.ts:62, :147, :135 |
| images.source | ME/renderers/render-images.ts:26-28. `unavailable` is new: FR-055 gives its texts on a card. |
| images.htmlSource | ME/tooltips/footnotes.ts:109; ME/util/reference-preview.ts:60; ME/tooltips/file-preview.ts:136 |
| images.open | ME/renderers/render-images.ts:182; ME/context-menu/link-image-menu.ts:162 |
| images.copy, images.reveal | ME/context-menu/link-image-menu.ts:153, :171 |
| links.describe | ME/context-menu/link-image-menu.ts:139 |
| links.open | ME/util/open-markdown-link.ts:52 |
| links.preview | ME/tooltips/hyperlinks.ts:91. Both hosts call `fetchLinkPreview` of the package with their own page fetch (FR-056). |
| wikilinks.open | ME/tooltips/file-preview.ts:167, :190; ME/plugins/wikilink-resolutions-field.ts:59 |
| wikilinks.preview | ME/tooltips/file-preview.ts:62 |
| wikilinks.offersNewTab | ME/tooltips/file-preview.ts:187 |
| tags.open | ME/plugins/click-listeners.ts:31 |
| frames.allowedHosts, allowHost | ME/renderers/render-iframes.ts:82, :106 |
| tables.cellBindings | ME/keymaps/table-editor.ts:147: the bindings of the application inside a cell |
| checks.active, run | Z/source/common/diagnostics/providers/; the answers of the language server to `textDocument/diagnostic` (Z/source/workspace-service/language-server/lint-diagnostics.ts) |
| checks.onStale | ME/diagnostics/external-linter-adapter.ts:30 |
| checks.documentLanguage | ME/diagnostics/language-tool-state.ts:53-72: `lang` of the front matter, in cards that of the deck |
| checks.suggest, userDictionary | SP/dictionary/index.ts:512-570 |
| checks.ignoredRules | ME/diagnostics/language-tool-state.ts:29 |

The TikZ result keeps the seven forms of Z/packages/tikz-render/src/tikz-render.ts:310-330, without the field `probe`, which the renderer does not read (ME/renderers/render-tikz.ts:102-154), and with `signal: string`. One form is new: `{ ok: false; kind: "not-compiled"; message: string }`.

## 3. Settings, view and access

- `settings` is `EditorSettings`: the settings of FR-040 with the nested keys of `config.json`. `readEditorSettings` checks the values and gives the defaults. Both apps read it from the same schema (research, section B).
- `view` is `ViewModeState`: Preview or Raw, readability, typewriter, muted lines, dark or light. The commands of `PE/view-mode.ts` change it (research, section C).
- `access: "read"` makes a field that no action changes. The package then has no check, no edit button, no text command, and no entry with `changesText` in a menu (FR-060 to FR-064; research, section H).
- `language` is the parser configuration. It exists only for the callers in Zettlr that already pass one.

## 4. Data that a document can be without

Review suggestions, annotations and their controls enter through feed functions of the package: `setReviewSuggestions`, `setAnnotations`, `setCollaborationControls(mount)`. The mount function has the type of ME/plugins/collaboration-controls.ts:81-84, and the present check for exactly one mount stays (:88-94). The chip handler that replaces ME/plugins/text-annotations.ts:68 is an argument of `setAnnotations`. The renderers are in every editor. A card has no review session and no annotation, so it publishes none.

## 5. Rules for a host

- A rejected promise is a failure. The renderer shows it at the place that the contract of the construct names, and calls `ui.reportError` with the cause.
- A subscription calls `publish` or `listener` until the returned function runs. The editor calls that function when it closes.
- `undefined` from `citations.render` means that there is nothing to render, as in SP/citeproc/index.ts:1001-1022. It is not a failure.
- Errors of `checks.run` go to the panel as one entry that carries the cause. A failure of LanguageTool goes to the label line (FR-085).

## 6. The two hosts

| Group | Zettlr: ME/zettlr-host.ts | Card app: MF/src/editor-host.ts |
| --- | --- | --- |
| ui | translation, toast and error dialog of the application | English texts of the package (FR-082), notices of the app |
| menus | `application-menu-helper` | menu component of the card app |
| math | MathJax with the macros of the Pandoc templates | `previewHtml` set-up with `Workspace.macros`, the same generated file |
| citations | `citeproc` provider through IPC | `CitationFormatter` in a web worker |
| documents, references | `references` provider, overlay, rename dialog | index over all decks, list of uses, rename dialog |
| tikz | figure owner in the workspace service, visual editor session | cached results of the diagram job, Quiver, `tikz-edit-host` |
| images | `safe-file` protocol | `image-source.ts` with the workspace |
| links, wikilinks, tags | system browser, tabs, search sidebar | Tauri opener, deck navigation, search dialog |
| frames | setting `system.iframeWhitelist` | the same setting and the hosts of the view state |
| completion | citations, status of the Project, the other sources | no citation, no other source |
| tables | shortcuts of the application in a cell | save and undo keys of the card app |
| checks | language server and `dictionary` provider | `check-host` |

The file names of the two hosts are new.
