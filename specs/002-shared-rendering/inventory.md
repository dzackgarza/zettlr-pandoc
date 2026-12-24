# Inventory: what moves into the shared editor

Read at `4080d325f`. Short forms are those of [research.md](research.md). A line number names the place at that revision. Task numbers are those of [plan.md](plan.md).

## 1. Files

### 1.1 Files of the editor directory that move

| File | Content, and what changes at the cut |
| --- | --- |
| `ME/code-folding/markdown.ts:51` | Fold service. `codeFolding()` and `foldGutter()` (editor-extension-sets.ts:224-225) move with it for Markdown. |
| `ME/context-menu/citation-menu.ts:36` | Menu of a citation. `window.getCitationCallback` :43 becomes awaited `citations.render`; :83-88 becomes `citations.openAttachment`. |
| `ME/context-menu/equation-menu.ts:31` | Menu of an equation. |
| `ME/context-menu/link-image-menu.ts:85` | Menu of a link or image. IPC :152-154, :162, :171 become `images.copy`, `images.open`, `images.reveal`. |
| `ME/context-menu/reference-label-item.ts:34` | Label item in the menus of rendered content. |
| `ME/plugins/click-listeners.ts:31` | Mod-click and follow-link. The two facets `tagOpener` :31 and `wikilinkOpener` become `tags.open` and `wikilinks.open`. |
| `ME/plugins/collaboration-controls.ts:72` | Block, panel and thread positions. The host mounts its own component through `MountCollaborationControl` (:81-84). |
| `ME/plugins/create-reference-label.ts:42` | Label proposal and insertion. The effect :91, dispatched at :508, becomes `references.createLabel`; the dialog stays in the host. |
| `ME/plugins/distraction-free.ts:55` | Muted lines (:43-60). The full-screen layout is in MainEditor.vue:2073-2170 and stays. |
| `ME/plugins/footnote-background.ts:76` | Footnote background. |
| `ME/plugins/footnote-gutter.ts:45` | Footnote gutter. |
| `ME/plugins/highlight-ranges.ts:21` | Highlight of ranges (composed at editor-extension-sets.ts:263). The host dispatches the effect (index.ts:101). |
| `ME/plugins/highlight-whitespace.ts:153` | Visible whitespace. `CodeEditor.vue:59-60` imports it from the package. |
| `ME/plugins/line-numbers.ts:58` | Line numbers. |
| `ME/plugins/link-modifier.ts:24` | Link affordance while Mod is down. |
| `ME/plugins/readability.ts:308` | Readability colours. |
| `ME/plugins/reference-search-effect.ts:35` | Its only purpose is the message to the host overlay. `references.showUses` replaces it and the file is deleted. The type `ReferenceSearchRequest` :35 goes to the overlay of the application, which has two more modes. |
| `ME/plugins/review-chunks.ts:56` | Review chunk decorations. The suggestions stay a feed of the host. |
| `ME/plugins/tag-classes.ts:90` | Tag classes. |
| `ME/plugins/text-annotations.ts:50` | Annotation marks and chips. The chip click :373 calls the handler of the feed. |
| `ME/plugins/toc-field.ts:158` | Table of contents field. Used by the sidebar, autocomplete and heading links. |
| `ME/plugins/typewriter.ts:122` | Typewriter mode. |
| `ME/plugins/wikilink-resolutions-field.ts:22` | Resolution of each wikilink target. |
| `ME/plugins/workspace-references-field.ts:55` | Reference data and presentation (:55-192). |
| `ME/renderers/index.ts:112` | Composition and preview/raw switch (renderCompartment :34, configureRenderers :53-78, modeSwitcher :84-103). It becomes the inside of `markdownEditor()`; the option `renderers` goes. |
| `ME/renderers/render-citations.ts:46` | Citation widget, render cache and data revision (:38-140, :285-312). IPC :56-59, :113 and the synchronous call :249 become `citations`. |
| `ME/renderers/render-iframes.ts:142` | Placeholder with the two buttons and the frame. The allow-list read and write (:82-84, :106) become `frames`. |
| `ME/renderers/render-images.ts:316` | Image widget, caption edit, size, `.tikz` images (:83-169, :245-314). Open action :176-192 becomes `images.open`; URL resolution :26-28 becomes `images.source`. |
| `ME/renderers/render-mermaid.ts:162` | Diagram widget. Dark mode is read from the rendering configuration of the view in place of `window.config` (:36-45). |
| `ME/renderers/render-pandoc-attributes.ts:107` | Attribute block decoration. |
| `ME/renderers/render-pandoc-div-span.ts:649` | Fenced div and span widgets. Equation in a title (:204) goes through `math`. |
| `ME/renderers/render-reference-chips.ts:273` | Reference chips. |
| `ME/renderers/render-reference-definitions.ts:140` | Definition badges. The badge click (:263) calls `references.showUses` in place of an effect that a host can miss. |
| `ME/renderers/render-tikz.ts:409` | TikZ figure, error box, actions, extraction (:95-409). IPC :324 becomes `tikz.extract`; toast :356 becomes `notify`. |
| `ME/renderers/render-wikilinks.ts:151` | Wikilink chips. |
| `ME/renderers/render-yaml-frontmatter.ts:391` | Front-matter card with its nested editor. |
| `ME/table-editor/commands/columns.ts:40` | Column commands. |
| `ME/table-editor/commands/rows.ts:36` | Row commands. |
| `ME/table-editor/commands/tables.ts:35` | Alignment, clear, delete. |
| `ME/table-editor/commands/util.ts:28` | Cell offsets. |
| `ME/table-editor/index.ts:64` | Table decorations and theme (:64-186). |
| `ME/table-editor/util/anchor-callbacks.ts:24` | Anchor clicks in a cell. No outside import. |
| `ME/table-editor/util/data-exchange.ts:25` | Transaction exchange between the document and the cell editor. No outside import. |
| `ME/table-editor/widget-dom.ts:14` | DOM of the widget. The two SVG imports (:5-6) become strings in a package `.ts` file, because the file import depends on a webpack rule. |
| `ME/table-editor/widget.ts:111` | Table widget and cell content (:111-455). |
| `ME/tikz-block.ts:37` | Recognition of raw and fenced TikZ blocks. The autocomplete files that stay import it from the package. |
| `ME/tikz-display-size.ts:24` | Display size of a figure. No outside import. |
| `ME/tikz-edit-client.ts:31` | Session with the visual editor. IPC :62, :135, :147 become `tikz.openEditor`, `tikz.onEditEvent`, `tikz.closeEditor`. |
| `ME/tikz-edit-sessions.ts:21` | Range of the open sessions in the document. |
| `ME/tikz-render-client.ts:7` | Memo of the requests in progress. IPC :19 becomes `tikz.render`. |
| `ME/tooltips/citations.ts:133` | Bibliography tooltip. IPC :48 becomes `citations.bibliography`. |
| `ME/tooltips/close-hover-outside-editor.ts:33` | Closes a hover when the pointer leaves the editor. No outside import. |
| `ME/tooltips/file-preview.ts:219` | Wikilink preview. IPC :62, :167, :190 become `wikilinks.preview` and `wikilinks.open`; `system.avoidNewTabs` :187 becomes `wikilinks.offersNewTab`. |
| `ME/tooltips/footnotes.ts:137` | Footnote tooltip. |
| `ME/tooltips/hyperlinks.ts:37` | Link tooltip. IPC :91-92 becomes `links.preview`. |
| `ME/tooltips/index.ts:1` | Barrel of the tooltips. The package composition replaces it; the file is deleted. |
| `ME/tooltips/link-gesture.ts:9` | Gesture line of a tooltip. |
| `ME/tooltips/references.ts:79` | Reference tooltip. |
| `ME/util/document-text.ts:21` | Document text cache used by the table widget (widget.ts:33). `util/word-count.ts:24` imports it from the package. |
| `ME/util/links.ts:31` | Link removal and reference lookup. |
| `ME/util/node-in-selection.ts:30` | Node lookup. `commands/lists.ts:24`, `commands/markdown.ts:25` and `commands/autocorrect.ts:23` import it from the package. |
| `ME/util/reference-preview.ts:16` | HTML preview of a definition. `autocomplete/at-symbols.ts:68` calls it, and T066 moves that file into the package. `ReferenceSearchView.vue:150` imports it from the package. |
| `ME/table-editor/icons/arrows.svg`, `plus.svg` | Strings in the package. The rule at webpack.rules.js:5-8 and :59-64 goes. |

