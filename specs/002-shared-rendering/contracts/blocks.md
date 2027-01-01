# Contract: images, diagrams, frames, Pandoc blocks and front matter

Reference: zettlr-pandoc at commit `4080d325fa4e130389bb30911b8ce03689a26052`. All facts come from the code as read. No test, build or app run was done.

Path prefixes in citations:

| Prefix | Path in the repository |
| --- | --- |
| `M/` | `source/common/modules/markdown-editor/` |
| `P/` | `packages/pandoc-editor/src/` |
| `L/` | `node_modules/@lezer/markdown/src/` (vendored fork) |
| `CMD/` | `source/app/service-providers/commands/` |
| `U/` | `source/common/util/` |
| `A/` | `source/app/util/` |

In one section, a bare `:N` is a line of the renderer file that the section names.

"Mod" is Cmd on macOS and Ctrl on other systems (M/plugins/click-listeners.ts:129-130).

---

## 0. Common rules

### 0.1 When the renderers are active

- The renderers are installed only when `config.renderingMode === "preview"` (M/renderers/index.ts:56). In raw mode all source shows.
- Always on in preview: YAML front matter, Mermaid, TikZ (M/renderers/index.ts:57-59).
- On by a toggle:

| Construct | Editor option | Configuration key | Default |
| --- | --- | --- | --- |
| Images, and image links to `.tikz` files | `renderImages` (index.ts:60) | `display.renderImages` | true |
| Iframes | `renderIframes` (index.ts:69) | `display.renderIframes` | true |
| Fenced divs and span styling | `renderPandoc` (index.ts:70) | `display.renderPandoc` | true |
| Hidden Pandoc attributes | `renderPandoc` (index.ts:74) | `display.renderPandoc` | true |
| Hidden span brackets and hidden fence marks | `renderEmphasis` (P/index.ts:51) | `display.renderEmphasis` (template:565) | true |
| Definition badges on labelled divs, figures, listings | `renderCitations` (index.ts:66-67) | `display.renderCitations` (template:558) | true |

- Defaults: source/app/service-providers/config/get-config-template.ts:554-566 (`display.renderingMode` "preview" at 557).
- Mapping from configuration to editor options: source/win-main/MainEditor.vue:822-880.
- The status bar switches Preview and Raw (source/win-main/MainStatusbar.vue:266, 297-298, 356).
- The first renderer that returns a widget owns the node (P/renderers/base-renderer.ts:326-345).

### 0.2 When the source shows (the "touch rule")

- The source shows when any selection range touches the node (P/util/range-in-selection.ts:32-43).
- `display.previewModeShowSyntaxWhenCursorIsAdjacent` true (default, get-config-template.ts:554): touch means `range.to >= from && range.from <= to`. A caret at either edge counts.
- The same key false: touch means `range.to > from && range.from < to`. A caret at an edge does not count.
- While a press of the pointer makes the selection, the selection before the press decides; the release brings the new one (`revealingSelection`, P/util/revealing-selection.ts). Otherwise the text would move under the pointer. Obsidian does the same. The keyboard shows the source at once.
- The source also shows while pending review text covers the node (P/util/range-in-preview-suppression.ts:108-119; P/renderers/base-renderer.ts:304, 322).
- Exceptions are stated in the sections on divs and attributes.

### 0.3 Click on a rendered object ("click-to-edit")

- The handler acts on mousedown of the primary button only (P/renderers/click-to-edit.ts).
- Plain click: the source of the object shows and the caret goes into it, between its marks, at the character that is then at the clicked point or at the closest one. Nothing is selected. The editor gets the focus. The caret scrolls into view (P/renderers/reveal-rendered-source.ts, `placeCursorInRenderedSource`).
- Shift-click: the anchor of the main selection stays. The head goes to the far side of the object: `anchor >= to ? from : to` (reveal-rendered-source.ts:64-75).
- Mod-click: there is no branch for Mod. It acts as a plain click.
- "Caret at the clicked point" is a second rule: the caret goes to the clicked position, clamped to a range. Shift extends the selection (reveal-rendered-source.ts:41-57).
- Contract: docs/agents/shared-markdown-editor.md:16-25. Test of the shared rule: e2e/shift-click-widgets.spec.ts:170-208. That test uses equations, wikilinks and task boxes, not the constructs of this file.

### 0.4 Events inside a widget

- A widget whose `ignoreEvent` returns true keeps its events. The editor's own click, hover and context-menu handlers do not run for them (node_modules/@codemirror/view/dist/index.js:4867-4877).
- The window has its own context menu for text inputs and textareas only (source/common/modules/window-register/register-default-context.ts:36-57). It shows nothing for widgets, or contenteditable captions.

### 0.5 Mod-click on visible source

- The editor resolves the node at the pointer (M/plugins/click-listeners.ts:59-110, 126-143).
- On a `URL` node, also the URL of an image, it opens the address (64-67).
- On the alt text or the marks of an image: no action. The upward search accepts `Link` only (100-107).
- Opening an address (M/util/open-markdown-link.ts:52-97): `#id` goes to the heading. A local file path goes to the documents provider, command `open-file` with `newTab: false`. Any other address goes to `window.location.assign`.
- The main process stops the window navigation (A/attach-app-navigation-handlers.ts:35-63, 96-110). `safe-file://…#page=N` opens `okular --page N file`. Other `safe-file://` addresses open with the system application. Other addresses open externally.
- Failure: the window shows "Could not open %s: %s." and the failure is logged (A/attach-app-navigation-handlers.ts:47-60; A/show-refusal-in-window.ts:29-36).

### 0.6 Hover on visible source

- A `URL`, `Link` or `LinkReference` node shows a tooltip above the pointer after 1000 ms (M/tooltips/hyperlinks.ts:39, 79, 146). The URL part of a visible image source is a `URL` node.
- First text: "Fetching link preview…" (90). The preview comes from the IPC command `fetch-link-preview` (92).
- No preview: the short address (94-96).
- Preview, in order: title as `h4`; image (maximum 100 x 100 px) if there is one, with the summary if there is one; the short address (99-136).
- Error: only a log entry "Could not generate link preview for URL <address>" (138-140). The text "Fetching link preview…" stays (no code changes it).

### 0.7 Right-click on visible source

Source: M/plugins/default-context-menu.ts:29-81.

1. If the innermost matching node around the pointer is `URL`, `Link`, `Image` or `LinkReference`, the link/image menu opens (41-46). See section 1.8.
2. If it is a citation, the citation menu opens (48-54).
3. Else the default menu opens. Extra items come first: the annotate item if it applies (60-63), then "Create reference label…" if it applies (68).
4. With an empty selection, the word at the pointer is selected (71-75).

