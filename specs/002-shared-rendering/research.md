# Research: One rendering for Zettlr and the card app

Read-only surveys of the code on 2026-12-24: this repository at `4080d325f`, math-flashcards at `6f74dc322`. Statements about behaviour come from the code, not from a run. "Not checked" marks what has no evidence here.

| Short form | Path |
| --- | --- |
| Z | this repository |
| C | the repository math-flashcards, checked out beside this one |
| PE | Z/packages/pandoc-editor/src |
| ME | Z/source/common/modules/markdown-editor |
| SP | Z/source/app/service-providers |
| MF | C/desktop |

Task numbers are those of [plan.md](plan.md); T121 to T162 are in the [task list of the card app](https://github.com/dzackgarza/math-flashcards/blob/main/specs/003-shared-rendering/tasks.md).

**Links between packages.** C links a package of Z with `file:`. A `workspace:*` dependency does not resolve below such a link: `bun install` stops at `@dzack/external-process`, which `@dzack/tikz-render` needs. It resolves only when C also declares and overrides that package. So no package that C links has a `workspace:*` dependency. A package that needs types of PE names PE as a peer dependency, as PE does with `@lezer/markdown`.

## The place of the renderers

**Decision**: every renderer moves into PE, and `markdownEditor()` composes all of them. A host gives fifteen groups of services, and each member is required. The inventory of files is in [inventory.md](inventory.md).

**Rationale**: the cause of the present difference is that `markdownEditor()` composes only the standard constructs, and Zettlr adds the others from its own directory. A second renderer in C was the only way to show them there. With one composition and required services, a construct cannot be absent in one app.

**Alternatives considered**: a list of optional renderers that each host selects (this is the present form, and it made the difference); a third package that both apps link beside PE (it adds a package and changes nothing for the hosts); renderers that ask if a service is there (a construct can then be absent without a type error).

## A. Citation formatter (FR-030 to FR-034)

### Present code in Z

| Part | Place | Bound to |
| --- | --- | --- |
| Provider class, 1193 lines | SP/citeproc/index.ts:167 | chokidar :17, electron :19, fs :20, path :21, IPC :22, :38 |
| Watcher (poll 5000 ms, settle 1000 ms) | SP/citeproc/index.ts:247-271 | chokidar |
| Engine callbacks `retrieveLocale`, `retrieveItem` | SP/citeproc/index.ts:276-283 | none |
| IPC, synchronous and asynchronous | SP/citeproc/index.ts:293-344 | Electron |
| Style: read, metadata, `new CSL.Engine(sys, source, appLang, true)`, options `wrap_url_and_doi`, `throw_on_empty` | SP/citeproc/index.ts:588-647 | fs in one line |
| Loads, with abort | SP/citeproc/index.ts:676-797 | worker thread, `userData/citeproc-cache` |
| Record to items (`citation-label` = citekey) | SP/citeproc/index.ts:800-820 | none |
| Selection of libraries, earlier file wins | SP/citeproc/index.ts:877-908 | none |
| Locale: `locales-LANG.xml`, synchronous; `us` is `en-US`; absent is `false` | SP/citeproc/index.ts:974-986 | fs |
| `getCitation`, printable check, invariant error, `makeBibliography` | SP/citeproc/index.ts:1001-1128 | log only |
| Parse of .json, .yaml, .bib; BibLaTeX first, then BibTeX | SP/citeproc/util/database-loader.ts:139-376 | fs, path, write-file-atomic for read and cache only |
| Parse cache, version 2, key = hash of path, checked by hash of text | SP/citeproc/util/database-loader.ts:40-137 | fs |
| Attachments of an entry | SP/citeproc/util/extract-bibtex-attachments.ts:49-127 | path |
| Style category, narrative rule | SP/citeproc/util/style-metadata.ts:12-65 | @xmldom/xmldom |
| Thread and transfer | util/database-loader-worker.ts, load-database-on-thread.ts, database-record-transfer.ts | worker_threads, v8, timers |

- A search found no import of a Node module in `citeproc` 2.4.63, `biblatex-csl-converter` 3.6.0, `astrocite-bibtex` 0.16.4, `astrocite-core`, `@xmldom/xmldom` 0.9.12 and `xregexp`. A run in a web view is not checked.
- `citeproc_commonjs.js` is 967,493 bytes. `biblatex-csl-converter/lib/index.js` is 871,624 bytes. Both are before minification.
- The owner's library is one .bib file of **2,536,186 bytes with 2,308 entries**. The style is a file outside the workspace. The present parse caches of Z are 2.1 to 2.5 MB each. A comment in Z gives about 25 s for a parse of a 2.4 MB library (SP/citeproc/util/database-loader.ts:155). So the parse must not run on the main thread, and its result must be kept.
- C has no citation renderer. The card field `cite` is Pandoc citation syntax (MF/src/cards.ts:19).

### Decision

- New package Z/packages/citeproc, name `@dzack/citeproc`. It has no fs, no Electron, no thread and no window.
- Z keeps its provider as the host: files, watch, thread, transfer, cache, IPC.
- C runs the same package in one Web Worker of the web view. Parse and engine both run there. The interface of the host is asynchronous already ([host.md](contracts/host.md), `citations.render`).
- MF/backend.py reads the files and keeps the parse. This works in the installed app and in the browser build, because both send `request` to the same backend (MF/src-tauri/src/lib.rs:185, MF/vite.config.ts:162-346). Tauri file access needs a second route for the browser build.
- `appLang` is not in FR-040 and the card app is English (FR-082). So the cards use the locale `en-US` and need one locale file. The owner's `appLang` is `en-US`, so the output agrees.

### What moves

| To Z/packages/citeproc/src | From |
| --- | --- |
| record.ts | `DatabaseRecord` (index.ts:49-56); types of Z/source/types/common/citeproc.ts, without the IPC channel name |
| parse.ts | `loadJSON`, `loadYAML`, `loadBibTeX`, `loadBibLaTeX` (database-loader.ts:196-376), with text as the argument |
| attachments.ts | extract-bibtex-attachments.ts; `sort-by-pdf` |
| style-metadata.ts | the file as it is |
| formatter.ts | index.ts:276-283, :353-464, :632-647, :800-820, :877-908, :1001-1190, without log, IPC and fs |
| document-bibliography.ts | `getBibliographyForDescriptor` (Z/source/common/util/get-bibliography-for-descriptor.ts) front matter part; `bibliographyFiles` (Z/source/app/util/document-bibliographies.ts:74) |
| locate-attachment.ts | decision part of SP/commands/open-attachment.ts:53-166 |
| problem.ts | `citationProblemMessage` (citation-problems.ts:60), with `translate` as an argument |

- Data: `locales/locales-en-US.xml` and `styles/chicago-author-date.csl` (167,761 bytes) must be in the package, because C sees only linked packages. Move both directories Z/static/csl-locales (66 files, 1.8 MB) and Z/static/csl-styles as they are. One place then owns them.
- npm: `citeproc`, `biblatex-csl-converter`, `astrocite`, `astrocite-bibtex`, `yaml`, `@xmldom/xmldom` (a worker has no DOMParser), `pathe` for `path` (new in Z, present in C). Node builtins and Electron: none.
- Stays in Z: chokidar, write-file-atomic, worker_threads, v8, the cache, the IPC contract, `resolveProjectContextForDirectory` (Quarto and Zettlr projects). A deck has no project, so C passes `null`.

### Interface

```ts
export const PARSER_VERSION: number;
export const MAIN_LIBRARY = "main";
export interface CitationRecord {
  path: string;
  type: "csl" | "bibtex" | "biblatex";
  cslData: Record<string, CSLItem>;
  bibtexAttachments: Record<string, string[] | false>;
}
export interface CitationResourceProblem {
  resource: "style" | "library" | "bibliography"; path: string; cause: string;
}
export interface ParseLog {
  info(message: string): void; warning(message: string): void; error(message: string): void;
}
export function parseBibliography(path: string, text: string, log: ParseLog): Promise<CitationRecord>;

export interface FormatterOptions { language: string; locale(language: string): string | false }
export class CitationFormatter {
  constructor(options: FormatterOptions);
  setStyle(source: string): void;            // throws when the text is not a style
  clearStyle(): void;
  setRecord(record: CitationRecord): void;
  removeRecord(path: string): void;
  has(paths: readonly string[]): boolean;
  citation(paths: readonly string[], items: readonly CiteItem[], composite: boolean): string | undefined;
  bibliography(paths: readonly string[], keys: readonly string[]): [BibliographyLayout, string[]] | undefined;
  items(paths: readonly string[]): CSLItem[];
  attachments(paths: readonly string[], citekey: string): string[];
}

export function frontmatterBibliography(frontmatter: FrontmatterValue): string | string[] | undefined;
export function bibliographyFiles(database: CitationDatabase, mainLibrary: string): string[];

export interface AttachmentAccess {
  exists(path: string): Promise<boolean>;
  zoteroAttachments(server: string, citekey: string): Promise<ZoteroAttachmentReply>;
}
export type AttachmentLocation =
  | { status: "found"; path: string; otherFiles: string[] }
  | { status: "missing"; message: string };
export function locateAttachment(
  citekey: string, files: readonly string[], server: string,
  access: AttachmentAccess, translate: Translate,
): Promise<AttachmentLocation>;
```

`CiteItem`, `CitationDatabase` and `BibliographyLayout` are types of PE ([host.md](contracts/host.md)); this package takes them from there. `locale` is synchronous, because citeproc-js calls it so.

### How C feeds it

1. New backend action `citation-source` with `path`. It returns path, hash, text, and the kept parse when hash and `PARSER_VERSION` agree. An unreadable file returns path and cause.
2. New backend action `store-citation-parse`. It writes below `user_cache_path("math-flashcards")`. The present pair `search` and `store-search` is the model (MF/src-tauri/src/lib.rs:185-192).
3. New MF/src/citations/worker.ts holds the formatter. New MF/src/citations/client.ts gives `citations` of `EditorHost`.
4. The database of a deck: `documentFrontmatter` of the open source, `frontmatterBibliography`, each entry resolved against the folder of the deck, otherwise `MAIN_LIBRARY`. This is the rule of `documentBibliography` (Z/source/app/util/document-bibliographies.ts:44-68). The function itself needs `FSAL`, so only its pure parts are shared.
5. Watch: plugin-fs `watch` on the folder of each library file. The scope holds only the workspace now (lib.rs, `allow_directory` after `list` and `manifest`). lib.rs must add the folder after `citation-source`. The browser build needs the same paths in `/api/watch` (MF/vite.config.ts:139-161).
6. `worker-src 'self'` goes into the CSP, or the worker falls back to `script-src 'self'`. If WebKitGTK loads a module worker from the Tauri asset protocol is not checked. T143 finds it first.

Attachment in C: `attachments()` gives the files. New backend action `attachment-access` tests files and sends the fixed Better BibTeX request `item.attachments` to `zotero.localServer`. The web view opens the result with `openPath` of plugin-opener. That needs `opener:allow-open-path` with a scope; the present permission is only `allow-reveal-item-in-dir`.

### Files that change

- Z: packages/citeproc (new); SP/citeproc/index.ts and util/*; SP/commands/open-attachment.ts; Z/source/app/util/document-bibliographies.ts, citation-problems.ts; Z/source/common/util/get-bibliography-for-descriptor.ts; Z/source/types/common/citeproc.ts; webpack.main.config.js:17, :36, :37; scripts/update-csl.mjs:30-31; package.json:104-115; docs/agents/citations.md:19.
- C: MF/package.json, MF/backend.py, MF/src/bridge.ts, MF/src/citations/*, MF/src/editor-host.ts, MF/src-tauri/src/lib.rs, tauri.conf.json, capabilities/default.json, MF/vite.config.ts.
- Consumers in Z with an import of the types: source/types/renderer/ipc-bridge.ts:12; source/app/app-service-container.ts:26-27; source/common/modules/preload/index.ts:23; SP/commands/open-attachment.ts:20, :25; SP/commands/index.ts:44; SP/commands/exporter/recipe-exporter.ts:29; SP/agent-api/zotero-library.ts:34; SP/agent-api/http-server.ts:56, :57, :109; SP/document-lint/index.ts:77; SP/documents/index.ts:84. If `SP/citeproc` keeps its export names, only the importers of `@dts/common/citeproc` change.
- Fifteen test files of Z name `csl-locales` or `csl-styles`. They change with the move of the data.

### Tests

- Z, unit, existing: citeproc-render-invariants ("uses ordinary citation mode for a label style even when Markdown source is narrative"), citeproc-main-db-sentinel, citeproc-locale-resource, citeproc-unreadable-style, citeproc-database-cache, citeproc-library-parse-thread, citeproc-concurrent-load, citeproc-main-library-reload, citeproc-attachments-on-disk, database-loader, extract-bibtex-attachments, csl-style-metadata, open-attachment, quarto-editor-citation-resolution, export-bibliography, zotero-without-write-addon.
- Z, e2e, existing: citation-library-thread, citation-style, citation-tooltip-unknown-key, document-bibliography, open-attachment-refused, preview-citation-failure, unreadable-citation-style.
- C, existing: none.
- New: packages/citeproc/test/formatter.spec.ts (a label style and an author-date style, two libraries with one equal key, no style); MF/tests/citations.py with a fixed library, an absent library, a changed library and a deck with `bibliography`; a case in MF/tests/native-study.py for the worker in the installed window.

### Risks

- The first parse in C can take the time that Z measured. The source text shows until then (FR-033 text also fits this state).
- Z selects one engine and changes its items (`selectDatabase`). Two decks with different libraries need the same care in C. The class keeps this rule.
- `pathe` gives forward slashes on Windows. Z on Windows is not checked.


## B. Settings reader (FR-040 to FR-043)

### Present code

- Z/source/app/service-providers/config/get-config-template.ts:96-360 has the type `ConfigOptions`, :390-631 the defaults. The file imports Electron :24. Values that need Electron are version :392, nativeAppearance :414, darkMode :432, two paths :493-494, uuid :617. No setting of FR-040 is among them. Each has a constant default; `editor.autoCorrect.replacements` comes from autocorrect-replacements.json :28 and `shortcuts` from `createShortcutConfig()` :616.
- SP/config/config-validation.ts:26-64 has string rules. Rules for FR-040 exist only for `muteLines`, `export.cslLibrary`, `editor.boldFormatting`, `editor.italicFormatting`, `editor.readabilityAlgorithm`, `display.imageWidth`, `display.imageHeight`, `zotero.localServer`. There is no rule for the other settings, for example `display.theme`, `display.render*`, `display.renderingMode`, `editor.highlightFormatting`, `zkn.linkFormat`, `export.cslStyle`, `system.iframeWhitelist`, `shortcuts.editor`, `selectedDicts`, `editor.autoCorrect.replacements`, `editor.lint`.
- The rules run only in `ConfigProvider.set` (SP/config/index.ts:543-546). `boot` (:249-313) reads the file, runs migrations (:333-369) and merges with `safeAssign` (:287) without a type check. So Z accepts a wrong value in the file and the cards must refuse it (FR-042).
- The migrations change `fileManager`, `export.items` and `openPaths`. They change no setting of FR-040. The cards need no migration.
- Z/source/common/util/safe-assign.ts is pure. It drops unknown keys and descends into objects.
- C: `platformdirs` gives cache, data and state directories (MF/backend.py:1081; MF/study/store.py:15; MF/diagnostics.py:23). No code uses `user_config_path`. The web view uses `appConfigDir()` for preferences.json (MF/src/App.tsx:217-228).

### Decision

- New PE/settings.ts holds one zod schema with the settings of FR-040, their permitted values and their defaults. PE gets the dependency `zod` (present in Z package.json:158 and in C).
- `get-config-template.ts` takes these defaults from it. `config-validation.ts` loses the eight string rules above; `ConfigProvider.set` asks the schema for these options. Then the preferences of Z also refuse a wrong value for the settings that have no rule now.
- C reads the file in MF/backend.py: `user_config_path("Zettlr-Pandoc") / "config.json"`. The backend parses the JSON and removes `editor.lint.languageTool.username` and `apiKey` before the reply; only the backend needs them, for the LanguageTool request. The shared function checks the values in the web view. The browser test profile sets `XDG_CONFIG_HOME` to its own directory, so a test writes its own file.

```ts
export const editorSettingsSchema: z.ZodObject<...>;
export type EditorSettings = z.infer<typeof editorSettingsSchema>;   // nested keys as in config.json
export const defaultEditorSettings: EditorSettings;
export type SettingsReading =
  | { status: "read"; settings: EditorSettings }
  | { status: "refused"; setting: string; cause: string };
export function readEditorSettings(values: JsonValue | null): SettingsReading;  // null: no file
export function refusalOfSetting(option: string, value: ConfigJsonValue): string | null;
export function renderingConfiguration(settings: EditorSettings): RenderingConfiguration;
```

- `renderingConfiguration` replaces the first part of `editorConfiguration` in Z/source/win-main/MainEditor.vue (about :826-885). Note the two present defaults for the image height: 50 in the template (get-config-template.ts:551-568), 100 in `getDefaultConfig` (ME/util/configuration.ts). The template value is the value of the file (FR-041).
- Permitted values from `ConfigOptions`: linkFormat :221, highlightFormatting :259, readabilityAlgorithm :260, renderingMode :299, theme :30, openWith :39.
- C: new action `settings` gives the path with one of: absent, not JSON with the cause, or the values. MF/src/App.tsx reads it at start, before the first field. On `refused` it shows file, setting and cause in place of the fields, in the card editor and in Study (FR-042).

Host-specific: the read of the file, Electron defaults, migrations, IPC.
Files: Z PE/settings.ts, PE package.json, SP/config/get-config-template.ts, SP/config/config-validation.ts, SP/config/index.ts, MainEditor.vue. C MF/backend.py, MF/src/bridge.ts, MF/src/App.tsx, MF/src/study-screen.tsx, MF/src/editor-host.ts. No other consumer in Z changes, because `ConfigOptions` keeps its keys.
Tests: Z config-validation ("accepts the template value of every option that has a rule", "refuses a value outside the ruleset of every option") goes over the rules; it must also go over the schema. Z safe-assign, editor-configuration-ownership; e2e preferences-refused-value. New Z: packages/pandoc-editor/test/settings.spec.ts. New C: cases in a browser scenario for no file, one setting, invalid JSON, a wrong value, and a check that the file has the same bytes and time after the run.
Risk: a file that Z accepts today can stop the card fields. The message must name the setting. A later rule in Z changes what C accepts; both use one schema.



## C. View controls and their storage (FR-044 to FR-048)

### Present code

- Z/source/win-main/MainStatusbar.vue:36-45: button `Preview` or `Raw` (:297-299), title `Toggle Markdown preview` (:266). It writes `display.renderingMode` (:354-359). Lines :46-59: readability button, title `Readability mode (%s)` (:300-302), `aria-pressed`, icon `eye` or `eye-hide`.
- ME/renderers/index.ts:53-114 switches preview and raw in a compartment. ME/renderers/readability.ts:20-26 toggles readability in the state. ME/index.ts:1395-1408 is the setter.
- ME/plugins/readability.ts:298 computes again only when the text or the viewport changed. The toggle sends only an effect. From the code, a toggle shows no change until the next edit or scroll. A run did not confirm this.
- Keys: `Mod-j` distraction-free (Z/source/common/commands/command-registry.ts:768), `Mod-Alt-t` typewriter (:771). The commands act on the active editor (MainEditor.vue:612, :870, :992-998). ME/plugins/distraction-free.ts:28-55 mutes lines when `distractionFree` and `muteLines` are true. ME/plugins/typewriter.ts:122.
- C: the row is MF/src/App.tsx:3315-3335, `Card n of m` and `Delete card` in a `Group justify="space-between"`. The two fields follow at about :3350.
- C storage: plugin-store file `appConfigDir()/preferences.json` with the key `workspace` (MF/src/App.tsx:217-228), written only in Tauri (:1518-1527). The browser build stores nothing.
- C is light only: `defaultColorScheme="light"` in MF/src/main.tsx. `Mod-j` and `Mod-Alt-t` have no use in MF/src. A desktop environment can take `Ctrl+Alt+T` before the app; this is not checked.

### Decision

- The two controls are application controls. Each app draws its own button. State, effects, key bindings and texts are shared.
- C keeps the values in the backend: `user_config_path("math-flashcards") / "view.json"`, with actions `view-state` and `store-view-state`. This serves both builds, so a browser scenario can test it. The Tauri store cannot.

```ts
// PE/view-mode.ts
export type RenderingMode = "preview" | "raw";
export function setRenderingMode(view: EditorView, mode: RenderingMode): void;
export function setReadability(view: EditorView, active: boolean): void;
export const toggleTypewriterMode: Command;
export const toggleDistractionFree: Command;
export const viewModeKeymap: readonly KeyBinding[];        // Mod-Alt-t, Mod-j
export function viewModeControls(state: ViewModeState, translate: Translate): {
  rendering: { label: string; title: string };
  readability: { title: string; pressed: boolean };
};
// MF/src/bridge.ts
export interface ViewState { renderingMode: RenderingMode; readability: boolean; allowedFrameHosts: string[] }
```

- First value of `renderingMode` is `display.renderingMode` of the settings (FR-045). When view.json has no value, C takes the setting and writes only after the user acts.
- `viewModeKeymap` is a keymap of the field, so it acts only on the focused field (FR-047). Z keeps its command registry; the registry calls the same commands.
- Both commands have the scope `window` in the registry (command-registry.ts:710-771), so a key that the owner sets is in `shortcuts.ui` (FR-040).
- Study passes `preview` and readability off and has no controls (FR-046).
- The theme is `display.theme` in both apps. C passes `light` for the mode until the card app has a dark scheme (FR-048). The rules in MF/src/App.css:215-221 are then the only dark rules.

Files: Z PE/view-mode.ts, the moved plugins of T015, MainStatusbar.vue, MainEditor.vue, ME/index.ts. C MF/backend.py, MF/src/bridge.ts, MF/src/App.tsx, MF/src/editor.tsx.
Tests: Z editor-configuration-ownership ("keeps a mode that a command toggled in the editor when the window sends its configuration"); e2e window-statusbar ("switches the rendering mode and toggles the diagnostics panel from its items"), distraction-free-restart, editor-theme-mode. New Z: test/editor-view-modes.spec.ts (already in T015), with a case that the toggle alone changes the marks. New C: controls act on both fields; a restart keeps them; `Mod-j` in Front leaves Back.
Risk: two configuration directories of C (`dev.math.flashcards` and `math-flashcards`). Data and cache already use the second name.


## D. Web content (FR-056)

### Present code

- SP/commands/fetch-link-preview.ts:38-120: nothing when `editor.showLinkPreviews` is false or for `mailto:`; a local file gets a file preview (Electron `nativeImage` for images); else the web preview.
- Z/source/common/util/fetch-link-preview.ts:63-204 uses `got` three times (:69, :143, :184): headers first, only `text/html`; then the body; for `wikipedia.org/wiki/` the extract of the MediaWiki API. The parse is string code: title :147, meta :156-168, image :171-175, at most 300 characters :193-201. No time limit is set in this file.
- ME/tooltips/hyperlinks.ts:75-146 shows it after 1000 ms, with the text `Fetching link preview…`.
- ME/renderers/render-iframes.ts:54-154: placeholder with `Always allow content from HOST` and `Render this time only`; hosts from `system.iframeWhitelist` (:82-84), written at :106.
- C CSP (MF/src-tauri/tauri.conf.json): `img-src` has `http: https:`. `connect-src` has no web host. There is no `frame-src`, so `default-src 'self'` stops a remote frame.
- C capabilities: no HTTP plugin.
- C backend dependencies have no HTTP client. The browser build sends each action to the same Python program (MF/vite.config.ts:285-345).

### Decision

- The parse and the rules go to PE/links/link-preview.ts. The request is a function that the host gives.
- In C the request runs in MF/backend.py. No Tauri plugin and no change of `connect-src` is necessary, and the browser build uses the same path. The action has its own queue, because the queues `foreground` and `background` have one slot each (lib.rs:185-192, RequestSlots) and a slow host must not stop a save.
- The CSP is static and the allowed hosts are data. So `frame-src http: https:` goes into the CSP and the shared widget decides. Without a click or an allowed host there is no frame element.

```ts
export interface PageReply { url: string; contentType: string; body: string }
export type FetchPage = (url: string, accept: "text/html" | "application/json") => Promise<PageReply | undefined>;
export function fetchLinkPreview(url: string, fetchPage: FetchPage): Promise<LinkPreview | undefined>;
```

- Backend action `fetch-page`: GET only, scheme `http` or `https`, reads the body only when the content type agrees. It uses `urllib.request` of the Python standard library. The fork sets no time limit here, and this action sets none.
- Allowed hosts of a card: `system.iframeWhitelist` together with `allowedFrameHosts` of view.json (section C). `allowHost` writes only view.json (FR-041, FR-045).
- `links.preview` for a local file in C: title and first lines through the backend. Image size needs no Electron; the web view can give it. `links.preview` obeys `editor.showLinkPreviews`.

Files: Z PE/links/link-preview.ts, Z/source/common/util/fetch-link-preview.ts (`got` adapter only), SP/commands/fetch-link-preview.ts, ME/tooltips/hyperlinks.ts, ME/renderers/render-iframes.ts. C MF/backend.py, MF/src/bridge.ts, MF/src-tauri/src/lib.rs, tauri.conf.json, MF/vite.config.ts (queue), MF/src/editor-host.ts. Consumer in Z: SP/commands/fetch-link-preview.ts only.
Tests: Z fetch-link-preview ("has the title, the description and the image of an HTML page", "refuses another content type and does not download the body"). C: MF/tests/image_server.py is a local server for a scenario; MF/tests/offline.test.ts covers the package build, not this. New Z: test/editor-hyperlink-tooltip.spec.ts, test/editor-iframe-widget.spec.ts. New C: a scenario with a local page, a page of another type, a frame with and without permission, and a check that no other request leaves.
Risks: `Always allow` in the installed window needs a test there, because the dev server does not apply the Tauri CSP. The amendment of the constitution of C (FR-101) comes before the task.


## E. Visual TikZ editor launch (FR-052)

### Present code

- Z/source/app/util/tikz-edit-session.ts:75-203, class `TikzEditSessions`. It uses Node builtins only. It does not use Electron or packages/external-process.
- Open (:75-118): new directory `zettlr-tikz-edit-*`, file `diagram.tikzcd` or `diagram.tikz`, own `XDG_STATE_HOME`, watch of the directory, read 50 ms after an event. `openFile` (:121) opens an existing file for `\input`.
- Start (:125-173): `COMMAND --macros FILE [--resources DIR] FILE`, own process group. An absent command gives `editor-missing`.
- Close (:180-197): SIGTERM to the group, SIGKILL after 2000 ms.
- SP/commands/tikz-edit.ts:55-89 gives command, macro file (`~/.pandoc/templates/css/`..., Z/source/app/util/load-mathjax-macros.ts:47) and the folder of the document. It shows two error messages. Events go on the channel `tikz-edit`: `{type:"source",id,source}` and `{type:"ended",id,code}`.
- Browser part: ME/tikz-edit-client.ts:31-156 and ME/tikz-edit-sessions.ts. Pure CodeMirror except for IPC. T026 moves both.
- packages/external-process (run-process.ts, probe-tool.ts) is for commands that end. The editor session does not use it.

C process model:

- One Python process for each action, with one slot for each queue (MF/src-tauri/src/lib.rs:185-226). It cannot send a second message.
- One long-lived process `study-host`, started at the first `study-*` action, one line in and one line out (lib.rs, `StudyHost::start`, `exchange`, `close`). The app closes it at exit through the end of its input.
- No code sends a Tauri event. The web view learns of changes only by `watch` of plugin-fs (MF/src/bridge.ts:693-710) and, in the browser build, by `/api/watch` (MF/vite.config.ts:139-161).
- The installed app has Python and no Node (tauri.conf.json, `resources`; `runtime.txt`). So `TikzEditSessions` cannot run there.

### Decision

- Shareable: event and outcome types, both messages, the editor side (T026). Not shareable: the process class.
- C gets a second long-lived Python process, `backend.py tikz-edit-host`. It starts at the first open. Input: one JSON line for each open or close. Output: one JSON line for each event, at any time.
- Rust starts it and sends each output line to the web view with `app.emit("tikz-edit", line)`. `core:default` has the permission to listen. In the browser build the Vite middleware starts the same program and sends the lines on the HMR connection, as `flashcards:changed` now.
- The end of input closes all editors by the rule of Z. lib.rs already has the place: `RunEvent::Exit`.
- Alternatives: a Rust class needs a second copy for the browser build. A normal action for the life of the editor cannot send the saves while it runs.

```ts
// PE/host.ts, group tikz: one new member
editorName(language: "tikz" | "tikzcd"): string;            // button text: Edit in NAME
// MF/src/tikz-editor.ts
type EditCommand =
  | { action: "open"; id: string; language: "tikz"; source: string; path: string; command: string }
  | { action: "open-file"; id: string; file: string; path: string; command: string }
  | { action: "close"; id: string };
type EditEvent = TikzEditEvent | { type: "outcome"; id: string; outcome: TikzEditOutcome };
export function sendEdit(command: EditCommand): Promise<void>;
export function onEditEvent(listener: (event: EditEvent) => void): Unsubscribe;
```

- Cards: `editorName("tikzcd")` is `Quiver`, `editorName("tikz")` is `Visual TikZ Editor`. Z answers `Visual TikZ Editor` for both. The fixed text `EDIT_IN_VISUAL_TIKZ_EDITOR` (ME/tikz-edit-client.ts:31) goes; users are ME/renderers/render-tikz.ts:283-308 and Z/source/win-main/MainEditor.vue:17-47.
- Quiver: `openEditor` for `tikzcd` opens the present modal (MF/src/quiver.tsx:236-448). `Use diagram` gives one `source` event and one `ended` event. `Cancel` gives only `ended`.
- Command: `tikz.visualEditorCommand` of the settings.
- Macro file: C has the macros in its prepared assets (`Workspace.macros`, MF/backend.py:609). The host writes them to the session directory for `--macros`. The assets hold the generated `mathjax-macros.json` of the Pandoc configuration, and Z gives its editor the local copy of the same generated file, so the format is the same.

Files: Z PE/host.ts, ME/renderers/render-tikz.ts, ME/tikz-edit-client.ts, MainEditor.vue. C MF/backend.py or a new module MF/tikz_edit.py (then also `resources` in tauri.conf.json), MF/src-tauri/src/lib.rs, MF/vite.config.ts, MF/src/tikz-editor.ts, MF/src/editor-host.ts, MF/src/quiver.tsx.
Tests: Z tikz-edit-sessions ("writes the saved source of the external editor into the diagram of the session", "refuses a save when the author changed the diagram in the document"), tikz-edit-process (both SIGTERM cases), e2e desktop/tikz-external-editor. C: MF/tests/quiver.py for the modal. New C: a host test with a small program as the command, with the cases open, save, two saves, absent command, close, end of input; a browser scenario with the same program; one native case that no editor process stays after exit.
- Watch of the session directory: the package `watchfiles` (`awatch`), because the Python standard library has none and a poll is hand-written code.

Risks: two implementations of one lifecycle exist (TypeScript, Python); the cases of tikz-edit-process are the common contract.



## F. TikZ preview pane (FR-053)

### Present code

| File in Z/packages/tikz-render/src | Content | Runs in a web view |
| --- | --- | --- |
| live-preview.ts | `TikzLivePreviewController`: 250 ms delay, one render at a time, last good figure stays; the editor makes it, not the pane | yes; types only from tikz-render.ts |
| host.ts | `TikzFigureSource`: the figures of the window. `TikzPreviewHost`: `figureUrl`, `reportError` | yes |
| source-block.ts, 80; compiler-log.ts, 20 | recognition, first line of a log | yes |
| mathjax-config.ts, tex-command-declarations.ts | macro data | yes |
| tikz-render.ts, 624 | compile through Pandoc | no: crypto, fs, os, path, child process |
| ui/TikzPreviewPane.vue, 194 | header, status, `Rebuild TikZ preview`, full screen, Escape | Vue |
| ui/TikzCompilerPreview.vue, 311 | error summary, `Copy diagnostics` | Vue |
| ui/TikzFigureViewer.vue, 383 | viewerjs, zoom and fit | Vue, mostly direct DOM code |

- The three components import vue, viewerjs and files of the package. They import nothing of the application and no other UI library.
- Mount in Z: MainEditor.vue:17-47 in a reka-ui splitter (42 percent, at least 20), only while a target exists. The slot `actions` holds the editor button. Target: about :802. Host: :344-349.
- test/editor-tikz-visual-entry.ts:110 mounts the pane with `createApp(TikzPreviewPane, ...)`. So a mount outside an application works in a test page of Z.
- C has no Vue and no Vue plugin (MF/package.json). C does not link this package.

### Two ways

| | Mount function around the Vue pane | Rewrite without a framework |
| --- | --- | --- |
| New code | one file of about 40 lines, one type file in C | about 890 lines of components replaced |
| Z | no change of the pane | wrapper component, tests, release of the package |
| C | `vue`, `@vitejs/plugin-vue`, `less` | none |
| Cost | Z 3 h, C 4 h | Z 8 h in two steps, C 3 h |
| Risk | second UI framework in the bundle of C, only for this pane | new faults in zoom, fit and full screen |

**Recommendation: the mount function.** The pane exists, has tests, and has no tie to the application. A rewrite gives the user nothing new. C loads it with a dynamic import, as Quiver now (MF/src/App.tsx:209), so Study and the start do not load Vue.

### Package

- New package `@dzack/tikz-preview` (Z/packages/tikz-preview): live-preview.ts, host.ts, ui/*, new mount.ts. npm: vue, viewerjs. Peer: `@dzack/pandoc-editor` for the source block and result types that T004 moves. No Node type.
- packages/tikz-render keeps the compile. C does not link it, so `workspace:*` is no problem.
- `TikzRenderResult` has two Node types now (`NodeJS.Signals`, `ToolProbe`; tikz-render.ts:310-330). The shared type has neither. `svgPath` goes from the shared type; Z adds it in its own result.

```ts
// packages/tikz-preview/src/mount.ts
export interface TikzPreviewAction { label: string; title: string; enabled: boolean; run(): void }
export interface TikzPreviewOptions {
  preview: TikzLivePreviewController; theme: TikzPreviewTheme; host: TikzPreviewHost;
  actions: readonly TikzPreviewAction[];
}
export interface MountedTikzPreview {
  update(options: Partial<Omit<TikzPreviewOptions, "host">>): void;
  unmount(): void;
}
export function mountTikzPreview(parent: HTMLElement, options: TikzPreviewOptions): MountedTikzPreview;
// PE/tikz: the target at the cursor, now in MainEditor.vue
export function tikzPreviewTarget(state: EditorState, documentPath: string): TikzLivePreviewTarget | null;
```

### Compile of one text in C without the store

- `render_tikzcd_svg` (MF/backend.py:1068-1126) sets `SVG_DIR` to the store `tikz-images`. The filter reads its store only from `SVG_DIR` (MF/tikz-assets/tikzcd.lua:21).
- New action `preview-diagram`: same environment, but `SVG_DIR` is a temporary directory. `TEXMFVAR` stays, because it is the font cache of TeX and not the store of figures.
- The action returns the SVG text or the error form of T132. The directory is removed before the reply. `figureUrl` gives a `data:` URL; `img-src` permits it.
- An equal figure in the store is read only: the action can first look with `TIKZ_CACHE_ONLY=1` in the store. `refresh` (force) skips this look.
- Queue: `diagram` has one slot and serves the figures of the fields. The pane needs its own slot, or a compile stops the figures.

Files: Z packages/tikz-preview, packages/tikz-render/package.json, scripts/package-tikz-render.sh, MainEditor.vue:172-178, test/editor-tikz-visual-entry.ts, tsconfig and webpack aliases if they name the package. C MF/package.json, MF/vite.config.ts (plugin, queue), a type file for `*.vue`, MF/src/tikz-pane.tsx, MF/src/App.tsx (pane at the right of both fields), MF/backend.py, MF/src/bridge.ts, MF/src-tauri/src/lib.rs.
Consumers in Z of live-preview and ui: MainEditor.vue:172-178, Z/source/common/util/tikz-source-blocks.ts:7, ME/tikz-block.ts:30, ME/renderers/render-tikz.ts:15-16. The other users of tikz-render import the compile or macro files and do not change.
Tests: Z packages/tikz-render/test/tikz-live-preview.spec.ts (five cases: delay, one render at a time, last good figure, no flash of an old error, force), tikz-compiler-log; e2e tikz-live-preview (three cases). New Z: mount.spec.ts (mount, update, unmount leaves no key listener). New C: scenario `tikz-pane`: pane shows with the cursor in a block, goes when it leaves, full screen and Escape, error text, no new file in `tikz-images`; and a host case for `preview-diagram` in MF/tests/diagram-runtime.py.
Risks: the released archive of tikz-render has the ui files for other programs (scripts/package-tikz-render.sh). After the split it must pack the new package too, and the types of PE. T004 has the same effect, because it moves the source blocks to PE. visual-tikz-editor uses the released archive 0.3.0 and imports the source block, the live preview, the MathJax configuration and the compiler log from it. The next release of the archive must give these modules (T029 and T004 keep the packing script correct).


## G. Workspace references for cards (FR-020, FR-023 to FR-027)

### Present code and what can move

| Part in Z | Pure | Goes to |
| --- | --- | --- |
| source/common/pandoc-util/extract-references.ts:47, :169, :189 | yes | PE/references (T004) |
| source/common/pandoc-util/compute-reference-edits.ts:81-195 | yes | PE/references |
| source/common/util/workspace-edit-preview.ts:36-123 | yes, npm `diff` | PE/references |
| Z/source/workspace-service/references/reference-table.ts (`ReferenceTable`, the definitions and the uses of each label by document) | yes | PE/references |
| ME/util/reference-search.ts:62-90 | yes, npm `fzf` | stays; cards do not use it |
| ME/plugins/reference-key-edit-prompt.ts:84 | CodeMirror | PE/plugins |
| describeRenameRejection and the prompt flow, MainEditor.vue:1810-1960 | texts and steps are pure | texts to PE; steps stay |
| SP/references/index.ts, SP/commands/rename-reference.ts, workspace-edit-transaction.ts, Z/source/app/util/workspace-edit-proposal.ts | Node and Electron | stays |
| common/vue/WorkspaceEditPreviewDialog.vue | Vue | stays |
| win-main/launcher/ReferenceSearchView.vue, 471 lines | Vue, reka-ui, pinia | stays |

- The search overlay has three modes. C needs one of them, the citing locations: `occurrences.filter(o => o.key === query)` (:310), one row with `clusterRaw` and the path, the heading `Reference uses` and the text `No uses of this reference were found`.
- C has the text and the hash of each deck in `sourceRecords` (MF/src/App.tsx:269). 84 Markdown files with card IDs have 1,975,218 bytes in total. The time to extract the references of all of them is not measured.
- C writes several files with `publish_changes` (MF/backend.py:1464-1535): one lock for each workspace; hash check of each file before and again after staging; each source checked by the exporter; atomic replace; restore of the first files when a later one fails. The caller is `organize` (MF/src/App.tsx:2033-2092). It shows a notice with undo, and the undo is a second `organize` with the new hashes. So no journal of Z is necessary in C.
- Navigation in C: `guard` (:1230) saves first and stops when the deck cannot be saved, `chooseDeck(path, cardId)` (:1621), `selectCard` (:1832).

### Decision

- One index for the workspace in C, with `ReferenceTable` of Z, which moves to PE for it. Saved text comes from `sourceRecords`, live text from the open deck: `setDocument` takes the one that counts.
- A field shows a part of a deck. Ranges of a snapshot are positions in the deck, but the renderers use them as positions in the field (ME/renderers/render-reference-definitions.ts:363-373). So the host shifts them.
- C draws its own list of uses and its own rename dialog with Mantine. Texts and data come from PE.

```ts
// PE/references
export function snapshotOfPart(snapshot: DocumentReferenceSnapshot, part: SourceRange): DocumentReferenceSnapshot;
// The uses of a label: ReferenceTable.occurrencesOf(key).
export function previewReferenceRename(snapshots: readonly DocumentReferenceSnapshot[], oldKey: string, newKey: string): ReferenceRenamePreview;
export function editedText(source: string, edits: readonly SourceEdit[]): string;
export function previewOf(documents: readonly ProposedDocument[]): WorkspaceEditDocumentPreview[];
export function renameRejectionText(reason: ReferenceRenameRejection, translate: Translate): string;
// PE/host.ts, group references: showUses replaces search
showUses(key: string): void;
renameKey(view: EditorView, intent: ReferenceKeyEditPromptIntent): void;
// MF/src/references.ts
export function locateInDeck(source: string, position: number): { cardId: string; side: "front" | "back"; position: number } | null;
```

- `showUses(key)` has only a key: the only sender of `openReferenceSearchEffect` is the count badge, with a key (ME/renderers/render-reference-definitions.ts:263). The search without a key is a window command of Z and does not pass through the editor.
- Rename in C: restore the old key in the field, as MainEditor.vue does; `flush()`; compute from the saved sources; show the preview; `organize` with one `Change` for each deck, `expected` = its hash. A refusal or Cancel gives the typed key back.
- Target in another card or deck: `guard`, `chooseDeck`, then the side and position. `chooseDeck` takes a card, not a side or a position. A new argument is necessary.
- A target outside each card (front matter) does not occur in a definition, because a deck has only card sides after the front matter (MF/src/cards.ts:39-41).
- Wikilinks and tags (FR-024, FR-025): deck paths and titles feed the `WikilinkIndex` of the package (now Z/source/common/util/wikilink-resolution.ts:76), which T004 moves with its path functions from `path-browserify`; a tag opens the present search of C. T145 and T146 have both.

Files: Z PE/references/*, PE/plugins/reference-key-edit-prompt.ts, ME/editor-extension-sets.ts:84, :372, SP/references/index.ts, SP/commands/rename-reference.ts, app/util/workspace-edit-proposal.ts, MainEditor.vue, ReferenceSearchView.vue. C MF/src/references.ts, MF/src/reference-dialogs.tsx, MF/src/editor-host.ts, MF/src/App.tsx. MF/backend.py needs no change.
Tests: Z compute-reference-edits, extract-references, workspace-references, language-server, reference-create-label ("leaving an edited definition id emits exactly one workspace-rename prompt intent"), workspace-edit-proposal, reference-rename-atomicity, reference-rename-authority, reference-search-overlay, editor-reference-badges ("emits the Mod-P signal family keyed to the definition when the count badge is clicked"); e2e reference-rename-preview, reference-unsaved-text. C MF/tests/organization.py for the write path. New Z: `snapshotOfPart`. New C: tests/references.test.ts (two decks, offsets, live text); scenario `references` (target in another deck, invalid open deck stops the move, count and list, rename with preview, Cancel, Apply, undo).
Risks: `organize` checks each changed deck with the exporter; a rename over many decks can take long. One invalid deck gives no text for the index; the present problem list names it. Extraction on the main thread can stop the UI; measure in T127.


## H. Study read-only (FR-060 to FR-064)

### Present code

No renderer, menu or command in ME or PE reads `EditorState.readOnly` (search for `readOnly`; contracts/links.md 1.8 agrees). `editable` false stops typing only. These places dispatch a change or lead to one.

| Kind | Place | In Study |
| --- | --- | --- |
| Task box | PE/renderers/render-tasks.ts:54 | shows the state, no change |
| Image caption, size | ME/renderers/render-images.ts:150, :169 | caption is text; size control does not show |
| TikZ: edit | ME/renderers/render-tikz.ts:283-308; ME/tikz-edit-sessions.ts:110 | does not show |
| TikZ: `Extract for reuse` | ME/renderers/render-tikz.ts:310-361 | does not show |
| Front matter card | ME/renderers/render-yaml-frontmatter.ts:168-202 | nested editor does not mount |
| Table cells | ME/table-editor/widget.ts:586, :593, :656 (:573 opens the menu); subview.ts:279-346; util/data-exchange.ts:44, :70 | cell editor does not mount |
| Table commands | ME/table-editor/commands/columns.ts:92-479, rows.ts:164-460, tables.ts:94-223 | no key, no item |
| Table menu | ME/table-editor/context-menu.ts:42-200 | rows and columns omitted |
| Review chunks | ME/plugins/review-chunks.ts | no data in cards (FR-070) |
| Menu: remove link | ME/context-menu/link-image-menu.ts:126, ME/util/links.ts:87 | omitted |
| Menu: create label | ME/context-menu/reference-label-item.ts, ME/plugins/create-reference-label.ts:508 | omitted |
| Menu: transform, cut, paste | ME/context-menu/default-menu.ts:200, :251-271; ME/commands/transforms/transform-selected-text.ts:67; ME/util/copy-paste-cut.ts:68; ME/context-menu/menu-accelerator.ts:87 | omitted; copy stays |
| Markdown commands | ME/commands/markdown.ts:79, :140, :187, :247, :277, :433, :660-687; footnotes.ts:148; lists.ts:219-289; move-section.ts:88 | key not bound |
| Autocorrect, format | ME/commands/autocorrect.ts:118-269; format-document.ts:130 | not bound |
| Completions and snippets | ME/autocomplete/files.ts:89, emojis.ts:9, references.ts, tags.ts:55, code-blocks.ts:35, citations.ts:110-126; ME/quicktex.ts:176, :204 | not present |
| Paste and drop | ME/plugins/md-paste-drop-handlers.ts:128, :208, :231-241 | refused |
| Check action `replace` | ME/diagnostics/external-linter-adapter.ts:68-79 | no check in Study (FR-087) |
| Rename offer | ME/plugins/reference-key-edit-prompt.ts | no edit, no offer |

A few names in this table give the file and not its full folder. The file names are unique in ME.

These places dispatch only a selection or an effect and stay: PE/renderers/reveal-rendered-source.ts:37, :55 (FR-064); ME/renderers/render-tikz.ts:232; ME/tooltips/footnotes.ts:122-131; footnote-gutter.ts:77; render-pandoc-div-span.ts:397, :556; readability.ts:22. `Edit` in the footnote tooltip only moves the selection to the source, so it stays (FR-064).

These places can leave the review and need the rule of FR-062: open-markdown-link.ts:57; reference-navigation.ts:324; render-reference-definitions.ts:262 (list of uses); wikilinks and tags in click-listeners.ts:59-110.

Keys and focus in C:

- Two `SideEditor` with `editable={false}` (MF/src/study-screen.tsx:814-826, :830-842).
- Review keys: `keydown` on the window (:766-802). They ignore Alt, Ctrl and Meta. Space and Enter are ignored when the target is in `button, a, input, textarea, select`. 1 to 4 grade.
- Session keys: :947-983. `Ctrl+Z` is undo of the review (:963); also u, e, o, Escape. No listener tests `defaultPrevented`.
- The window handlers run after CodeMirror, because the event bubbles.

### Decision

- One facet decides: `EditorState.readOnly`. Each widget of the table reads it when it builds its DOM. `editable` false stays for the content element.
- A shared option builds both. Paste, drop, completion, the check extension and the change commands are not in the extension list when the field is read-only.
- The content element gets `tabindex="-1"`. Without a tab index an element that is not editable takes no focus, so selection keys and `Mod-c` do not reach the field.

```ts
export interface MarkdownEditorOptions {
  host: EditorHost; settings: EditorSettings; view: ViewModeState; access: "edit" | "read";
}
export function isReadOnly(state: EditorState): boolean;
export type ContentMenuItem = MenuItem & { changesText: boolean };   // MenuItem: contracts/host.md
export function contextMenuItems(state: EditorState, items: readonly ContentMenuItem[]): MenuItem[];  // read-only: omits changesText
```

- C, MF/src/study-screen.tsx: the exclusion for Space and Enter also needs `[role="button"]`, because rendered widgets use it (render-pandoc-div-span.ts:397). `Ctrl+Z` must not act when the target is in `.cm-editor` (FR-063: Mod with a key belongs to the field). Plain keys keep their review function when the field has the focus.
- FR-062: the host of Study gives `references.open`, `references.showUses`, `wikilinks.open` and `tags.open` that act only for the shown sides. The hover is the same as in the editor.
- `Escape`: a tooltip or a menu closes first, and the screen reads the key after that. The present order is not checked for shared tooltips.

Files: Z PE/index.ts, PE/access.ts, each widget file above when it moves. C MF/src/editor.tsx, MF/src/editor-host.ts, MF/src/study-screen.tsx.
Tests: C MF/tests/study-keys.py (`keyboard_session` :76-195), study.py, study-preservation.py, study-interface.py (`context_menu_keys` :1049, `image_texts` :1362). Z has none for a read-only state. New Z: test/editor-read-only-widgets.spec.ts with one case for each row above, and one that compares the document before and after each gesture. New C: grade, undo and reveal with the focus in a field; `Ctrl+C`; Shift with arrows; a target on another card; the back text is not in the DOM before reveal.
Risks: a later widget can forget the facet. The one case for each row finds only known widgets. A transaction filter that refuses each user change in a read-only state finds the others, and turns a silent change into a failed test.


## I. Comparison set (FR-090, FR-091)

### Present code

- C links `@dzack/pandoc-editor` with `file:`. The package has no `files` list, so each directory of it is in MF/node_modules/@dzack/pandoc-editor after the private recipe `desktop-dependencies`. A new file is there only after that recipe.
- Z e2e: mocha with Playwright on Electron. e2e/support/electron-app.ts gives `createFixture(prefix, { documentName, documentContents })`, `attach`, `findEditorPage`, `preserveArtifacts`. One file has a bound of 60 s.
- C: Python with Playwright against http://127.0.0.1:1420. The scenario directory is isolated by `desktop-test`. MF/tests/editor.html with editor.tsx shows one `SideEditor` and MF/tests/editor.py drives it (44 lines).
- So one side is TypeScript and one is Python. The form must be data. Code cannot be shared.

### Form

Directory Z/packages/pandoc-editor/comparison:

- `texts/NAME.md`: one source text with one syntax form. Companion files (image, .tikz, .bib, second document) in `texts/NAME/`.
- `cases.json`: the cases. `schema.ts`: the type, and a check that Z runs.

```ts
export interface ComparisonCase {
  id: string;                                  // "links.inline.mod-click"
  contract: { file: "blocks" | "links" | "text-and-tables" | "checks"; section: string; open?: number };
  text: string;                                // file in texts/
  access: "edit" | "read"; mode: "preview" | "raw";
  settings?: Record<string, JsonValue>;        // dotted names of FR-040
  steps: ComparisonStep[];
  expect: ComparisonResult;
  cards?: { requirement: string; expect: ComparisonResult };   // only FR-020 to 064, 080 to 087
}
export type ComparisonStep =
  | { do: "caret"; line: number; column: number }
  | { do: "click" | "mod-click" | "shift-click" | "hover" | "context-menu"; target: ComparisonTarget }
  | { do: "key"; key: string }                 // Playwright key name, "ControlOrMeta" for Mod
  | { do: "type"; text: string }
  | { do: "choose"; item: string };            // menu item by its label
export type ComparisonTarget =
  | { role: string; name: string } | { text: string } | { css: string };
export interface ComparisonResult {
  shows?: ComparisonTarget[]; hides?: ComparisonTarget[];
  tooltip?: string; menu?: string[]; notice?: string;
  source?: string;                             // whole text after the steps
  opened?: string; clipboard?: string;
}
```

- Playwright has the same locators in TypeScript and Python (role with name, text, css). Each app needs one interpreter: Z/e2e/support/comparison.ts, C MF/tests/comparison.py with a pydantic model of the same form.
- A result with `open` names an item that the contract leaves open. Its expected value comes from a run of Z at the reference revision (FR-091).
- `cards` is the only place for a difference, and it must name its requirement. A test refuses a case with another number.
- An image comparison is not part of the form. Light, dark, theme and fonts differ by window; the DOM and the text are the evidence.
- C reads MF/node_modules/@dzack/pandoc-editor/comparison/cases.json. `exports` of the package needs no entry, because Python reads the path. MF/tests/editor.tsx needs the text, the access and the mode as parameters.
- One mocha file and one scenario for each contract file keep the 60 s bound; a case selector gives one case.

Tests that this set can replace or use: Z e2e markdown-rendering, image-context-menu, math-click-to-edit, titled-fenced-divs, wikilinks, chip-link-affordance, cross-reference-hover, citation-tooltip-unknown-key. They stay (FR-005). C editor.py.
Risks: expected values must come from Z at `4080d325f` and not from the moved code, or the comparison proves nothing. The number of cases is not known: the contracts have four files and many gestures. T001 and T002 divide them by contract file.

## K. Checks (FR-083 to FR-087)

### Present code in Z

| Part | Place | Bound to |
| --- | --- | --- |
| Contract of a check | Z/source/common/diagnostics/external-linter.ts (62 lines) | none |
| Adapter to CodeMirror, "This check did not run" | ME/diagnostics/external-linter-adapter.ts:97-139 | `trans`, `reportError` |
| The three plugins | ME/diagnostics/markdown-diagnostic-plugins.ts:35-73 | configuration |
| LanguageTool state, delay 2000 ms, switch-off of a rule | ME/diagnostics/language-tool-state.ts:53-72, :107, :143-168 | `window.ipc` :27 |
| Providers in the window | Z/source/common/diagnostics/providers/language-server.ts (Flowmark and spelling), language-tool.ts: the answers of the application's language server to `textDocument/diagnostic` | the language client of the window |
| Words of a text, finding "Spelling mistake" | providers/spellcheck.ts:69-111 | none, after :58 |
| Gutter without spelling and LanguageTool | ME/editor-extension-sets.ts:322-332 | none |
| Counts, open and close of the panel | ME/statusbar/diagnostics.ts:22-53 | none |
| Suggestions, **Add to dictionary** | ME/context-menu/default-menu.ts:107-123, :153-247 | IPC |
| Diagnostics of the language server | Z/source/workspace-service/language-server/lint-diagnostics.ts; the identifiers in Z/source/common/language-server/diagnostics.ts | the workspace service |
| Client of Flowmark's language server | Z/source/workspace-service/flowmark/index.ts, flowmark-process.ts | Node; `vscode-languageserver-protocol` |
| Flowmark tool Python | Z/source/app/util/flowmark-runtime.ts | Node |
| Flowmark context | Z/source/app/util/flowmark-lint-context.ts | none; the TikZ findings are an argument |
| TikZ findings | Z/source/app/util/tikz-compiler-findings.ts | none; `render` is an argument |
| Settings and result of one lint | Z/source/app/util/document-lint.ts | none |
| Queue, cache of results | Z/source/workspace-service/document-lint/index.ts, lint-run.ts, lint-result-store.ts | Node |
| Client of LanguageTool's HTTP server | Z/source/workspace-service/language-tool/index.ts, http-api.ts, findings.ts, local-server.ts | Node |
| Dictionaries | SP/dictionary/index.ts:30, :409, :512-570 | Nodehun |

- One `flowmark-server --stdio` serves all lints. The text goes to it with `textDocument/didOpen`, and the server asks for the lint context with `workspace/configuration` for the URI of the document. `flowmark-lint` is the command for a terminal, on the same engine.
- One HTTP server of LanguageTool serves all checks of the grammar. It gets the text divided into prose and markup, as the command `flowmark.annotatedText` of Flowmark's server divides it.
- `@codemirror/lint` 6.9.7 drops the results of a run when the document of the view changed after its start (node_modules/@codemirror/lint/dist/index.js:316-320). So an old result never shows on a new text.
- Z joins equal runs (Z/source/workspace-service/shared-run.ts) and ends a run that no request waits for any more. `$/cancelRequest` ends the work in Flowmark's server and its Pandoc process.
- Z updates the Flowmark tool at each start (Z/source/app/util/flowmark-update.ts:27-33).
- One Flowmark run on the largest deck took 2.3 s (spec.md:301).

### Present code in C

- C has no check of this kind. The actions `checks` and `cached-checks` are the checks of an Anki package. They are a different thing, so the new names must differ.
- One Python process for each action. The host waits for its end and cannot stop it (MF/src-tauri/src/lib.rs:212-226; MF/vite.config.ts:299-343). At exit only the Study host is closed (lib.rs:352-361).
- The deck with both present field texts exists already: `editCard` puts both values into the source at each edit (MF/src/App.tsx:1842-1855) with `replaceField` (MF/src/cards.ts:102-110).
- The label line of a field is the group `side-editor-heading` in MF/src/editor.tsx:127-155.
- MF/linux/install.py looks for the commands `uv`, `pandoc`, `trash`, `lualatex`, `pdf2svg` at installation, stops when one is absent, and puts their directories into `PATH` of the launcher.

### Decision 1: where each check runs

| Work | Z | C |
| --- | --- | --- |
| Marks, gutter, tooltip, panel, counts, actions | PE/checks | PE/checks |
| Flowmark context | PE/checks/flowmark | PE/checks/flowmark, in the web view |
| Client of `flowmark-server` | workspace service, as now | new long-lived process `backend.py check-host`, with the `LanguageClient` of `pygls` |
| Client of LanguageTool's server | workspace service, as now | `check-host`, with the same HTTP API |
| Words of a text, spelling findings | PE/checks | PE/checks |
| Correctness of words, suggestions | main process, Nodehun, as now | `check-host`, `chunspell` |

**Context.** All parts except the compile call are pure and move to PE. C builds the context in the web view with the same functions:

| Key of the context | Source in C |
| --- | --- |
| `references` | index of T127, with the live text of the deck |
| `references.bibliographies` | citation files of the deck (T143, T144) |
| `wikilinks` | index of T145 and `zkn.linkFormat` |
| `tex` | `settings` action (T123) also returns the home directory and `TEXINPUTS`; PE has the rule for the two macro sources (now document-lint.ts:87-97) |
| `tex.project_roots` | absent, because a deck has no project |
| `compiler.tikz.diagnostics` | results of the diagram job, below |

**TikZ findings.** `collectTikzCompilerFindings` gets a lookup in place of the compile. The key is deck path, kind, language and source of a figure. A figure with no entry gives no finding, so a check never starts a compile. T132 must return the failed figures with source and compiler log; now `DiagramFailure` has only path and message (MF/backend.py:1180-1217). After a job ends, the Flowmark check becomes stale and runs again.

**Command.** The installer gets `flowmark-server` in its list of commands. The launcher `PATH` then has its directory, and an update of the tool keeps that directory (not checked). The browser build uses the `PATH` of the shell. The command of LanguageTool's server on this computer is the one that Z finds (Z/source/workspace-service/language-tool/local-server.ts). C does not update the tool; Z does. An absent command gives the finding "This check did not run: CAUSE".

Alternatives considered:

- A Tauri shell plugin: the browser build has no such path, and the window has no shell permission now.
- Flowmark as a dependency of the Python environment of C: two versions of Flowmark can then give two results.
- A second context builder in Python: two implementations of one rule (FR-002).

### Decision 2: the dictionary engine

**`chunspell` in `check-host`. Zettlr keeps Nodehun.** Both programs contain Hunspell, and both read the same dictionary files. Each host runs its own checks (FR-083). Zettlr needs no change for this part.

| Library (npm, PyPI, crates.io, GitHub, 2026-12-24) | Engine | Finding |
| --- | --- | --- |
| nodehun 3.0.2, in Z | Hunspell; `config.h` in the package names 1.3.3 | Native Node module. The installed card app has no Node. |
| **chunspell 2.0.5** | Hunspell 1.7.2 | 2026-09-02; wheels for Python 3.12 to 3.15; the module name is `hunspell`. Checked: the module imports under `uvx`. |
| hunspell-wasm 0.3.0 | Hunspell C++ source, compiled | Can serve both apps, but Zettlr then changes its engine, the CSP of the cards must permit its load, and it has one maintainer and no commit since 2024-10. |
| hunspell-asm 4.0.2 | Hunspell C++ source, compiled | Last commit 2023-01, 22 open issues. |
| typo-js 2.0.0, nspell 2.1.5 | own JavaScript | They lack directives that the dictionaries de-DE, nl-NL, fr-FR and uk-UK use (compound positions, `BREAK`, `CIRCUMFIX`, `FULLSTRIP`, `IGNORE`). |
| spylls 0.1.7 | port to Python | Last commit 2024-03. |
| spellbook 0.4.2, spellchecker-wasm 0.4.0 | not Hunspell | No path for the browser build; no affix rules. |

Limit: the two Hunspell versions differ. The comparison set (T055) has the word cases of contracts/checks.md, and both apps must agree on them. Agreement on every word of nine languages is not claimed.

**Dictionary files.** `desktop/src-tauri/tauri.conf.json` packs Z/static/dict (23 MB) as a resource from the sibling checkout that the card app builds with. So the card app does not need an installed Zettlr. The search order is that of Z (Z/source/common/util/enum-dict-files.ts:35-65): first `dict` in the XDG configuration directory of the fork, then the packed directories; `TAG/TAG.aff`, then `TAG/index.aff`. `selectedDicts` holds directory names. When one selected dictionary is absent, each word is correct and the log has the cause, as in Z (SP/dictionary/index.ts:403-409, :512-516).

**User dictionary.** `user.dic` in the same configuration directory, one word on a line, read only. `check-host` reads it at its start (FR-043). No file means the one default word of Z (:82). A new word from Z holds from the next start of the card app.

### Decision 3: the checked text and positions

- One function makes the deck text and the range of each field. It uses the code of `editCard` and does not parse the deck again. So a field text that breaks the deck is still checked at the right place.
- The three checks get the same deck text. `run` of the host gets the text of its field and puts it into the deck with the newest text of the other field.
- One run serves both fields.
- Position in the field = position in the deck - `contentFrom`.

| Finding | Result |
| --- | --- |
| Starts in the field | Shows. The end is cut at the end of the field. |
| Starts outside both fields | Does not show on a card (FR-084). |
| Its replacement leaves the field | Shows without the replacement. |
| The check did not run | Shows at the start of both fields. |

- A change in Front can change a finding in Back, for example a double label. So `onStale` fires for the other field. Its run joins the present run, because the deck text is equal.
- The language of LanguageTool is `lang` of the front matter of the deck. `languageToolState` reads it from the editor text now (:53-72); a field has no front matter.
- Offsets of LanguageTool's HTTP API and positions of Flowmark's server (UTF-16, the default of the protocol) and offsets of CodeMirror count the same units.

### Decision 4: runs and exit

`check-host` is a long-lived process of the form of `tikz-edit-host` (T137): one JSON line for each request, one JSON line for each result, in any order. Rust and Vite use the event path of T138. The checks then take no slot of `foreground` or `background`, so they cannot delay a save.

- `check-host` starts `flowmark-server` and LanguageTool's server with their first check and keeps them, as in Z.
- Requests with an equal text and an equal configuration share one run, as in Z (Z/source/workspace-service/shared-run.ts). This also serves the two fields of a card with one run.
- A request of the web view that a newer text replaces is cancelled with the message `cancel`. A run that no request waits for ends, as in Z: `$/cancelRequest` to Flowmark's server, the end of the HTTP request to LanguageTool.
- The time limits are those of the fork: the setting `editor.lint.flowmark.timeoutMs`, and the limit of its LanguageTool check (`CHECK_LIMIT_MS` in Z/source/workspace-service/language-tool/http-api.ts).
- End of a process: SIGTERM to the group, then SIGKILL, as in Z.
- End of the app: Rust closes the input (`RunEvent::Exit`), Vite closes it with its server. The host ends its groups and exits.
- Alternative: one normal action for each run. It needs a stop of a process in Rust and in Vite, and it starts the full backend for each pause in typing.

LanguageTool: the host reads user name and API key from the settings file itself. They do not go to the web view, and they go only to languagetool.org, as in Z. `check-host` removes the action that switches a rule off.

**Failure of LanguageTool.** The label line of the field shows its cause (FR-085).

### Decision 5: the host group `checks`

```ts
// PE/host.ts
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

// PE/checks
export function checkExtensions(checks: ChecksService): Extension;
export function countDiagnostics(state: EditorState): DiagnosticCounts;
export function toggleLintPanel(view: EditorView): boolean;
export function spellingFindings(
  text: string, correct: (words: readonly string[]) => Promise<boolean[]>,
): Promise<ExternalDiagnostic[]>;

// PE/checks/flowmark
export function flowmarkContext(source: FlowmarkContextSource): FlowmarkContext;
/** The diagnostics of Flowmark's language server on the text. */
export function flowmarkFindings(text: string, diagnostics: readonly Diagnostic[]): ExternalDiagnostic[];
export function tikzCompilerFindings(
  text: string, outcome: (figure: TikzFigure) => TikzRenderResult | null,
): TikzCompilerFinding[];

// MF/src/checks/deck-text.ts
export interface FieldPlace { from: number; to: number }
export interface CheckedDeck { text: string; front: FieldPlace; back: FieldPlace }
export function checkedDeck(source: string, card: CardRange, values: Record<Side, string>): CheckedDeck;
export function fieldFindings(findings: readonly ExternalDiagnostic[], place: FieldPlace): ExternalDiagnostic[];
```

- `null` for the last two members means that the action does not show (FR-086). Z gives both. C gives neither.
- The members of `IgnoredRule` are those of the action in Z/source/workspace-service/language-tool/findings.ts.
- Study has no check extension, because `access` is `read` (T019).

```python
class WordsCheck(BaseModel):
    action: Literal["words"]
    id: str
    words: list[str]

class Suggest(BaseModel):
    action: Literal["suggest"]
    id: str
    word: str

class FlowmarkRun(BaseModel):
    action: Literal["flowmark"]
    id: str
    path: str
    text: str
    context: JsonValue
    timeout_ms: int

class LanguageToolRun(BaseModel):
    action: Literal["language-tool"]
    id: str
    text: str
    language: str

class CheckDone(BaseModel):
    type: Literal["done"] = "done"
    id: str
    output: str

class CheckFailed(BaseModel):
    type: Literal["failed"] = "failed"
    id: str
    kind: Literal["absent", "error", "timeout"]
    cause: str
```

`output` is the text of the tool, or the JSON list of answers for `words` and `suggest`. PE checks its form, so there is one validator. The replacement words of `editor.autoCorrect.replacements` count as correct, as in Z.

### Counts in a field

The label line shows one button for each severity with a finding, with the icons and order of ME/statusbar/diagnostics.ts:69-86. A click calls `toggleLintPanel` of that field. The panel is inside the field. No finding gives no button.

### Files that change

- Z: PE/checks/* (new), PE/host.ts, packages/pandoc-editor/package.json (`@codemirror/lint` is absent there); ME/diagnostics/*, ME/statusbar/diagnostics.ts, ME/editor-extension-sets.ts, ME/context-menu/default-menu.ts; Z/source/common/diagnostics/*; Z/source/app/util/flowmark-lint-context.ts, tikz-compiler-findings.ts, document-lint.ts; Z/source/workspace-service/document-lint/index.ts, Z/source/workspace-service/language-server/lint-diagnostics.ts.
- C: MF/check_host.py (new, with `resources` in tauri.conf.json), MF/backend.py, MF/src/checks/* (new), MF/src/bridge.ts, MF/src/editor-host.ts, MF/src/editor.tsx, MF/src/App.tsx, MF/src-tauri/src/lib.rs, tauri.conf.json (resources), MF/vite.config.ts, MF/linux/install.py, C/docs/desktop-dependency-survey.md (engine decision).
- Consumers in Z: MainStatusbar.vue:90-129 (counts, LanguageTool state), MainEditor.vue (host group).

### Tests

| Repository | Existing, must stay green |
| --- | --- |
| Z | external-linter-adapter ("marks the document with one error that carries the cause", "runs the check again on the same text when the author asks"), language-tool, markdown-diagnostic-plugin-registry, flowmark-server, document-lint ("positions a diagnostic on a later line by offset and by line and column", "carries a Flowmark fix to the source range it replaces"), document-lint-cache, document-lint-failure, document-lint-idle-gate, tikz-compile-lint-raw-block, wikilink-reading; e2e lint-failure, reference-diagnostics, user-dictionary-write-refused |
| C | installation.py, boundaries.py, native.py, the scenario `missing-pandoc` |

| New test | Cases |
| --- | --- |
| Z packages/pandoc-editor/test/checks.spec.ts | A figure with no result gives no finding; `null` members give no action; a stale signal runs the check again |
| C MF/tests/checks-host.py (`just test-host`) | With the real `flowmark-server`: result, two equal requests with one run, a cancelled run leaves no Pandoc process, a run beyond `timeout_ms` of its request, an absent command, end of input leaves no process. With the packed dictionaries: known, unknown and compound words, an absent dictionary, user and autocorrect words, suggestions. |
| C MF/tests/checks.test.ts | Positions in Front and Back, a finding across the end, a finding outside, a replacement that leaves the field |
| C scenario `checks` | Unsaved finding; double label over both fields; counts open and close the panel; spelling with suggestions and no **Add to dictionary**; LanguageTool against a local server; failed figure before and after the job; no mark in Study; user dictionary has the same bytes after the run |
| C MF/tests/native.py, one case | Spelling in the installed window; no check process after exit (`wait_for_app`, MF/tests/app_processes.py) |

### Risks

- The web view builds the context for the full deck at each run. The time for the largest deck is not measured; T154 measures it.
- A run on the largest deck takes 2.3 s. Marks of the last text stay until then, as in Z.
- LanguageTool with a web service receives the full deck, not only the card. Z also sends the full document.
- The command `languagetool` is not installed on this machine. A test of the local LanguageTool command is not possible here; the test uses a local server.
- The installed app gets 23 MB more.
- If the CI image of C has `flowmark-lint` is not checked. The installer now stops without it.