### 1.2 Files that split

| File | Cut |
| --- | --- |
| `ME/keymaps/table-editor.ts:53` | Moves. `zettlrKeymap(...)` :147 becomes `tables.cellBindings`; the shortcuts come from the settings. |
| `ME/plugins/default-context-menu.ts:29` | Moves. Cut: `resolveAnnotateSelectionMenuItem` :60 comes through `menus.textItems`. |
| `ME/table-editor/context-menu.ts:33` | Moves, with the text items :43-56, whose definitions are in the package after T050. |
| `ME/table-editor/subview.ts:196` | Moves: cell editor, hidden spans, boundary filter (:196-350). Cut: `getMainEditorThemes` (:285) is replaced by the theme of the rendering configuration, and `cfg.shortcuts` (:299) by the settings. |
| `ME/util/configuration.ts:30` | Moves: the keys that a moved renderer reads, as the rendering configuration (values in data-model.md, section 2). Cut: `EditorConfiguration` :37-92 keeps the host keys and extends the package type; `mathHost` and `previewConfig` provision :193-194 goes. |
| `ME/util/open-markdown-link.ts:52` | Moves: jump to a heading of the document (:53-61). Cut: the rest (:63-94) is the implementation of `links.open` in Zettlr. |
| `ME/util/reference-navigation.ts:51` | Moves: intent resolution and the jump in the same document (:51-128, :300-328). Cut: the IPC :335-347 is `references.open`; `navigatePaneHistory` :363-382 stays (keymaps/default.ts:168, App.vue:215). |