Default menu, in order (M/context-menu/default-menu.ts:138-288): extra items; spelling items ("Add to dictionary", suggestions or the disabled "No suggestions"); "Add to prose completion dictionary"; bold, italic; link, bullet list, ordered list, task list, blockquote, table submenu; cut, copy, copy as HTML, paste, paste as plain text; select all; transform submenu. These item names describe the entries. The spelling labels are exact.

### 0.8 "Create reference label…"

Source: M/context-menu/reference-label-item.ts:34-47; M/plugins/create-reference-label.ts.

- It is not offered when a definition is already on the lines of the target (203-213).
- Its action opens the label dialog (508; host source/win-main/App.vue:496-534).

| Target | Condition | Family | Inserted text |
| --- | --- | --- | --- |
| Fenced div (229-279) | The first class on the opening line is in the class registry | from the class | `::: {.theorem}` gets ` #key` before the `}`; `::: theorem` becomes `{.theorem #key}` |
| Image (309-322) | the node starts with an alt text | `fig` | `{#key}` directly after the image |
| Fenced code (334-371) | brace form with `}` on the line, or an info string of at most one word | `lst` | brace form gets ` #key` before the `}`; `mermaid` becomes `{.mermaid #key}`; no info becomes `{#key}` |

- Proposed slug: from `title="…"` for a div (243-244), from the alt text for an image (318), from the info word for bare fenced code (362), empty for the brace form (344).
- At confirm the target is looked up again. If it is gone the result is stale "target-vanished". If it has a label the result is stale "already-labeled". Nothing is inserted (413-448).

### 0.9 Undo of edits made in place

- The main editor uses `history()` with the CodeMirror defaults (M/editor-extension-sets.ts:227).
- The in-place edits below are each one dispatch. They set no user event and no history annotation. Grouping with nearby edits follows the CodeMirror defaults. Each one is an undo step of its own.

### 0.10 Read-only state

- A search for `readOnly`, `EditorState.readOnly`, `contentEditable` and `editable` in M/, P/ and source/win-main found no read-only handling. The only hits are the image caption (M/renderers/render-images.ts:120, 150).
- No renderer of this file checks a read-only state. The in-place edits dispatch without a check.

### 0.11 Where failures go

- `reportError` writes to the log provider (U/error-reporting.ts:87-112). It shows nothing in the editor by itself.
- A command that fails in the main process shows a toast of type error for 12 s with the failure message (source/common/modules/window-register/index.ts:12-14).

### 0.12 Table cells

- In a table cell, images are not rendered (M/table-editor/subview.ts:64-67). Block renderers are off (68-70). Attribute hiding follows `renderPandoc` (94-96). The span styling plugin is not included. In raw mode there are no renderers (77-79).

---

## 1. Images

Renderer: M/renderers/render-images.ts.

### 1.1 Syntax recognised

- Inline image: `![alt](target)`, `![alt](target "title")`, `![alt](target 'title')`.
- The renderer needs an `Image` node with a `URL` child and at least two link marks (:241-243, :286-292).
- The whole source must be on one line (:294-296).
- The destination can contain spaces and balanced parentheses, and can be empty (L/pandoc/link.ts:42-135). The address can be in `<…>`.
- The title is only a final `"…"` or `'…'` after white space or at the start (L/pandoc/link.ts:40). Text in parentheses at the end is part of the address.
- alt = the source text between the first two marks (:298). Title = the title without its quotes, or the alt text if there is no title (:299; L/pandoc/link.ts:116-120).
- Not rendered: an image that spans lines (:294).
- Not rendered: reference images, see 1.6.
- Not rendered: an image in a table cell (0.12).

### 1.2 Rendered

- An inline `figure.image-preview` replaces the source (:83-85, :362). It holds `img`, `figcaption`, `span.image-size-info`, and after load `span.open-externally-button` (:201-203, :130).
- The image shows. The other three parts have opacity 0. They show on hover of the figure or when the focus is in it (:329-330).
- Caption: the title, or the alt text without a title. `\"` shows as `"` (:149). Position: bottom (:349-352).
- Size text: `<width>×<height>`, natural pixels (:125). Position: top left (:340-343).
- Button "open externally": icon `pop-out` (:194-196). Position: top right (:344-348).
- Caption, size and button are not displayed when the figure is less than 256 px wide or less than 128 px high at load (:133-143).
- Maximum size: width `display.imageWidth` % (default 100), height `display.imageHeight` vh (default 50) (:87-98; get-config-template.ts:555-556; MainEditor.vue:841-842). Valid values are 1 to 100 (config-validation.ts:55-56). If a value is NaN: 100 % and 100 vh (:88-89).
- Address: a data URL and a remote URL stay as they are. A relative path is resolved from the directory of the document to `safe-file://` (U/image-source-uri.ts:27-43; U/make-valid-uri.ts:34-194).

### 1.3 Source shows

- Touch rule of 0.2 on the `Image` node. The attribute block after it is not part of that node; see section 7.

### 1.4 Click, hover, right-click

| Action | Result |
| --- | --- |
| Click on the image | click-to-edit of the `Image` source (:115) |
| Shift-click on the image | extends the selection over the source (0.3) |
| Mod-click on the image | same as click (0.3); it does not open the image |
| Click on the caption | the caret goes into the caption (`contentEditable="true"`, :150); the outer selection does not move (:236-238) |
| Click on the size text | no handler; the editor ignores the event (:236-238) |
| Click on "open externally" | see below |
| Hover on the image | the other parts appear (:330); native tooltip = title, after load `<title> (<W>x<H>px)` (:110, :124) |
| Hover on the button | native tooltip "Open image externally" (:177) |
| Right-click anywhere on the figure | image menu, section 1.8 (:100-104) |

- "Open externally" with `files.images.openWith` equal to "zettlr": IPC `documents-provider` / `open-file` with the decoded path (:182-188). The path is the address without its first 12 characters (:183). A failure goes to the log only (:188).
- With any other value (default "system", get-config-template.ts:574-577): `window.location.assign(url)` (:190). See 0.5 for the navigation.
- Data URL: the `onload` code removes the button if it is present, and adds it if it is absent (:127-131). On the first load of a data URL it is absent, so it is added.

### 1.5 Loading, empty, failure

- Loading: no text. The figure has the caption and an empty size text (:198-205).
- Load failure: a placeholder picture replaces the image. The caption becomes "Image not found: <address as written>". The caption is then not editable (:117-121). The caption still shows only on hover or focus (:329-330). The placeholder then loads and runs the same `onload` code, so the size text, the button and the size rule apply to the placeholder (:123-146).
- An empty address `![alt]()` shows as a load failure. The caption is "Image not found: ".

### 1.6 Reference images

- `![alt][ref]`, `![alt][]` and `![alt]` have no `URL` child. The renderer returns no widget (:290-292). The source always shows.
- Hover: no tooltip. `Image` is not in the node list (M/tooltips/hyperlinks.ts:39).
- Mod-click: no action (M/plugins/click-listeners.ts:100-107).
- Right-click: no menu. The label lookup handles `Link` and `LinkLabel` nodes, not `Image` (M/context-menu/link-image-menu.ts:58-61). The log gets "Could not show Link/Image context menu: No URL found!" (93-96). If the pointer resolves to another listed node inside the image, that node is used instead (0.7).

### 1.7 Sized images

- Syntax: an attribute block directly after the image: `![alt](a.png){width=50%}`. White space before the block is accepted only when the block ends the inline line (L/pandoc/attributes-parser.ts:41-47).
- Only the next sibling of the image is read, and only if it is a `PandocAttribute` (:303-306).
- `width` gives maximum width `min(value, default)`. `height` gives maximum height `min(value, default)` (:91-98). The value limits the size. It does not enlarge the image.
- Units: cm, mm, in, px, pt, pc, em, ex, ch, rem, vw, vh, vmin, vmax, % (:33). A bare number gets `px` (source/common/pandoc-util/parse-pandoc-attributes.ts:146-148). Another value is ignored (:34-36). The check is not anchored: a value that contains a number with a unit is accepted (:33).
- `id`, classes and other properties have no effect on the widget of a normal image (:83-208 reads only width and height).
- A change of only the attribute block does not redraw the widget. `eq` compares title, address and alt only (:71-77).
- When address or title change, the DOM is reused. Address, title and caption change. The `alt` attribute and the size limits do not (:210-234).
- The attribute text is hidden by the rule of section 7.

### 1.8 Image context menu

Source: M/context-menu/link-image-menu.ts. Order for an `Image` node (181-184):

| # | Label | Enabled | Action |
| --- | --- | --- | --- |
| 1 | "Create reference label…" then a separator | shown only when 0.8 allows it (182-183) | opens the label dialog |
| 2 | "Copy image to clipboard" | resolved address starts with `safe-file://` or `file://` (140-141, 148) | IPC `copy-img-to-clipboard` (150-155) |
| 3 | "Open image" | always | `window.location.href = address` (161-163); see 0.5 |
| 4 | "Open in File Browser"; on macOS "Reveal in Finder" | same as 2 (168) | IPC `reveal-path` (171; U/reveal-in-file-browser.ts:26-30); opens the folder of the file (A/open-path.ts:119-124) |

- Copy failure: "<path> is not an image that can be copied." (CMD/index.ts:535-542). Shown as in 0.11.
- Right-click on the visible source of an image gives the same menu, except on its `URL` node. There the node is `URL`, so the link menu opens (142, 176-179):

| # | Label | Action |
| --- | --- | --- |
| 1 | the address, shortened to 60 characters; disabled | none |
| – | separator | |
| 2 | "Open link" | opens the address (0.5) |
| 3 | "Copy link" ("Copy email address" for `mailto:`) | copies the address without `<` and `>` |
| 4 | "Remove link" | on a `URL` node: removes `<` and `>` if both are there; else no change (M/util/links.ts:35-46) |

### 1.9 Caption edit

- Control: the `figcaption` (:148-150). It is editable from the start, also before the image loads. After a load failure it is not (:120).
- Commit: Enter, or the caption loses the focus (:172-173). Other keys are left to the browser (:153-155). There is no cancel key.
- It writes `![caption](address "caption")` over the whole `Image` node (:157, :166, :169). `"` becomes `\"` (:165). Alt text and title both become the new caption.
- Leaving the caption writes also when the text did not change (:152-170 has no comparison). An image without a title gets one that way. An image with alt text and another title loses its alt text.
- The address stays as written (:166). The attribute block stays, because it is outside the node.
- An empty caption writes `![](address "")` (:166).
- Undo: one dispatch, see 0.9.
- The two listeners are removed before the dispatch (:167-168). When the widget DOM is reused (:210-234) they are not added again. A second edit in a reused widget is then not written: the caption shows it and the source does not change.
- Mod-A in the caption selects the whole document, not the caption.

### 1.10 Services and keys

- Keys: `display.renderImages`, `display.imageWidth`, `display.imageHeight`, `files.images.openWith`.
- Services: file protocol `safe-file://`, or the remote host of the image; system opener.
- Preferences: source/win-preferences/schema/editor.ts:268-278 ("Restrict width to %s %", "Restrict height to %s %").

### 1.11 Read-only

- Not handled (0.10).

### 1.12 Image links to .tikz and .tikzcd files