### 1.3 Commands, menus, keys and checks that move

| File in ME | Task | Content |
| --- | --- | --- |
| commands/markdown.ts, lists.ts, footnotes.ts | T050 | Commands that the text menu and the card keys run (FR-081, FR-040). |
| commands/editor-commands.ts:71 | T050 | Splits: the commands of the package move; the application adds its own. |
| commands/transforms/* (16 files, with support/delimit.ts) | T053 | The menu **Transform** (FR-081). |
| context-menu/default-menu.ts:43, menu-accelerator.ts (all but `editorMenuAccelerator`) | T050 | Text menu and its items. Source for the labels: Z/source/common/commands/editing-menu-items.ts, which moves with them; Z/source/common/commands/command-registry.ts keeps the Preferences data and imports the defaults of the package. |
| context-menu/transform-items.ts:36 | T053 | Items of **Transform**. |
| keymaps/shortcuts.ts:25 (`getCustomShortcut`) | T066 | The shortcut that the settings give for a command, with the names and the default keys of `autocomplete-invoke` and `autocomplete-accept` (Z/source/common/commands/command-registry.ts:76-91). |
| context-menu/menu-accelerator.ts:41 (`editorMenuAccelerator`) | T053 | Accelerator of a command: the names and the default keys of the other commands that the package shows. `cmShortcutToElectron` of Z/source/common/util/shortcuts.ts moves with them. Z/source/common/commands/command-registry.ts imports the names and the default keys from the package. |
| util/copy-paste-cut.ts:30 | T050 (paste without style), T053 (copy as HTML) | Clipboard commands. Citations come from `citations.render`. |
| autocomplete/at-symbols.ts:178 | T066 | The options for the labels of references, with the panel that shows the rendered definition (:113-130). ME keeps the append to a Project (:203-239) and the button **Pandoc quick reference…** in the host file. |
| autocomplete/completion-presentation.ts:130 | T066 | Icon, source column and panel of an option. The sources that stay import them from the package. |
| keymaps/index.ts:55, default.ts:178 | T050 | The bindings of the commands of the package, with the user shortcuts of the settings. The bindings of the completion list come with T066. The application keeps a list of its own bindings (search, panes, quick TeX) and gives them before and after the list of the package, so the present order stays. |
| diagnostics/* (3 files), statusbar/diagnostics.ts:22 | T044 | Presentation of the checks (FR-083). |
| plugins/reference-key-edit-prompt.ts:47 | T040 | Rename offer (FR-026); the dialog stays in the host. |
| renderers/readability.ts:20 | T016 | Becomes PE/view-mode.ts. |

### 1.4 Files that stay

| File in ME | Reason |
| --- | --- |
| autocomplete/*, except at-symbols.ts and completion-presentation.ts | The other sources of the completion. The package composes the list (T066), and these files give it their sources. The options and the panels show plain text and render no source (completion-presentation.ts:130-181 writes each part as text). |
| commands/autocorrect.ts:41 | Text command that changes the source. |
| commands/format-document-ipc.ts:34 | Electron IPC of the formatter. |
| commands/format-document.ts:29 | Text command that changes the source. |
| commands/move-section.ts:28 | Text command that changes the source. |
| editor-extension-sets.ts:114 | Composition of the application: input mode, snippets, linting, paste, authority. It calls `markdownEditor`. TeX, YAML and JSON sets (:403-455) stay. |
| index.ts:155 | Host class: document authority, IPC, data feeds, window commands. |
| plugins/annotate-selection.ts:50 | Command that starts an annotation in the application. |
| plugins/editor-metadata.ts:27 | Window and pane identity. |
| plugins/format-document-effect.ts:24 | Message to the application window. |
| plugins/md-paste-drop-handlers.ts:36 | File import on paste and drop. |
| plugins/pandoc-quick-help-effect.ts:30 | Message to the application window. |
| plugins/project-info-field.ts:20 | Project data for the status bar (MainStatusbar.vue:221). |
| plugins/remote-doc.ts:36 | Document authority and saving. |
| plugins/statistics-fields.ts:33 | Counts for the status bar. |
| plugins/vim-mode.ts:133 | Input mode. |
| quicktex.ts:6 | Text expansion. |
| statusbar/index.ts:26 | Status bar of the application window (used by MainEditor and CodeEditor.vue:49). |
| statusbar/info-fields.ts:31 | Status bar of the application window (used by MainEditor and CodeEditor.vue:49). |
| util/ipc-api.ts:78 | Electron IPC. |
| util/is-math-position.ts:20 | Used only by autocomplete files (snippets.ts:27, tex-constructions.ts:17, prose-dictionary.ts:16, tex-commands.ts:22). |
| util/reference-search.ts:48 | Search data of the application overlay (ReferenceSearchView.vue:155). |
| util/save-buffer.ts:47 | Saving. |
| util/save-clipboard-image.ts:33 | File import. |
| util/when-authority-synced.ts:47 | Document authority. |
| util/word-count.ts:26 | Counts for the status bar. |

### 1.5 Extensions composed in ME/editor-extension-sets.ts

| Line | Extension | Decision |
| --- | --- | --- |
| 144-170 | `getMainEditorThemes()` | Moves. The package selects the theme from `theme`, `darkMode` and `darkModeEditor`. |
| 210 | cursor scroll margin | Stays: editing. |
| 213, 215 | input mode, `zettlrKeymap` | Input mode stays. The bindings of the package commands move (T050). |
| 216-222 | dark mode | Moves with the themes. |
| 224, 225 | `codeFolding`, `foldGutter` | Moves for Markdown. The code sets at 403-455 keep their own call. |
| 227-241 | history, selection drawing, drop cursor, search, indent, brackets | Stays: editing. Line wrapping (240) is already in PE/index.ts:70. |
| 231 | `highlightWhitespace` | Moves. |
| 245 | `configField.init` | Splits: the package field and the host field. |
| 249-250 | snippets, quickTex | Stays: text input. |
| 254, 257-262 | update listener, document authority | Stays: persistence. |
| 263 | `highlightRanges` | Moves. |
| 318-332, 350 | diagnostics and lint gutter | Moves (T044). |
| 339 | paste and drop | Stays: file import. |
| 342-346 | `markdownEditor({ …, renderers })` | Becomes `markdownEditor({ host, settings, view, access, language })`. |
| 347 | TeX knowledge | Stays: text input. |
| 377 | autocomplete | The package composes the list (T066). The sources that stay come through `completion.sources`. |
| 349 | line numbers | Moves. |
| 351 | `headingGutter` | Already in the package. The composition of the package adds it. |
| 353-354, 358 | counts, project info | Stays: status bar. |
| 355, 356, 378 | typewriter, distraction-free, readability | Moves. |
| 357 | `tocField` | Moves. |
| 362, 365 | workspace references, wikilink resolutions | Moves. The data come through `documents`. |
| 366, 367 | wikilink and tag openers | Facets go; `wikilinks.open` and `tags.open` replace them. |
| 369 | `tikzEditSessions` | Moves. |
| 372-375 | reference key prompt | Moves (T040); `references.renameKey` starts the dialog of the host. |
| 376 | `markdownFolding` | Moves. It stays in front of the footnote gutter. |
| 379, 380, 387 | footnote hover, gutter, background | Moves. |
| 381 | text annotations | Moves. |
| 382-386 | link, file, citation and reference tooltips, hover closing | Moves. |
| 388 | context menu | Moves (T050). |
| 389 | tag classes | Moves. |
| 390 | DOM event handlers | The click listeners (ME/index.ts:513) move. The parameter stays for the other handlers of the host. |

### 1.6 Extensions composed in ME/index.ts

| Line | Extension | Decision |
| --- | --- | --- |
| 22 | import of `editor.css` | Stays: each host loads the CSS of the package. |
| 440-520 | effect-to-event relay | Rendering messages (459, 466, 473, 507-512) become service calls. Quick help, format and reload (481-497) stay. |
| 546-556 | review and collaboration compartments | Moves into the package composition. |
| 565-572 | `setCollaborationControls(mount)` | Stays as a call of the class into the package feed. |
| 654, 903 | `configUpdateEffect` | Dispatches the effect of each field. |
| 1142-1174 | references, citation data, wikilinks | Stays as data feed. It publishes through `documents` and `citations.onChanged`. |
| 1176-1290 | review session and annotations | Stays as data feed. |

Layout of the application window (Z/source/win-main/MainEditor.vue:2073-2170) stays. The tooltip and gutter CSS is already in PE/editor.css; the themes of the widgets are `baseTheme` calls in the files that move.

## 2. Dependencies

### 2.1 Imports of the moved files from outside the package

"Service" means that the module stays and the named member of [host.md](contracts/host.md) replaces the import. Call sites are below ME, without `.ts`.

| Module | Decision | Detail | Call sites |
| --- | --- | --- | --- |
| `@dzack/tikz-render/source-block` | moves | To PE/tikz/source-block.ts. tikz-render cannot be a dependency through the `file:` link of the cards, because it needs the workspace package `@dzack/external-process`. | renderers/render-tikz:15, tikz-block:30 |
| `@dzack/tikz-render/tikz-render` | moves | Types only. The module imports Node, so the request and result types move to PE/tikz/types.ts and tikz-render imports them. | renderers/render-tikz:16, tikz-render-client:3 |
| `source/app/service-providers/commands/file-find-and-return-meta-data` | moves | Type of the answer moves to PE/host.ts; the command imports it. | tooltips/file-preview:25 |
| `source/app/service-providers/commands/tikz-edit` | moves | Types `TikzEditOutcome`, `TikzEditEvent` (tikz-edit.ts:13-24) move to PE/tikz/types.ts; the command and PE/host.ts import them. | tikz-edit-client:21 |
| `source/app/service-providers/config/get-config-template` | moves | Only the type of the readability key is used. The package declares it. | util/configuration:25 |
| `source/common/modules/markdown-utils` | moves | `index.ts`, `markdown-ast/*`, `markdown-to-html.ts` move. `plain-link-highlighter.ts` stays, because only CodeEditor-type hosts use it. `mathJaxToHTML` (markdown-to-html.ts:24) becomes an option, and `onCitation` (:74) returns a promise. | tooltips/footnotes:19, plugins/readability:24 |
| `source/common/modules/markdown-utils/markdown-ast` | moves | `index.ts`, `markdown-ast/*`, `markdown-to-html.ts` move. `plain-link-highlighter.ts` stays, because only CodeEditor-type hosts use it. `mathJaxToHTML` (markdown-to-html.ts:24) becomes an option, and `onCitation` (:74) returns a promise. | table-editor/widget:27, table-editor/commands/util:20 |
| `source/common/modules/markdown-utils/markdown-ast/parse-table-node` | moves | `index.ts`, `markdown-ast/*`, `markdown-to-html.ts` move. `plain-link-highlighter.ts` stays, because only CodeEditor-type hosts use it. `mathJaxToHTML` (markdown-to-html.ts:24) becomes an option, and `onCitation` (:74) returns a promise. | table-editor/widget:28, table-editor/commands/util:21 |
| `source/common/modules/markdown-utils/markdown-to-html` | moves | `index.ts`, `markdown-ast/*`, `markdown-to-html.ts` move. `plain-link-highlighter.ts` stays, because only CodeEditor-type hosts use it. `mathJaxToHTML` (markdown-to-html.ts:24) becomes an option, and `onCitation` (:74) returns a promise. | table-editor/widget:29, tooltips/file-preview:19, util/reference-preview:1 |
| `source/common/pandoc-util/extract-references` | moves | Pure logic. | plugins/create-reference-label:30 |
| `source/common/pandoc-util/pandoc-div-model` | moves | Pure logic. | renderers/render-pandoc-div-span:54 |
| `source/common/pandoc-util/parse-pandoc-attributes` | moves | Pure logic. | renderers/render-images:14, renderers/render-pandoc-attributes:39, renderers/render-pandoc-div-span:55, renderers/render-tikz:6, plugins/toc-field:19 |
| `source/common/pandoc-util/project-reference-status` | moves | `applyAppendPlan` (:227) stays, because it changes `ProjectSettings` of the application. The rest moves with `innermostRoot` and `isInsideRoot` (renderer-path-polyfill.ts:30-63). | tooltips/references:55 |
| `source/common/pandoc-util/reference-numbering` | moves | Pure logic. | plugins/workspace-references-field:41 |
| `source/common/util/annotation-anchors` | moves | Pure logic. | plugins/text-annotations:46 |
| `source/common/util/css-safe-string` | moves | Pure logic. | plugins/tag-classes:29 |
| `source/common/util/pandoc-quick-reference` | moves | The data and predicates (:15-188, :280-307) move. The help topics that read `commandRegistry` (:197-279) stay. | renderers/render-citations:19, plugins/create-reference-label:31 |
| `source/common/util/raw-latex-block` | moves | Pure logic. | tikz-block:20 |
| `source/common/util/review-suggestion-anchors` | moves | Pure logic. | plugins/review-chunks:48 |
| `source/common/util/sanitize-html` | moves | Pure logic. | renderers/render-citations:20, renderers/render-mermaid:19, renderers/render-tikz:8, table-editor/widget:21, table-editor/widget-dom:2, tooltips/citations:24, tooltips/file-preview:22, tooltips/footnotes:23, util/reference-preview:6 |
| `source/common/util/shorten-url-visually` | moves | Pure logic. | tooltips/hyperlinks:21, context-menu/link-image-menu:23 |
| `source/common/util/tikz-source-blocks` | moves | Pure logic. | renderers/render-tikz:10, tikz-block:25 |
| `source/common/util/unrendered-preview` | moves | `trans` (:15) becomes an argument. | tooltips/file-preview:23, tooltips/footnotes:24, util/reference-preview:7 |
| `source/common/util/wikilink-resolution` | moves | The whole file moves (T004): the types, `fragmentHeadingIndex` and `WikilinkIndex`. Its path functions come from `path-browserify` in place of Node `path` (:18). `hasMarkdownExt` (source/common/util/file-extention-checks) moves with it. | plugins/wikilink-resolutions-field:19 |
| `source/common/util/wikilink-target` | moves | Pure logic. | renderers/render-wikilinks:23, tooltips/file-preview:24 |
| `source/types/common/annotation-domain` | moves | Type module. | plugins/text-annotations:47 |
| `source/types/common/citeproc` | moves | `CitationDatabase`, `CITEPROC_MAIN_DB`. | renderers/render-citations:21, renderers/render-citations:22, util/configuration:21, util/configuration:22, table-editor/widget:26, tooltips/citations:29, tooltips/citations:30, context-menu/citation-menu:23 |
| `source/types/common/references` | moves | Type module with its two family functions. | renderers/render-citations:23, renderers/render-reference-chips:64, renderers/render-reference-definitions:80, tooltips/citations:25, tooltips/references:60, plugins/create-reference-label:32, plugins/workspace-references-field:47, util/reference-preview:8, util/reference-navigation:40 |
| `source/types/common/review-diff` | moves | Type module. | plugins/review-chunks:49, plugins/collaboration-controls:59 |
| `process.platform` | service | `ui.platform` | renderers/render-images:184, renderers/render-reference-chips:161, renderers/render-reference-chips:162, renderers/render-wikilinks:69, renderers/render-wikilinks:70, plugins/click-listeners:129, plugins/click-listeners:130, plugins/link-modifier:25, plugins/link-modifier:29, context-menu/citation-menu:80, context-menu/link-image-menu:167 |
| `source/app/service-providers/commands/force-open` | service | `wikilinks.open`. The IPC type stays. | tooltips/file-preview:26 |
| `source/common/commands/editing-menu-items` | moves | With the text menu (T050). | table-editor/context-menu:2 |
| `source/common/i18n-renderer` | service | `ui.translate` | renderers/render-images:4, renderers/render-mermaid:17, tikz-edit-client:18, tooltips/file-preview:18, tooltips/footnotes:18, tooltips/hyperlinks:17, tooltips/references:51, tooltips/link-gesture:6, plugins/footnote-gutter:20, context-menu/equation-menu:16, context-menu/link-image-menu:17, context-menu/reference-label-item:18, table-editor/context-menu:3, util/reference-navigation:32, tooltips/citations:28, context-menu/citation-menu:22 |
| `source/common/modules/window-register/application-menu-helper` | service | Function `showPopupMenu` (application-menu-helper.ts:150) becomes `menus.show`. The item types (:22-54) move to PE/host.ts. | context-menu/citation-menu:18, context-menu/equation-menu:19, context-menu/link-image-menu:20, context-menu/reference-label-item:19, plugins/default-context-menu:19, table-editor/context-menu:4 |
| `source/common/util/document-citation-database` | service | `citations.documentDatabase` | tooltips/file-preview:27, util/reference-preview:2 |
| `source/common/util/error-reporting` | service | `ui.reportError` | renderers/render-citations:18, renderers/render-images:5, renderers/render-mermaid:18, renderers/render-tikz:7, tikz-edit-client:19, table-editor/widget:20, tooltips/citations:23, tooltips/file-preview:20, tooltips/footnotes:20, tooltips/hyperlinks:18, context-menu/citation-menu:19, context-menu/equation-menu:20, context-menu/link-image-menu:21, util/links:21, util/reference-preview:3, plugins/default-context-menu:20, util/open-markdown-link:18, util/reference-navigation:33, renderers/render-pandoc-div-span:56 |
| `source/common/util/format-date` | service | `ui.formatDate`. The module uses luxon and `trans` (format-date.ts:14-15). | tooltips/file-preview:21 |
| `source/common/util/image-source-uri` | service | `images.htmlSource` | renderers/render-images:6, tooltips/footnotes:21, util/reference-preview:4, tooltips/file-preview:28 |
| `source/common/util/main-window-id` | service | Stays. The body of `links.open` uses it in the application. | util/open-markdown-link:19 |
| `source/common/util/make-valid-uri` | service | `links.describe`, `images.source` | tooltips/hyperlinks:19, util/open-markdown-link:20, context-menu/link-image-menu:25 |
| `source/common/util/mathtex-to-html` | service | `math`. Each application loads its own MathJax runtime. | renderers/render-pandoc-div-span:57, util/configuration:20 |
| `source/common/util/renderer-path-polyfill` | service | Each use computes a base directory. The services receive the document path in its place. | renderers/render-images:7, tooltips/footnotes:22, tooltips/hyperlinks:20, util/reference-preview:5, util/open-markdown-link:21, tooltips/file-preview:29, context-menu/link-image-menu:26 |
| `source/common/util/reveal-in-file-browser` | service | `images.reveal` | context-menu/link-image-menu:22 |
| `source/common/util/show-toast` | service | `ui.notify` | renderers/render-tikz:9, tikz-edit-client:20 |
| `window.config` | service | `frames` (render-iframes.ts:82, :106), `images.open` (render-images.ts:182), `ui.formatDate` and `wikilinks.offersNewTab` (file-preview.ts:159, :187); dark mode is a field of the rendering configuration (render-mermaid.ts:39). | renderers/render-iframes:82, renderers/render-iframes:84, renderers/render-iframes:106, renderers/render-images:182, renderers/render-mermaid:39, tooltips/file-preview:159, tooltips/file-preview:187 |
| `window.getCitationCallback` | service | Awaited `citations.render`. The synchronous form goes. | renderers/render-citations:249, tooltips/file-preview:135, tooltips/footnotes:107, context-menu/citation-menu:43, util/reference-preview:59 |
| `window.ipc` | service | See host.md, section 2. | renderers/render-citations:56, renderers/render-citations:59, renderers/render-citations:113, renderers/render-citations:245, renderers/render-images:19, renderers/render-mermaid:36, renderers/render-tikz:324, tikz-edit-client:62, tikz-edit-client:135, tikz-edit-client:147, tikz-render-client:19, tooltips/citations:33, tooltips/file-preview:34, tooltips/hyperlinks:27, context-menu/citation-menu:26, context-menu/link-image-menu:32, util/open-markdown-link:25, util/reference-navigation:335, util/reference-navigation:376 |
| `window.location` | service | `links.open`, `images.open` | renderers/render-images:190, context-menu/link-image-menu:162, util/open-markdown-link:68, util/open-markdown-link:93 |
| `navigator.clipboard` | stays in package | Web API in both hosts, for text only. | renderers/render-tikz:175, context-menu/equation-menu:47, context-menu/link-image-menu:121 |
| `entities` | npm | Dependency of the package. | plugins/toc-field:22 |
| `mermaid` | npm | Dependency of the package. | renderers/render-mermaid:23 |
| `underscore` | npm | Dependency of the package. | tooltips/hyperlinks:22, util/configuration:26 |
| `yaml` | npm | Dependency of the package. | renderers/render-yaml-frontmatter:27 |
| `source/common/util/run-recoverably` | stays | Only `navigatePaneHistory` uses it, and that stays (reference-navigation.ts:374). | util/reference-navigation:34 |

### 2.2 Imports of moved files from files that stay

| Import | Replacement |
| --- | --- |
| ME/table-editor/subview.ts:44 to editor-extension-sets | theme of the package |
| ME/table-editor/context-menu.ts:10, :11, :14 to menu-accelerator, transform-items, copy-paste-cut | They move first (T050, T053) |
| ME/table-editor/context-menu.ts:12 and ME/keymaps/table-editor.ts:42 to shortcuts | They move first (T066, T053) |
| ME/keymaps/table-editor.ts:41 to keymaps/index | `tables.cellBindings` |
| ME/plugins/default-context-menu.ts:23, :27 to default-menu, annotate-selection | default-menu moves with it (T050); `menus.textItems` |
| ME/util/configuration.ts:28 to shortcuts | the settings of the package (T007) |
| ME/util/reference-navigation.ts:43 to editor-metadata | `references.open` receives the view |

### 2.3 Other consumers

Each consumer of a moved module changes its import path in the same commit, and no file stays at the old path. Search for the old path in `source/`, `packages/`, `test/` and `e2e/` to find them. The largest groups are `types/common/references`, `markdown-utils`, `types/common/citeproc` and `types/common/annotation-domain`.

`resolveWorkspace` (Z/source/common/pandoc-util/resolve-references.ts:23) also moves. The card host needs it to answer `documents.references`.

### 2.4 New dependencies of the package

`@codemirror/lint` (T044), `zod` (T007), `path-browserify` (T004), `dompurify` (Z/package.json:120), `entities` (:121), `lru-cache` (:130), `mermaid` (:133), `underscore` (:150), `yaml` (:157), `@cds/core` (:54). The package uses three icon shapes: ME/plugins/footnote-gutter.ts:27, ME/plugins/text-annotations.ts:138, ME/renderers/render-images.ts:194. With T066 it uses also the shapes of the options (ME/autocomplete/completion-presentation.ts:60). It registers them itself; today Z/source/common/modules/window-register/load-icons.ts:15 does that for the application.