- Syntax: an inline image whose target ends in `.tikz` or `.tikzcd` (lower case), after `<…>` is removed, with no scheme and not `//` at the start (:308-311). A target with a query or a fragment does not match.
- Rendered: `figure.image-preview` with `img` and `figcaption` (:254-265). `id` of the figure = `id` of the attribute block (:257). `width` of the attribute block is the image width (:261-262). `height` is not used. Maximum width 100 % (:260).
- The caption is the alt text (:264). It is not editable. A title is ignored (:310). The caption shows on hover or focus only, by the same style (:329-330).
- No size text, no "open externally" button, no native tooltip.
- Source shows: touch rule (0.2).
- Click, Shift-click: click-to-edit, on the whole figure (:266). Mod-click: as click.
- Right-click: the image menu, section 1.8 ([issue 299](https://github.com/dzackgarza/zettlr-pandoc/issues/299)).
- Render: `\input{file}` with percent escapes decoded, language from the extension, document path from the editor (:267-273).
- Loading: no text (an image with only its alt text) (:254-281).
- Success: `img` gets an SVG data URL (:276).
- Failure: the image is replaced by the text "Error: <log>", or "Error: <kind>" when the result has no log (:275, :278-280). An IPC failure shows the text of that error.
- Service: TikZ render command (2.8).

### 1.13 Tests

| Behaviour | Test |
| --- | --- |
| Copy image to clipboard from the menu | e2e/image-context-menu.spec.ts:95 |
| Create reference label on an image | e2e/quarto-reference-label.spec.ts:209 |
| Attribute block after an image | test/editor-pandoc-attributes.spec.ts:215, 225 |
| `.tikz` image: SVG and caption | test/editor-tikz-widget.spec.ts:644-670 |
| Valid range of the size keys | test/config-validation.spec.ts:60 |
| Insertion of images (not rendering rules) | e2e/drop-image.spec.ts, e2e/paste-image.spec.ts |
| Images in print and in the preview | e2e/print-images.spec.ts, e2e/preview-image-paths.spec.ts |
| Caption edit, load failure, size attributes, "open externally", click on an image | no test found (search of test/ and e2e/ for "Image not found", "open-externally", "figcaption", "image-size-info") |

---

## 2. TikZ and tikzcd

Renderer: M/renderers/render-tikz.ts. Source detection: M/tikz-block.ts, U/tikz-source-blocks.ts, packages/tikz-render/src/source-block.ts. Contract: docs/agents/tikz.md.

### 2.1 Syntax recognised

Raw block (a `RawBlock` node, M/tikz-block.ts:41-62):

- `\begin{tikzcd}…\end{tikzcd}` or `\begin{tikzpicture}…\end{tikzpicture}`. The text must start with the `\begin` and, without trailing white space, end with the same `\end` (source-block.ts:7, 68-80).
- `\input{file.tikz}` or `\input{file.tikzcd}`, alone in the block (tikz-source-blocks.ts:9).
- The same `\input` in `\begin{center}…\end{center}` (tikz-source-blocks.ts:11-15).
- Language is tikzcd for the `tikzcd` environment or a `.tikzcd` file. Else tikz (tikz-block.ts:56-57).

Fenced code (a `FencedCode` node, tikz-block.ts:64-90):

- Info string exactly `tikz` or `tikzcd` after trimming, or an attribute block that contains the class `.tikz` or `.tikzcd` followed by white space or `}` (tikz-source-blocks.ts:17-25). Both classes: tikzcd wins (24).

Not recognised:

- Other environments, also `tikzpicture*` (source-block.ts:7, 79). An environment around a `tikzpicture` is a figure of 2.12.
- An info string such as `tikz foo` or `TikZ` (tikz-source-blocks.ts:19-20).
- A fence without content (tikz-block.ts:77-80). Its fence marks and info string are still hidden while it is not touched, when `renderEmphasis` is on (P/renderers/render-emphasis.ts:120-128).

Fence in a blockquote or an indented list item:

- The parser makes a new `CodeText` node after each quote mark or indentation. The renderer reads all of them (`codeBlockSource` in `packages/pandoc-editor/src/util/code-block-source.ts`), so the source is the text of the code block that Pandoc reads.

### 2.2 Rendered

- A block `div.tikz-figure-block > div.tikz-figure` with `data-tikz-language` and `data-tikz-kind` (:214-220, :376-377).
- Success: `div.tikz-rendered-frame` holds the figure and the action buttons. The class becomes `tikz-rendered` (:74-88).
- Size: width in em from the width of the SVG in pt, divided by the font size of the TeX document, times 1.1 (M/tikz-display-size.ts:24-44).
- Dark theme: the SVG is inverted (:471-473).
- Action buttons have opacity 0.42. They have opacity 1 on hover of the block and on focus in the buttons (:416-427). They are at the top right, above the figure (:416-419).

### 2.3 Source shows

- Touch rule (0.2) on the whole block.

### 2.4 Click, hover, right-click

| Action | Result |
| --- | --- |
| Click on the figure | selects the whole source block, focus to the editor (:229-233, :366-374). It is a `click` event, not mousedown |
| Shift-click | same as click. Shift is not read; the selection is replaced (:232) |
| Mod-click | same as click |
| Click on a button or in the error box | not a source click (:368) |
| Hover on a rendered figure | native tooltip "Click to edit TikZ source" (:83, :228) |
| Hover on an error | no tooltip (:91); mouse movement does not reach the editor (:221-225) |
| Right-click | the default menu of the text that the figure stands for ([issue 299](https://github.com/dzackgarza/zettlr-pandoc/issues/299)) |

### 2.5 Action buttons, in order

| # | Text | Tooltip and accessible name | Shown / enabled | Action |
| --- | --- | --- | --- | --- |
| 1 | "↻" | "Rebuild TikZ figure" | always | renders again without the cache (:272-282) |
| 2 | "✎" | "Edit in Visual TikZ Editor" | disabled when the source is not one range of the document | opens the external editor (:283-308) |
| 3 | "Extract for reuse" | none | shown when the source is one range, is not an `\input`, and the document has a path (:310). Disabled while it runs (:316, :358) | see 2.6 |

| 4 | "Open <file name>" | none | shown when the source is a raw `\input` and the document has a path | opens the input file in a new tab |

- The preview gives the file that the renderer reads (the lookup of the filter: the folder of the document, then the central figures).
- Tooltip of a disabled "✎": "Visual TikZ Editor opens a diagram whose source is one range of the document. Move this diagram out of the quote or list." (:289-292). The accessible name stays "Edit in Visual TikZ Editor" (:287).
- While a rebuild runs, the old figure stays, with the class `tikz-pending` (:235-237). Only the newest render is shown (:246, :252).
- The buttons are also in the pending state and in the error box (:363, :188).

### 2.6 Extract for reuse

- IPC `tikz-extract` with the document path and the source (:324-327). A tikzcd fence is wrapped in `\begin{tikzcd}` … `\end{tikzcd}` (:320-323).
- The main process shows a save dialog with the name `diagram.tikz` in the folder of the document (CMD/tikz-edit.ts:44-53).
- Cancel: nothing changes (:328).
- The block is replaced in one dispatch (:353). Text: `\input{file}` (:352), or `![caption](target){attributes}` when there is a caption, there are other attributes, or the file name contains `{`, `}`, `%` or a line end (:334-352). The caption comes from `caption="…"` of the fence attributes. The classes `tikz` and `tikzcd` are removed (:338-342).
- Undo: 0.9. The file stays.
- Each failure: log "Could not extract TikZ figure", and an error toast for 12 s with the text of the error (:354-356). Error texts:

| Cause | Message |
| --- | --- |
| Document path not absolute | "Save the manuscript before extracting a diagram." (CMD/tikz-edit.ts:44-53) |
| Other file extension | "Choose a .tikz or .tikzcd filename." (same) |
| Widget gone after the dialog | "The diagram changed while the file was being saved: <file>" (:329-330) |
| Source changed during the dialog | "The diagram changed while saving <file>" (:332-333) |

### 2.7 External editor

Sources: M/tikz-edit-client.ts, M/tikz-edit-sessions.ts, CMD/tikz-edit.ts:55-89, A/tikz-edit-session.ts.

- Command: `tikz.visualEditorCommand`, default "visual-tikz-editor" (get-config-template.ts:408). Arguments: `--macros <path> [--resources <document folder>] <file>` (A/tikz-edit-session.ts:132-140).
- The source goes to `diagram.tikz` or `diagram.tikzcd` in a temporary folder (83-85). The app watches the file. A save is taken after 50 ms (27, 93-106).
- Each save replaces the source range in the document with one dispatch, if the document still holds the last agreed source (M/tikz-edit-sessions.ts:88-114). Undo: 0.9.
- `\input{file}`: the editor opens that file itself. There is no session and no change of the document (tikz-edit.ts:55-89; docs/agents/tikz.md:82-84).
- The editor stops when the editor state of the document goes away (M/tikz-edit-client.ts:144-153): SIGTERM, then SIGKILL after 2 s (A/tikz-edit-session.ts:36, 180-197).

| Case | What the user sees |
| --- | --- |
| Diagram already open | info toast 6 s: "Visual TikZ Editor already has this diagram open." (tikz-edit-client.ts:54) |
| `\input` in an unsaved document | error toast 12 s: "Save the document first: the diagram is a file next to it." (83-85) |
| Command not found | dialog "Visual TikZ Editor is not installed" / "The command %s is not on the PATH of this app. Install Visual TikZ Editor with its installer (just install-desktop)." (tikz-edit.ts:74-81) |
| Start refused | dialog "Visual TikZ Editor did not start" / "The system refused to start the editor: %s" (82-87) |
| Editor ends with an error code | error toast 12 s: "Visual TikZ Editor stopped with an error."; log "Visual TikZ Editor stopped with exit code N" (tikz-edit-client.ts:96-103) |
| Save after the document changed | error toast 20 s: "The diagram changed in the document after Visual TikZ Editor opened it. The save of the editor was not taken. Undo the change in the document, or close the editor and open the diagram again." (108-116) |
| Other failure | log "Could not open Visual TikZ Editor" (render-tikz.ts:304-306) |
| Stop fails | log "Could not stop Visual TikZ Editor" (tikz-edit-client.ts:144-153) |

### 2.8 Loading, empty, failure

- Loading: "Rendering TikZ figure…", class `tikz-pending` (:216-219).
- Empty fence: not rendered (2.1).
- Error box `.tikz-error`, in order: one line with the summary, "Copy diagnostics" and "Edit source"; a closed disclosure "Compiler output" with the details; the action buttons. The log of a figure is hundreds of lines, so it stands in the document only when the author asks for it.

| Kind | Summary | Details |
| --- | --- | --- |
| missing tools | "TikZ rendering requires tools that were not found: <a>, <b>" (:103) | none |
| tool not usable | "TikZ cannot use <tool>: <cause>" (:106) | none |
| compile error | "TikZ compilation failed, line <N>: <message>" of the first error; without one, the error line of the log; without a log, "the compiler returned no output" | per error "line <N>: <message> " and the source line; then the log in `.tikz-compiler-log` |
| Pandoc error, also a failed IPC call | "TikZ render failed (pandoc error)" (:138, :251-267) | log |
| ended by a signal | "TikZ render was killed by <signal> before it finished" (:146) | log |
| time limit | "TikZ render did not finish in <N> s and was stopped" (:154) | log |

- "Copy diagnostics" copies the log or the listed errors, else the summary (:120-124, :174-180). Copy failure: log "Could not copy TikZ diagnostics" (:178).
- "Edit source" selects the source block (:185).
- A failed IPC call also logs "TikZ inline render IPC failed" (:255).
- Service: the figure owner of the workspace service (source/workspace-service/tikz/, packages/tikz-render/src/figure-owner.ts): Pandoc, the TikZ filter and TeX. Time limit 30 s (A/resolve-tikz-render-config.ts). Cache folder `<userData>/tikz-cache`. Keys: `tikz.dataDir`, `tikz.figuresDir`.

### 2.9 Live preview pane

- It opens beside the editor when the main caret, or the start of the main selection, is in a TikZ block (M/tikz-block.ts:100-126), in the active tab of a Markdown file (source/win-main/MainEditor.vue:367-383, 802-813). Default width 42 % (MainEditor.vue:26-48).
- It does not open for a fence that has both `\documentclass{` and `\begin{document}` (tikz-source-blocks.ts:27-34).
- Header, in order (packages/tikz-render/src/ui/TikzPreviewPane.vue, template): "Edit in Visual TikZ Editor" (disabled with the same tooltip text as 2.5 when the source is not one range); status; spinner; "↻" ("Rebuild TikZ preview"); "⤢" ("Open fullscreen preview") or "↙" ("Exit fullscreen preview (Esc)").
- Each new figure and each new size of the pane is fitted until the author zooms or moves the figure. After that the scale stays, and the parts that did not change stay in their place (`TikzFigureViewer.vue`, as in Gummi).
- The full screen begins below the title bar, as every view of the window, because the system draws the window's own buttons above the page (`--window-content-top`, source/common/vue/window/WindowChrome.vue). Dialogs, menus and messages are above it.
- Escape ends the full screen (`onWindowKeydown` of TikzPreviewPane.vue).
- Status texts (`status` of TikzPreviewPane.vue): "Render failed", "Last good render", "Rendering…", "Updating…", "Up to date", or empty.
- Placeholders (packages/tikz-render/src/ui/TikzCompilerPreview.vue): "Rendering TikZ…", "No successful render yet."
- It shows a figure of the window at once, and renders another source 300 ms after the last change, as the Markdown preview of VS Code. A newer source stops the render of an older one (packages/tikz-render/src/live-preview.ts). An edit outside the block keeps its figure (M/plugins/active-tikz-block.ts).
- Failure texts (`summarizeFailure`): "TikZ line <N>: <message>", "TikZ failed to compile without compiler output.", "TikZ tools not found: …", "TikZ cannot use <tool>: <cause>", "Pandoc returned no diagnostic.", "TikZ render was terminated by <signal>.", "TikZ render did not finish in <N> s and was stopped.". Button "Copy diagnostics".

### 2.10 Read-only

- Not handled (0.10).

### 2.11 Tests

| Behaviour | Test |
| --- | --- |
| Raw and fenced rendering; in a div; document path | test/editor-tikz-widget.spec.ts:124, 153, 186 |
| Shared requests; wrapper; size; no figure in the output | same: 203, 235, 252, 294 |
| Failures: signal, time limit, compile, tools | same: 308, 317, 326, 361, 391, 494, 502 |
| Diagnostics can be selected; buttons work in the error | same: 422, 467 |
| Click selects the source; selection shows the source | same: 522, 550 |
| Source for the live preview | same: 562 |
| Centered `\input`; extract; file extensions | same: 632, 644, 673 |
| Source detection | test/editor-tikz-syntax.spec.ts, test/raw-latex-block-pandoc-oracle.spec.ts |
| Display size | test/tikz-display-size.spec.ts:8, 17 |
| External editor: ranges, refusals | test/tikz-edit-sessions.spec.ts:51-118 |
| External editor: stop limit | test/tikz-edit-process.spec.ts |
| External editor in the app | e2e/desktop/tikz-external-editor.spec.ts:132, 191 |
| Render service | test/tikz-figure-owner.spec.ts, packages/tikz-render/test/ (tikz-render, tikz-live-preview, tikz-compiler-log) |
| Live preview pane | e2e/tikz-live-preview.spec.ts:73, 457, 490 |

### 2.12 LaTeX figures

Reader: U/latex-figures.ts. Widget: M/renderers/latex-figure.ts.

- **Syntax:** a raw TeX block that is one `figure`, `wrapfigure` or `center` environment with at least one TikZ picture or `\includegraphics` in it, also in `subfigure`, `minipage`, `\scalebox`, `\resizebox` and other boxes. A block without a picture shows its source.
- **Rendered:** `div.latex-figure` with the pictures, the images, the captions (`.latex-figure-caption`) and the labels (`.reference-definition-badge`) in the order of the source. Subfigures stand side by side. Formulas in a caption are typeset.
- **Pictures:** each is drawn as in 2.2, with its buttons (2.5) and its error box (2.8). A box around a picture scales it. What the figure sets before a picture (`\tikzset`, `\newcommand`) holds in it.
- **Source shows:** touch rule (0.2) on the whole block.
- **Click:** on a part, the caret at that part of the source.
- **Live preview pane:** the picture at the caret (2.9).
- **Tests:** test/latex-figures.spec.ts, test/editor-tikz-widget.spec.ts.

---

## 3. Mermaid

Renderer: M/renderers/render-mermaid.ts.

- **Syntax:** fenced code with the info string exactly `mermaid`, or an attribute block that matches `/^{.*\.mermaid.*}$/i` (:144). `Mermaid` without braces and `mermaid foo` are not recognised. With braces, case is ignored and `.mermaidx` also matches (:144). The first `CodeText` node is used (:148-154).
- **Fence in a blockquote or an indented list item:** the whole code of the block is drawn, as in 2.1.
- **Empty fence:** not rendered (:150-152). Fence marks and info string are hidden while not touched, when `renderEmphasis` is on (P/renderers/render-emphasis.ts:120-128).
- **Rendered:** `span.mermaid-chart` with the sanitised SVG (:71-82).
- **Theme:** the start theme is "default", also when the app is dark (:27-33, :46). A change of `darkMode` sets "dark" or "default" (:37-43) and redraws (:166).
- **Source shows:** touch rule (0.2).
- **Click, Shift-click:** click-to-edit (:85). **Mod-click:** as click.
- **Hover:** no tooltip.
- **Right-click:** the default menu of the text that the figure stands for ([issue 299](https://github.com/dzackgarza/zettlr-pandoc/issues/299)). On visible source: default menu with "Create reference label…" (0.7, 0.8).
- **Edits in place:** none.
- **Loading:** "Rendering mermaid graph …" (:77, :95).
- **Failure:** "Could not render Graph:", an empty line, and the message of the error; class `error`; log entry (:48-52). If the failure is not an `Error` object: "Could not render Graph." (:54), no log entry.
- After a failure, a new graph can be drawn in the same element. The class `error` is not removed (:89-104).
- **Service and keys:** the bundled `mermaid` library, security level "strict", no HTML labels (:27-33). Key `darkMode`. No external service.
- **Read-only:** not handled; there is no edit.
- **Tests:** test/editor-widget-indent.spec.ts:138 only. No e2e test (search for "mermaid" in e2e/ found none).

---

## 4. Iframes

Renderer: M/renderers/render-iframes.ts.

- **Syntax:** an HTML block whose whole text matches `/^<iframe .*?src="(.+?)".*?>.*?<\/iframe>$/i` (:127, :132).
- The block must be one line, start with `<iframe ` and end with `</iframe>`. `src` must have double quotes.
- Not recognised: `src='…'`, no `src`, a block of more than one line, a self-closed tag, other text or tags in the same block, an iframe inside a paragraph.
- Only `src` is used. Width, height, title, sandbox and all other attributes are dropped (:28-32, :137-139).
- **Rendered, host on the whitelist:** `div.iframe-wrapper > iframe` (:108-111). The host name must be equal to an entry of `system.iframeWhitelist`. Default: "www.youtube.com", "player.vimeo.com" (get-config-template.ts:611).
- **Rendered, other host:** a placeholder (:54-88). In order:
  1. "iFrame elements can contain harmful content. The hostname **<host>** is not yet marked as safe. Do you wish to render this iFrame?"
  2. Button "Always allow content from <host>": shows the frame and adds the host to `system.iframeWhitelist` (:78-85).
  3. Button "Render this time only": shows the frame (:73-76).
- "Render this time only" is kept in the DOM only. A new widget shows the placeholder again (:102-115).
- "Always allow" does not change other placeholders that are already drawn (:78-85 changes only its own wrapper).
- These texts are not translated (:59-67).
- **Source shows:** touch rule (0.2).
- **Click, Shift-click, Mod-click on the placeholder or its border:** no handler and the editor ignores mouse events (:117-123). The source does not open by a click. It opens when the selection reaches the block by other means, for example the keyboard.
- **Click in the frame:** goes to the framed page.
- **Hover:** no tooltip.
- **Right-click:** the default menu of the text that the frame stands for ([issue 299](https://github.com/dzackgarza/zettlr-pandoc/issues/299)).
- **Edits in place:** none in the document.
- **Loading:** no text. **Failure of the framed page:** no text of the app. The frame is empty.
- **Address that is not absolute or not valid:** `new URL` throws when the widget is drawn (:103). Nothing in the renderer catches it. The document does not open, and a toast says `Could not load "<file>": Failed to construct 'URL': Invalid URL`.
- **Address without a host name** (for example `data:`): the host is empty, so the placeholder shows with an empty name (:103-114).
- **Service and keys:** `display.renderIframes`, `system.iframeWhitelist`; the host of the frame. Preferences: source/win-preferences/schema/advanced.ts:144, 186.
- **Read-only:** not handled.
- **Tests:** none for this renderer. Related hits only: test/extract-references.spec.ts:470; test/editor-fast-scroll-visual-entry.ts:64 (sets `renderIframes` false).

---

## 5. Fenced divs

Renderer: M/renderers/render-pandoc-div-span.ts. Model: source/common/pandoc-util/pandoc-div-model.ts.

### 5.1 Syntax recognised

- Opening line: three or more colons at the start of the line in its container; optional spaces; then an attribute block `{…}` or one bare class word; optional spaces; optional colons; line end (L/pandoc/div-span.ts:144-213; L/pandoc/attribute-syntax.ts:294-420).
- The attribute block can span lines. A quoted value cannot contain a blank line.
- Closing line: three or more colons.
- `:::` with neither attributes nor a class does not open a div.
- An opening line cannot interrupt a paragraph. A closing line ends a paragraph only inside a div (div-span.ts:204-212).
- Divs can nest. The innermost open div closes first. A closing line inside a code block does not count (div-span.ts:229-231).
- An unclosed div: source shows, no message (pandoc-div-model.ts:208-210; :291-296; docs/agents/shared-markdown-editor.md:9-14).
- A div that the parser finds and the model refuses: source shows. Log: "Pandoc fenced div at F:T was recognized by the live parser but could not be modeled by the renderer; raw source remains visible." (:257-276, :427-439).

### 5.2 States

A div is touched by the selection rule of 0.2, applied to the whole div from the first to the last colon. Pending review text does not count here (:309-313, :440).

| State | When | Shown |
| --- | --- | --- |
| inactive | no selection range touches the div (:332-341) | header instead of the opening line; body in a box; closing line not visible but still takes its line (:440-447, :521-531, :703-706) |
| active | it is the innermost touched div (:303-330) | all source visible, thin line at the left (:509-519, :778-783) |
| ancestor | it contains an active div (:337-340) | no header; opening and closing lines are not visible but still take their lines; body in a light frame (:521-531, :703-706, :763-767) |

### 5.3 Header and box

- Header: `.pandoc-div-header-label` and, with a `title` attribute, `.pandoc-div-header-title` (:209-247). A title of only spaces gives no title element (:226).
- Inline math in the title is typeset. Display math delimiters stay as text. An escaped delimiter is not math (:132-194).
- Label: the display name of the class in the semantic registry, or the class word in title case (pandoc-div-model.ts:132-181). With no known class and no known `id` prefix, the label is `.<first class>`, or "Div" without a class (176-180).
- Family, which sets the colour: result, definition, explanation, task, warning, proof, float, generic (pandoc-div-model.ts:148-181; colours :642-647). Order of decision: a proof class; the first class in the registry; the prefix of the `id` (thm, lem, prop, cor, conj, clm: result; def, ass, cons, not, conv: definition; rmk, ex, obs: explanation; qst, prob, exr: task; warn: warning; fig, tbl, lst: float); else generic.
- The classes of the author are also put on the body box (:357-363).
- With an `id`, the header has a place for the reference badges (key, and "1 reference" / "N references") (M/renderers/render-reference-definitions.ts:243-257). A click on the count opens the reference search (258-265). They follow `renderCitations` (0.1).
- Test hooks: `data-pandoc-div-state`, `-family`, `-label`, `-depth`.

### 5.4 Click, hover, right-click, keys

| Action | Result |
| --- | --- |
| Click on the header of an inactive div | caret at the start of the div (:547-553); the source of the div shows |
| Shift-click on the header | the selection extends to the start of the div (reveal-rendered-source.ts:64-75) |
| Click on the body of an inactive div | caret at the clicked point, limited to the content (:572-581) |
| Shift-click on the body | the selection extends to the clicked point (0.3) |
| Click on a widget in the body | the widget's own rule (:565-570) |
| Mod-click | as a click. The div handler is installed before the link handler (M/editor-extension-sets.ts:342-346, 390) and handles the event (:572-581, :619-624). By the code, Mod-click on link text in the body of an inactive div puts the caret there and does not open the link. In an active div, 0.5 applies |
| Click on an active or ancestor div | normal text editing |
| Enter or Space with the focus on the header | caret at the start of the div (:554-558, :625-634) |
| Hover on the opening line, header or source hidden | native tooltip `#id .class … title`, only the parts that exist (:365-379, :391-401). An active div has none (:509-519) |
| Right-click | section 0.7. "Create reference label…" for an unlabelled div of a registered class |

- The mousedown handler does not check the button. A right or middle press on the header or body also moves the caret (:618-624).
- An inactive header is a button with the accessible name "Edit <label> fenced div" (:396-398).

### 5.5 Edits in place, loading, failure, services, read-only

- Edits in place: none. The label dialog writes the `id` (0.8).
- Loading: none. The view is drawn again when the parser finishes (:594-610).
- Empty body: no body box; header and hidden closing line only (:522).
- Service: none. MathJax in the app draws the title math. Key: `display.renderPandoc`.
- Read-only: not handled. A click only moves the selection.
- A div can be folded (P/parser/markdown-parser.ts:176-182).

### 5.6 Tests

| Behaviour | Test |
| --- | --- |
| Header, states, families, nesting, title math | test/editor-pandoc-div-widget.spec.ts:89-624 |
| Click rules | test/editor-pandoc-div-click.spec.ts:72, 94, 116, 126, 140, 157 |
| Badges in the header | test/editor-reference-badges.spec.ts:141, 167, 190, 203, 218, 240 |
| Syntax against Pandoc | test/pandoc-fenced-div-oracle.spec.ts, test/editor-pandoc-div-multiline-citation.spec.ts |
| Class registry | test/div-class-registries.spec.ts, test/quarto-semantic-integration.spec.ts |
| Redraw on edits | test/editor-incremental-rendering.spec.ts |
| In the app | e2e/titled-fenced-divs.spec.ts:360, 413, 440, 585, 604; e2e/markdown-rendering.spec.ts:108 |
| Create reference label | e2e/quarto-reference-label.spec.ts:242 |

---

## 6. Spans

Renderer: M/renderers/render-pandoc-div-span.ts:61-114.

- **Syntax:** `[text]{attributes}`, with `{` directly after `]` (L/pandoc/div-span.ts:82-128).
- Not styled: a span without an attribute block (:79-81), and a span with empty text (:93-95).
- **Rendered:** the inner text gets the `id`, the classes and all key-value properties as HTML attributes (:99-110). All properties are used here; there is no safe list.
- Classes with a style of the app: `.mark` (highlight), `.underline`, `.smallcaps` (:784-794). Other classes have only a user style, if there is one.
- The brackets and the attribute block are hidden by the emphasis renderer (P/renderers/render-emphasis.ts:130-137).

| `renderPandoc` | `renderEmphasis` | Result |
| --- | --- | --- |
| on | on | styled text, no marks |
| on | off | styled text, marks and attributes visible (M/renderers/render-pandoc-attributes.ts:59-63 skips spans) |
| off | on | plain text, no marks |
| off | off | source |

- **Source shows:** touch rule (0.2) on the whole span. The styling is then also off (:67-69).
- **Click, Shift-click:** normal text editing; there is no widget. **Mod-click:** 0.5. **Right-click:** 0.7.
- **Hover:** native tooltip only if the author wrote `title="…"` (:100, :108).
- **Edits in place, loading, failure, service:** none. **Read-only:** not handled.
- **Tests:** test/editor-pandoc-span-attributes.spec.ts:16 (parser only); test/pandoc-core-syntax-differential-oracle.spec.ts:125; test/pandoc-language-torture-differential.spec.ts:204, 543; test/editor-heading-identifiers.spec.ts:61. No test of the style or of the hidden marks was found.

---

## 7. Pandoc attributes

Renderer: M/renderers/render-pandoc-attributes.ts.

- **Syntax:** `{…}` with `#id`, `.class`, `-` (unnumbered), `key=value`, `key="value"`, `key='value'` (L/pandoc/attribute-syntax.ts:196-255). An unclosed or invalid block is plain text.
- Carriers: each place where the parser gives a `PandocAttribute` node, for example headings and images. Inline: attached to the element before it, or after white space when it ends the line (L/pandoc/attributes-parser.ts:27-56).
- Not handled here: attributes of spans and of divs (:57-63).
- Not hidden: a block that gives no id, class or property (:65-74); a block that spans lines (:81-85).
- **Rendered:** nothing. The block and the spaces before it are hidden (:94-101).
- **Source shows:** when the selection touches any part of the **line** of the attribute, not only the block (:87-92). The adjacency key applies to the line edges. Pending review text also shows it.
- For an image this means: the attribute shows when the caret is anywhere on the line, while the image itself stays drawn until the caret touches the image.
- **Click, Shift-click, Mod-click, hover, right-click:** no handler and no widget. Sections 0.5 to 0.7 apply to the visible text.
- **Edits in place, loading, service:** none. Key: `display.renderPandoc`. **Read-only:** not handled.
- **Failure:** an editor without the preview configuration throws "The renderers require the preview configuration of the host." (P/util/configuration.ts:15).
- **Effects of the values:** image size 1.7; div header 5.3; span attributes 6; extract 2.6; Mermaid and TikZ fence classes 2.1 and 3.
- **Tests:** test/editor-pandoc-attributes.spec.ts:126, 139, 148, 161, 170, 215, 225, 234, 251; test/parse-pandoc-attributes.spec.ts; e2e/markdown-rendering.spec.ts:221.

---

## 8. YAML front matter

Renderer: M/renderers/render-yaml-frontmatter.ts.

### 8.1 Syntax recognised

- Opening line `---` (trailing spaces and tabs allowed). The next line is not blank. The block ends at a line `---` or `...` (L/pandoc/frontmatter.ts:30-117).
- The block can be at each block position, not only at the start of the document (90-95). Each such block gets a card.
- No closing line, or a blank line after the opening line: not front matter.

### 8.2 Rendered

- The lines of the block are lines of the document. Two block wrappers around them make the card: `section.yaml-frontmatter-card`, accessible name "YAML document properties".
- The opening line is the header, in order: "›", "Properties", count, status. The closing line is empty.
- Count: the number of top-level keys. "YAML" when the content is not a mapping or is not valid.
- Status: "Invalid YAML" when the parser finds errors, else absent. The header then has the class `yaml-frontmatter-invalid`.
- Body: the YAML text with its syntax colours, in the font for code.
- The card is open at first. Folded, it is the fold of the block (the fold state of CodeMirror), and only the header shows.

### 8.3 Source shows

- Touch rule (0.2) for each marker line on its own: the opening or the closing `---` shows while the selection touches it. The text between them is always shown. Raw mode shows all of it.
- A document that the author opens for the first time has its caret at the start of the line after the block, as in Obsidian, so the text does not move at the first click.

### 8.4 Click, hover, right-click

| Action | Result |
| --- | --- |
| Click on the header | folds the block or opens it again. The caret stays where it is, and the keyboard stays in the text |
| Click on the header while it shows its source | the caret, as in text. The "›" still folds |
| Any click in the body | as in the text of the document |
| Hover | no tooltip |
| Right-click | the default menu of visible source (0.7) |

### 8.5 Edits

- The text of the card is text of the document: one caret, one undo history, one keymap. Count and status follow each change.
- A letter typed into a folded card opens the fold first, as in Vim.
- Text that is not valid YAML stays. There is no check.

### 8.6 Loading, empty, failure

- Loading: none.
- Content with only a comment: valid, not a mapping, count "YAML".
- Empty block (`---` directly followed by `---`): a card with the count "YAML" and an empty closing line.
- Invalid YAML: see 8.2. No other failure text.

### 8.7 Services, read-only, tests

- Services and keys: none beyond 0.1 and 0.2.
- Read-only: as the text of the document.

| Behaviour | Test |
| --- | --- |
| Card, count, edits, invalid state, fold | test/editor-yaml-frontmatter-widget.spec.ts |
| Clicks in the card | test/editor-yaml-frontmatter-click.spec.ts |
| Syntax against Pandoc | test/pandoc-core-syntax-differential-oracle.spec.ts |
| Redraw on edits | test/editor-incremental-rendering.spec.ts |
| In the app | e2e/yaml-frontmatter-card.spec.ts |
| Other readers of the block | test/extract-yaml-frontmatter.spec.ts, test/frontmatter-reading.spec.ts |

---

## 9. Points that the reading left open

The packaged application settled each point. The case of [cases.json](../../../packages/pandoc-editor/comparison/cases.json) that holds the result is in the last column.

| # | Point | Result in the application | Case |
| --- | --- | --- | --- |
| 1 | Undo grouping of the in-place writes (0.9) | Each write is one undo step of its own. Text typed at another place before it stays. | `images.caption-undo` |
| 2 | Right-click on a `.tikz` image, a TikZ figure, a Mermaid chart and an iframe placeholder (1.12, 2.4, 3, 4) | The menu of the text that the drawn element stands for opens ([issue 299](https://github.com/dzackgarza/zettlr-pandoc/issues/299)). | `images.tikz-file-menu`, `tikz.menu`, `mermaid.menu`, `frames.menu` |
| 2 | Right-click on the YAML card (8.4) | The menu of the text opens. | `front-matter.menu` |
| 3 | Image with an empty address (1.5) | It shows as an image that does not load. The caption is "Image not found: " with no address after it. | `images.empty-address` |
| 4 | Second caption edit in a reused image widget (1.9) | It is not written. The caption shows the new text and the source keeps the first edit. | `images.caption-twice` |
| 5 | TikZ and Mermaid fences in a blockquote (2.1, 3) | The whole code of the block is drawn. | `tikz.quoted`, `mermaid.quoted` |
| 6 | Iframe with an address that `new URL` refuses (4) | The document does not open. A toast says `Could not load "<file>": Failed to construct 'URL': Invalid URL`. | None: a case needs an open document |
| 7 | Frame whose page does not load (4) | An empty frame, with no text. | `frames.allowed` |
| 8 | Empty front matter block (8.6) | A card with the count "YAML" and an empty closing line. Text gets a line of its own with Enter. | `front-matter.empty`, `front-matter.empty-edit` |

## 10. Raw TeX that is no figure and no formula

Pandoc keeps a LaTeX list and a block of definitions as raw TeX. Both are ordinary writing in a note, and a page of source in the preview hides the text around it.

| Block | Rendered |
| --- | --- |
| `itemize`, `enumerate` or `description`, also nested, with an enumitem label | the list, class `raw-tex-list`; formulas in it are drawn |
| a block of more than one line that holds only definitions and comments | one line, class `raw-tex-definitions`: "TeX definitions:" and the names of the commands |
| any other raw TeX, also a list with a command that the reader does not know | the source, as before |

The touch rule (0.2) and the click (0.3) hold. Renderer: `packages/pandoc-editor/src/renderers/render-raw-tex.ts`. Tests: `test/editor-document-tex-commands.spec.ts`.
