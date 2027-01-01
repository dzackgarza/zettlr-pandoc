# Contract: links, references, citations and footnotes

Reference: zettlr-pandoc at commit `4080d325fa4e130389bb30911b8ce03689a26052`.
Method: read from the code. Nothing was run.

Path abbreviations:

- **M** = `source/common/modules/markdown-editor`
- **P** = `packages/pandoc-editor/src`
- **V** = `vendor/lezer-markdown-pandoc/src`
- **CMD** = `source/app/service-providers/commands`

"Mod" is Cmd on darwin and Ctrl elsewhere (M/plugins/click-listeners.ts:129-133).
"Inference" marks a statement that follows from the grammar or from the code of a library and that no test covers.

## 1. Rules that all constructs share

### 1.1 Which renderers are active

| Construct | Condition | Place |
| --- | --- | --- |
| Links (inline, reference-style) | `display.renderingMode` is not "raw", and `display.renderLinks` | P/index.ts:45-54 |
| Footnote brackets | `display.renderingMode` is not "raw", and `renderEmphasis` | P/index.ts:45-54; P/renderers/render-emphasis.ts:138-146 |
| Wikilink chips | `display.renderingMode` is "preview", and `display.renderLinks` | M/renderers/index.ts:56-61 |
| Citations | "preview", and `display.renderCitations` | M/renderers/index.ts:56-63 |
| Reference chips | "preview", and `display.renderCitations` | M/renderers/index.ts:64-66 |
| Definition badges | "preview", and `display.renderCitations` | M/renderers/index.ts:64-67 |

- The window maps the configuration keys to the editor options at source/win-main/MainEditor.vue:846-866.
- Defaults: rendering is on, the mode is "preview" (M/util/configuration.ts:94-159).
- A configuration change draws the content again only when the set of renderers changes (M/renderers/index.ts:84-103).
- The extensions of this document are for Markdown only (M/editor-extension-sets.ts:334-391). The LaTeX, YAML and JSON editors have none of them (M/editor-extension-sets.ts:403-455).

### 1.2 When the source shows

- A widget replaces the whole source of its node (P/renderers/base-renderer.ts:340-344).
- The first renderer that returns a widget owns the node (P/renderers/base-renderer.ts:326-345).
- No widget is drawn when a selection range touches the node (P/renderers/base-renderer.ts:322-324).
- The key `display.previewModeShowSyntaxWhenCursorIsAdjacent` sets the exact rule (P/renderers/base-renderer.ts:304). Its default is true (M/util/configuration.ts:94-159).
  - True: the source shows when `range.to >= from` and `range.from <= to`. A caret at either edge shows the source (P/util/range-in-selection.ts:38-42).
  - False: the source shows when `range.to > from` and `range.from < to`. A caret at an edge does not show the source (P/util/range-in-selection.ts:38-42).
- Each selection range counts (P/util/range-in-selection.ts:38-42).
- The source also shows for a range that the host suppresses: the text of a pending review change (P/util/range-in-preview-suppression.ts:108-119).

### 1.3 Click and Shift-click on a widget

- This rule is for widgets: citation, wikilink chip, reference chip. Links and footnotes are not widgets (sections 2, 10).
- Click: the primary button at `mousedown` shows the source of the node and puts the caret into it, between its marks, at the character that is then at the clicked point or at the closest one (P/renderers/click-to-edit.ts; P/renderers/reveal-rendered-source.ts, `placeCursorInRenderedSource`). Nothing is selected. The editor gets the focus and the caret scrolls into view.
- Shift-click: the anchor of the main selection stays. The head goes to `from` if the anchor is at or after `to`. Else the head goes to `to` (P/renderers/reveal-rendered-source.ts:64-75).
- Tests: e2e/shift-click-widgets.spec.ts:178, 208.

### 1.4 Mod-click and the follow key

- Mod-click acts at `mousedown`. A plain click is not handled here (M/plugins/click-listeners.ts:122-135).
- The position under the pointer is resolved with side 0 (M/plugins/click-listeners.ts:136).
- If no target is found, the event goes on to CodeMirror, which adds a second caret there. If a target is found, the default action is prevented (M/plugins/click-listeners.ts:135-140).
- Targets are tried in this order (M/plugins/click-listeners.ts:59-110):
  1. `URL` node: open the address (64-67).
  2. A wikilink node: open the wikilink (69-79).
  3. `ZknTag`: open the tag (81-85).
  4. A cross-reference key or a footnote reference: go to the definition (91-95).
  5. A `Link` that encloses the position and has a `URL` child: open that address (100-109).
- An editor without an opener for wikilinks or tags does nothing, but it uses up the event (M/plugins/click-listeners.ts:46-50).
- Command `nav-follow-link`, label "Follow the link at the caret", default key F12, configurable (source/common/commands/command-registry.ts:285-294).
- Menu item "Follow link" (source/app/service-providers/menu/menu.win32.ts:241-244; source/app/service-providers/menu/menu.darwin.ts:273-276).
- The key uses the head of the main selection. It tries sides 0, 1, -1 (M/plugins/click-listeners.ts:117-120). If there is no target, the key goes to the next binding (M/keymaps/default.ts:279-280).
- While Mod is down and the pointer is in the editor, the editor has the class `cm-link-modifier` (M/plugins/link-modifier.ts:82-91). The class goes on mouseleave and on blur (M/plugins/link-modifier.ts:43-54).
- `nav-history-back`, "Go back in this pane's history", Mod-Alt-- (mac Ctrl--) (source/common/commands/command-registry.ts:264-273).
- `nav-history-forward`, "Go forward in this pane's history", Mod-Shift-- (mac Ctrl-Shift--) (source/common/commands/command-registry.ts:274-283).
- Tests: e2e/follow-link-key.spec.ts:174, 181, 191, 198, 208; e2e/chip-link-affordance.spec.ts:207, 229.

### 1.5 Right-click

Order of the decision (M/plugins/default-context-menu.ts:30-80):

1. No position under the pointer: no menu (35-37).
2. A `URL`, `Link`, `Image` or `LinkReference` node: the link/image menu (41-46), section 2.6.
3. A `ZknLink` node: the menu of section 5.7. A `Citation` node: the citation menu, section 7.7, or for cross-references that of section 8.6.
4. Else the default menu (77-79), section 13. Its extra items come first: the annotation item, then "Create reference label…" (56-68). If each selection is empty, the word under the pointer is selected first (70-75).

On a drawn element the menu is that of the text it stands for. The default menu then selects that text.

### 1.6 Hover tooltips

- An open hover that arrives after the pointer left the editor is closed (M/tooltips/close-hover-outside-editor.ts:52-62). The pointer on a tooltip counts as over the editor (M/tooltips/close-hover-outside-editor.ts:19-20).
- Test: test/editor-hover-outside.spec.ts:82, 94, 106, 117.

### 1.7 Undo

- The editor uses the `history()` default configuration (M/editor-extension-sets.ts:227).
- Each edit in this document is one dispatch. The dispatches of "Remove link", footnote insertion and label creation set no user event (M/util/links.ts:87; M/commands/footnotes.ts:33-161; source/win-main/MainEditor.vue:1354-1365).
- CodeMirror joins a change without a user event to the previous one when the change is adjacent to it and comes less than 500 ms after it (node_modules/@codemirror/commands/dist/index.js:212-213, 502-505). Else the dispatch is its own undo step.

### 1.8 Read-only state

- The code of the Markdown editor does not handle a read-only state. A search for `EditorState.readOnly`, `.readOnly`, `EditorView.editable` and `contenteditable` in M, P and source/win-main gave no hit.

### 1.9 Table cells

- A rendered table cell draws links, emphasis, and with `renderCitations` also citations, reference chips and definition badges (M/table-editor/subview.ts:76-98).
- A cell does not draw wikilink chips. The source of the wikilink shows (M/table-editor/subview.ts:76-98).
- The cell editor has the click listeners. It has no tooltips, no wikilink or tag opener, no workspace reference field and no default context menu (M/table-editor/subview.ts:297-328).
- The cell editor parses with the default link format, not with `zkn.linkFormat` (M/table-editor/subview.ts:313).
- Mousedown on a cell without an editor selects the cell (M/table-editor/widget.ts:546-556).
- Right-click in a cell opens the table menu, not the link or citation menu (M/table-editor/widget.ts:558-574).

### 1.10 How errors reach the user

- `reportError` sends the message to the log of the main process (source/common/util/error-reporting.ts:87-117). It draws nothing itself.
- `showRefusalInWindow` sends the message of the error to the window (source/app/util/show-refusal-in-window.ts:29-36). The window shows it as an error toast for 12000 ms (source/common/modules/window-register/index.ts:12-14).
- A failed command on the IPC channel `application` also shows the message of its error as that toast (CMD/index.ts:695-722). These commands do not: `fetch-link-preview`, `file-find-and-return-meta-data`, `preview-reference-rename` (CMD/index.ts:410-417).
- `runRecoverably` shows an error toast "<operation> failed: <cause>" (source/common/util/run-recoverably.ts:59-75).

## 2. Inline links

### 2.1 Syntax

- `[text](url)`, `[text](url "title")`, `[text](url 'title')` (V/pandoc/link.ts:42-136).
- The destination can be empty (V/pandoc/link.ts:32-34).
- Spaces and characters without encoding are allowed in the destination (V/pandoc/link.ts:17-20).
- A title needs whitespace before it. A title in parentheses is not a title (V/pandoc/link.ts:36-40).
- Balanced parentheses in the destination are counted (V/pandoc/link.ts:88-104).
- A link or URL inside the text of a link is not a link of its own (V/pandoc/link.ts:81-86).

### 2.2 Rendered

- Visible: the text only. `[` and `](url "title")` are hidden (P/renderers/render-links.ts:68, 70).
- The text has the class `cm-preview-link` (used by e2e/follow-link-refused.spec.ts) and the HTML title "Ctrl/Command-click to open link" (P/renderers/render-links.ts:33-36, 69). This title is not translated.
- There is no icon.
- Not rendered: a link with empty text (P/renderers/render-links.ts:63-65).
- Not rendered: a link with fewer than 3 marks and no label (P/renderers/render-links.ts:59-61).

### 2.3 When the source shows

- Rule 1.2 on the range of the whole `Link` node (P/renderers/render-links.ts:48-50).

### 2.4 Gestures

- Click: the caret goes to the clicked place. No link code handles it (M/plugins/click-listeners.ts:122-125). The source then shows (rule 1.2).
- Shift-click: no link code handles it (M/plugins/click-listeners.ts:122-125).
- Mod-click and follow key: open the address (M/plugins/click-listeners.ts:64-67, 100-109).
- Address `[[…]]` in a URL: open as a wikilink (M/plugins/click-listeners.ts:38-44).

What "open the address" does (M/util/open-markdown-link.ts):

| Address | Result |
| --- | --- |
| `#id` | Finds the heading with that id, case ignored. Selects its line and scrolls it to the centre (36-44, 53-61). No match: nothing happens, no message. |
| Relative or other address | Made absolute against the directory of the document (63-65). |
| Local file with `#page=N` | Goes to the navigation handler (67-70). It runs `okular --page N path` (source/app/util/attach-app-navigation-handlers.ts:36-51). |
| Local file | IPC `documents-provider` / `open-file` with `newTab: false` (82-90). |
| Other | Goes to the navigation handler (91-94). It opens the address in the external program (source/app/util/attach-app-navigation-handlers.ts:58-61). |

Rules for the address (source/common/util/make-valid-uri.ts):

- `<…>` around the address is removed (58). `\` becomes `/` (62).
- `mailto:` and a bare email address give `mailto:` (66-70). `//` gives a file on a network share (72-80).
- An address that parses as a URL stays as it is (86-101).
- Else it is a file if it starts with `./`, `../` or is absolute, or if it does not look like a web address, or if it has a known file extension. Else it gets `https` (110-162).

What the main process does with a local file (source/app/service-providers/documents/index.ts:2255-2302):

- A folder opens in the external program.
- A Markdown or code file opens in the editor.
- An image opens in the editor only if `files.images.openWith` is "zettlr". A PDF opens in the editor only if `files.pdf.openWith` is "zettlr" (2289-2302). Else the external program opens it.

### 2.5 Hover

- Delay 1000 ms (M/tooltips/hyperlinks.ts:146). Nodes `URL`, `Link`, `LinkReference` (41). The tooltip is above (79).
- Loading text: "Fetching link preview…" (90). IPC `application` / `fetch-link-preview` (92).
- Content in order when there is a preview (101-136):
  1. The title.
  2. The image, at most 100 x 100 px, on the left, if there is one.
  3. The summary, if there is one.
  4. The shortened address in monospace.
- Content when there is no preview: the shortened address without `safe-file://` (94-97).
- When the IPC call fails: the log gets "Could not generate link preview for URL <address>". The tooltip stays "Fetching link preview…" (138-140).
- `editor.showLinkPreviews` false: no preview, only the address (CMD/fetch-link-preview.ts:39-42). Default true (source/app/service-providers/config/get-config-template.ts:499).
- `mailto:`: only the address (CMD/fetch-link-preview.ts:45-47).
- Local file (CMD/fetch-link-preview.ts:52-107): the title is the file name. A Markdown file with fewer than 10 lines gives only the address, because the read of its lines passes the end (77-86). Code file: the first 10 lines. Markdown file: the `abstract` of the front matter, else up to 10 lines or 300 characters. PNG and JPEG: "WxHpx" and the image. Other file: the title only. Any error: only the address.
- Web page (source/common/util/fetch-link-preview.ts): only `text/html` (86-108). A page without a `<title>` is an error (147-152). Image from `og:image`, else `twitter:image` (171-175). Summary from `description`, `og:description`, `twitter:description` (189-190). A Wikipedia `/wiki/` address uses the MediaWiki API (178-186). A summary over 300 characters is cut at the last period and gets " […]" (193-200). An error goes to the log, and only the address shows (CMD/fetch-link-preview.ts:109-118).
- External service: the linked web server, or the MediaWiki API.

### 2.6 Right-click

Link menu, in order (M/context-menu/link-image-menu.ts):

| Item | Enabled | Action |
| --- | --- | --- |
| The address, shortened to 60 characters (99-104) | never | none |
| separator | | |
| "Open link" (108-114) | always | As Mod-click, but a `[[…]]` address is not read as a wikilink |
| "Copy email address" for `mailto:`, else "Copy link" (115-123) | always | Writes the address without `<` and `>` to the clipboard |
| "Remove link" (124-136) | always | Section 2.7 |

- If no address is found, no menu opens. The log gets "Could not show Link/Image context menu: No URL found!" (93-96).
- An `Image` node gets other items: "Copy image to clipboard", "Open image", and "Reveal in Finder" (darwin) or "Open in File Browser" (144-184).

### 2.7 Edits in place

- Control: "Remove link" (M/util/links.ts:31-88). One dispatch (87). Undo: section 1.7.

| Node | Written |
| --- | --- |
| `Link` | The text of the link (47-52) |
| `Link` with a label that no other link uses | The text, and the definition is removed too (54-67) |
| `URL` of a definition, written `<…>` | The address without the brackets (35-43) |
| `URL` of a definition, or of an autolink, without brackets in the node | No change (44-46) |
| `LinkReference` | The definition is removed. Each link with that label becomes its text (69-82) |
| Other node | No change. The log gets "Cannot remove Markdown link for node -- wrong type: …" (83-85) |

- The item on the address of an inline link acts on the whole link (M/context-menu/link-image-menu.ts:128-130).
- Labels are compared as exact strings (M/util/links.ts:116, 155, 189). The first definition of a label wins (M/util/links.ts:135-162).

### 2.8 Failure messages

| Case | Message | Place |
| --- | --- | --- |
| Local file does not exist | "Could not open file <path>: Not an existing file." | source/app/service-providers/documents/index.ts:2279 |
| External program or okular refuses | "Could not open %s: %s." with the address or path and the cause | source/app/util/authored-file-error.ts:46-47; source/app/util/attach-app-navigation-handlers.ts:36-61 |

- Both show as an error toast (section 1.10; source/app/service-providers/documents/index.ts:1166-1175; source/app/util/attach-app-navigation-handlers.ts:96-110).
- Causes on Linux: "error in command line syntax", "the item does not exist", "a required tool could not be found", "the action failed", "xdg-open ended with the exit code %s", "xdg-open ended with the signal %s" (source/app/util/open-path.ts:30-43, 76).

### 2.9 Tests

- e2e/follow-link-refused.spec.ts:150, 157 (refusals). e2e/markdown-rendering.spec.ts:108. test/editor-incremental-rendering.spec.ts:517. test/make-valid-uri.spec.ts. test/fetch-link-preview.spec.ts:83, 91. test/replace-links.spec.ts:112 and e2e/link-update-preview.spec.ts (retarget when a file moves).
- No spec covers the link menu, "Remove link" or the address tooltip.

## 3. Reference-style links and link definitions

### 3.1 Syntax

- `[text][label]`, `[text][]` and `[text]` are `Link` nodes (V/markdown.ts:1773-1814).
- A label has up to 999 characters and no unescaped `[` (V/markdown.ts:1863-1875).
- `[]` is not a link (V/markdown.ts:1752-1755).
- A second bracket that reads as a bracketed citation is not a label (V/pandoc/index.ts:105; V/markdown.ts:1801).
- Definition: `[label]: url "title"` (V/markdown.ts:585-660). The label needs a character that is not whitespace. The address is `<…>` or has no space. The title is in `"`, `'` or parentheses. It can go over several lines. It is recognised only at the start of a paragraph block (V/markdown.ts:713).

### 3.2 Rendered

- `[text][label]` and `[text][]`: only the text shows, as in section 2.2 (P/renderers/render-links.ts:59-70).
- `[text]`: the source always shows. It has 2 marks and no label (P/renderers/render-links.ts:59-61).
- The renderer does not test if the label has a definition (P/renderers/render-links.ts:42-70).
- Definition: the source always shows. No renderer handles `LinkReference` (P/renderers/render-links.ts:42-45).

### 3.3 When the source shows

- As section 2.3.

### 3.4 Gestures

- Click and Shift-click: as section 2.4.
- Mod-click or follow key on `[text][label]`: nothing opens. The link has no `URL` child (M/plugins/click-listeners.ts:100-109).
- Mod-click or follow key on the address of a definition: opens it (M/plugins/click-listeners.ts:64-67).

### 3.5 Hover

- On the link: the address comes from the definition with the same label (M/tooltips/hyperlinks.ts:48-63). Content as section 2.5.
- On a definition: its address (M/tooltips/hyperlinks.ts:64-69).
- No definition found: the source text of the link is used as the address (M/tooltips/hyperlinks.ts:71-75).

### 3.6 Right-click and edits

- The menu of section 2.6 (M/context-menu/link-image-menu.ts:43-76). A label without a definition gives no menu and a log entry (93-96).
- "Remove link" on the label of a definition removes the definition. On its address it does not (section 2.7).

### 3.7 Tests

- No spec covers reference-style links or definitions in the editor.

## 4. Autolinks

- Syntax: `<scheme:…>` and `<name@host>` (V/markdown.ts:1685-1696). A bare address in the text is not recognised (P/parser/markdown-parser.ts:233-237).
- Rendered: the source always shows, with `<` and `>`. No renderer handles `Autolink` (P/renderers/render-links.ts:42-45). The address has the class `cm-url` (P/theme/syntax.ts:139).
- Click: the caret goes to the clicked place (M/plugins/click-listeners.ts:122-125).
- Mod-click or follow key on the address: opens it (M/plugins/click-listeners.ts:64-67). An email address opens as `mailto:` (source/common/util/make-valid-uri.ts:66-70).
- Hover: as section 2.5. For an email address the tooltip shows only the address (CMD/fetch-link-preview.ts:45-47).
- Right-click: the menu of section 2.6. The item is "Copy email address" only when the address starts with `mailto:` (M/context-menu/link-image-menu.ts:115-123).
- Right-click on `<` or `>`: the default menu. The node there is not in the list of the link menu (M/plugins/default-context-menu.ts:41).
- Edit: "Remove link" changes nothing. The `URL` node of an autolink does not contain `<` and `>` (V/markdown.ts:1690-1695), and an address without brackets gives an empty change (M/util/links.ts:35-46).
- Tests: none.

## 5. Wikilinks

### 5.1 Syntax

- `[[target]]`, `[[target|title]]`, `[[target#heading]]`, `[[#heading]]` (V/pandoc/wikilinks.ts:44-115; source/common/util/wikilink-target.ts:25-31).
- The first `|` divides the contents (V/pandoc/wikilinks.ts:97-103). `zkn.linkFormat` sets the order: "link|title" (default) or "title|link" (V/pandoc/wikilinks.ts:85-88).
- The editor reads `zkn.linkFormat` one time, when its state is made (M/editor-extension-sets.ts:342-343). A changed setting needs a restart (docs/agents/wikilinks.md:29-38).
- The first `#` divides the target from the heading. Both parts are trimmed (source/common/util/wikilink-target.ts:25-31).
- Not a wikilink: a target with a newline, a carriage return, a form feed or a tab (V/pandoc/wikilinks.ts:89-91). Text in code is not a wikilink (source/common/util/wikilink-target.ts:33-37).
- `[[|a]]`: the whole contents, with the pipe, are the target (V/pandoc/wikilinks.ts:97-107).
- `[[a|]]`: the second part is empty (V/pandoc/wikilinks.ts:102).
- `![[x]]`: no code handles it as an embed (V/pandoc/wikilinks.ts:44-115). The source shows.

### 5.2 Rendered

- A chip with the class `wikilink-chip` and the attribute `data-wikilink-target` (M/renderers/render-wikilinks.ts:55-59). No icon.
- Label, first match (M/renderers/render-wikilinks.ts:110-117):
  1. The title.
  2. The target, and ` › heading` if there is a heading.
  3. The heading alone, for an empty target.
- The HTML title is the path of the target document. `[[#heading]]` has none (M/renderers/render-wikilinks.ts:55-59, 101-102).
- Text that touches the chip stays on the same row (P/renderers/base-renderer.ts:72-97, 163-178).

### 5.3 When the source shows

- Rule 1.2.
- Before the first resolution arrives (M/renderers/render-wikilinks.ts:93-97).
- When the target is missing or names more than one document (M/renderers/render-wikilinks.ts:103-106).

### 5.4 Resolution

- The window asks IPC `link-provider` / `resolve-wikilinks` with the source path and the targets (source/win-main/MainEditor.vue:2017-2042).
- After an edit it asks 200 ms later, and only if the set of targets changed (source/win-main/MainEditor.vue:2003-2007, 2031). It also asks when the workspace changes (source/win-main/MainEditor.vue:1998).
- `./`, `../` and absolute targets are read from the source document (source/common/util/wikilink-resolution.ts:128-193).
- Other targets are compared without case, in this order: id, path in the workspace, end of a path, alias, title. The first group with a match counts. More than one match is ambiguous (source/common/util/wikilink-resolution.ts:128-193).

### 5.5 Gestures

- Click, Shift-click: rule 1.3 (M/renderers/render-wikilinks.ts:63-78).
- Mod-click on the chip: opens the target (M/renderers/render-wikilinks.ts:63-78). Without an opener it selects the source.
- Mod-click or follow key on the source: opens the target (M/plugins/click-listeners.ts:69-79).
- Open is IPC `application` / `force-open` (source/win-main/MainEditor.vue:1283-1300). If `zkn.autoSearch` is on, a global search for the link text also starts (source/win-main/MainEditor.vue:1297-1299).

| State of the target | Result (CMD/force-open.ts) |
| --- | --- |
| Found | The document opens. With a heading that exists (case ignored), the editor goes to its line. No such heading: no jump, no message (34-41, 65-77). |
| Ambiguous | An error dialog. Title: "The link %s names more than one document". Text: the paths, one on each line (79-85). |
| Missing, no `/` in the target, `zkn.customDirectory` is a directory | A new file with the name of the target is made there (87-99). |
| Missing, other | Nothing happens. No message (87-99). |

- Pointer over the chip: a background tint. With Mod down: an underline (M/renderers/render-wikilinks.ts:141-148).

### 5.6 Hover

- Delay 100 ms (M/tooltips/file-preview.ts:220). IPC `application` / `file-find-and-return-meta-data` (62-65). No tooltip shows before the answer.
- Content for a found document, in order (M/tooltips/file-preview.ts:112-217):
  1. The title.
  2. A rule.
  3. "Generating preview…", then the rendered text of the document.
  4. A rule.
  5. "Word count: N", then "Modified: <date>" on the next line. The date uses `appLang`.
  6. Button "Open". It opens the document as section 5.5.
  7. Button "Open in a new tab", only if `system.avoidNewTabs` is true (187-207).
- After the content: "Ctrl+Click to open" or "Cmd+Click to open". The text " · Click to reveal source" follows only when the chip is drawn (M/tooltips/file-preview.ts:79-84; M/tooltips/link-gesture.ts:26-38).
- The preview is up to 10 lines or 300 characters without the front matter (CMD/file-find-and-return-meta-data.ts:77-92).
- Missing target: "File %s does not exist." Ambiguous target: "%s names more than one document: %s", with the paths divided by ", " (M/tooltips/file-preview.ts:87-93).
- The preview cannot be rendered: the source text of the preview, then "This preview could not be rendered: %s" (source/common/util/unrendered-preview.ts:23-33). The log gets "Could not render the preview of the linked document" (M/tooltips/file-preview.ts:144-151).
- The target is not a Markdown file: the main process throws "The wikilink target %s is not a Markdown file" (CMD/file-find-and-return-meta-data.ts:73-75). The tooltip code does not catch a failed call (M/tooltips/file-preview.ts:62-65). CodeMirror catches it and writes it to the console (node_modules/@codemirror/view/dist/index.js:1371-1380, 10775-10782). No tooltip and no message show. The main process writes the failure to its log (CMD/index.ts:704-711).

### 5.7 Right-click

- On the source and on the drawn chip: the target (never enabled), a separator, "Open link", "Copy link", "Remove link" ([issue 299](https://github.com/dzackgarza/zettlr-pandoc/issues/299)). "Remove link" leaves the title, or the target if there is no title.

### 5.8 Edits in place

- None. The code has no control on the chip that writes (M/renderers/render-wikilinks.ts:49-85).

### 5.9 Failures

- The resolution call fails: the log gets "Could not resolve the wikilinks" (source/win-main/MainEditor.vue:2005). The chips stay as they were.
- The open call fails: the log gets the error (source/win-main/MainEditor.vue:1283-1300), and an error toast shows its message (CMD/index.ts:695-722).

### 5.10 Configuration keys

`display.renderLinks`, `display.renderingMode`, `display.previewModeShowSyntaxWhenCursorIsAdjacent`, `zkn.linkFormat`, `zkn.autoSearch`, `zkn.customDirectory`, `system.avoidNewTabs`, `appLang`. No external service.

### 5.11 Tests

- e2e/wikilinks.spec.ts:123, 146, 167, 204. e2e/wikilinks-title-first.spec.ts:72, 93. e2e/jump-to-heading-while-loading.spec.ts:181, 192. e2e/chip-link-affordance.spec.ts:207, 229, 263, 277. e2e/shift-click-widgets.spec.ts:178, 208. e2e/preview-citation-failure.spec.ts:168. e2e/document-bibliography.spec.ts:302. e2e/drop-document-wikilink.spec.ts:71. e2e/inline-widget-line-breaks.spec.ts:242. test/wikilink-resolution.spec.ts:24. test/wikilink-reading.spec.ts:82.

## 6. Tags

- Syntax: `#` or `##`, then one or more letters, digits, emoji, `_` or `-`, then an optional `#` (P/parser/zkn-tag-parser.ts:22).
- The character before must be a space, a tab, a newline, `(`, `{`, `[`, or the tag starts the inline text (P/parser/zkn-tag-parser.ts:18, 33).
- The mark is only the first `#`. The name of `##tag` is `#tag`. A `#` at the end is part of the name (P/parser/zkn-tag-parser.ts:42-43).
- Rendered: the source always shows. It has the classes `cm-zkn-tag` (P/theme/syntax.ts:34) and `cm-zkn-tag-<name>` (M/plugins/tag-classes.ts:41-67). No icon.
- Click and Shift-click: no tag code handles them (M/plugins/click-listeners.ts:122-125).
- Mod-click or follow key: a global search for the name without the first `#` (M/plugins/click-listeners.ts:81-85; M/index.ts:510-512; source/win-main/MainEditor.vue:1302-1304).
- Hover: no tooltip. No tooltip source handles `ZknTag` (M/tooltips/file-preview.ts:45; M/tooltips/hyperlinks.ts:39).
- Right-click: the default menu (M/plugins/default-context-menu.ts:41-80).
- Edits in place, loading and failure states: none.
- Tests: none for the class or the gesture. e2e/rename-tag.spec.ts covers the rename of a tag.

## 7. Citations

### 7.1 Syntax

Textual (V/pandoc/citations.ts):

- `@key` and `-@key`, not directly after a word (345-390, 405-421).
- A key without braces: letters, digits and `_`. Between them one of `: . # $ % & + ? < > ~ / -` (115).
- `@{key}`: any characters except whitespace (708-722). `@{}` is not a citation (600).
- Composite: `@key [locator, suffix]` with one space. The bracket must not start with `@` or `-@` (734-742). If the bracket has no end, only the key is the citation (806-809).

Bracketed (V/pandoc/citations.ts):

- `[prefix @key locator suffix; prefix @key …]`. `;` divides the items (528-540).
- An item without a key: the whole bracket is not a citation (507-511). A bracket without an end is not a citation (678-680).
- `-` directly before `@` suppresses the author (560-569). `@` needs `[`, a space, `;` or `-` before it (571).
- The prefix is the text before the key, without the whitespace at its start (552-558).
- Locator: `{…}` (614-620, 659-668), or a label such as "p." (622-642), or digits or a roman numeral without a label (644-655). The labels are English, German and French (35-61).
- The rest is the suffix (669-675).
- Not a bracketed citation: a bracket followed by `{attributes}`, `[…]` or `(…)` (158-192, 688-693).

A cluster with a cross-reference key (section 8.1) is not drawn as a citation (M/renderers/render-citations.ts:297-298).

### 7.2 Rendered

- The text that the CSL style gives, with the class `citeproc-citation` (M/renderers/render-citations.ts:148-150, 238-240). No icon.
- Pandoc's reading of the source text decides the items (M/renderers/render-citations.ts:308-311). If Pandoc does not read the text as a citation, the source shows (M/renderers/render-citations.ts:308-311).
- A cluster whose keys are all a cross-reference prefix without a name, for example `[-@fig:]`, shows as text and does not use the library (M/renderers/render-citations.ts:196-234). The editor does not reach this code: Pandoc reads the key of `[-@fig:]` as `fig`, so it shows as an unknown key (7.4). Text for each item: "<prefix> #<label>" with a prefix, "#<label>" with a suppressed author, else "<type>. <label>". The items are divided by "; ".
- Text that touches the citation stays on the same row (P/renderers/base-renderer.ts:72-97, 163-178).

### 7.3 When the source shows

- Rule 1.2.
- Before the first Pandoc reading arrives (M/plugins/workspace-references-field.ts:88-94, 162; M/renderers/render-citations.ts:308-311).
- While Pandoc reads the document again, the last reading stays (M/plugins/workspace-references-field.ts:131-147). A citation with new text shows its source until the new reading arrives (M/renderers/render-citations.ts:308-311).
- A cluster with a cross-reference key, unless section 8 draws it (M/renderers/render-citations.ts:297-298).

### 7.4 Loading and failure

| State | What shows | Place |
| --- | --- | --- |
| Loading | The source text, class `citeproc-pending` | M/renderers/render-citations.ts:238-252 |
| No result (unknown key or library not loaded) | The source text, class `error` | M/renderers/render-citations.ts:151-154 |
| The render call fails (for example a style that cannot load) | The source text, class `error`, HTML title = the error message. The log gets "Citation preview IPC failed" | M/renderers/render-citations.ts:257-261 |
| Pandoc cannot read the citations of the document | The source text, class `error`, HTML title = the cause | M/renderers/render-citations.ts:187-194, 299-307 |

- Results are kept in a cache of 256 entries. An update of the library clears it (M/renderers/render-citations.ts:38-68). The citations are then drawn again (M/renderers/render-citations.ts:89-94; source/win-main/MainEditor.vue:517, 1475).
- The library of a document fails to load: the log gets "Could not update citation keys" (source/win-main/MainEditor.vue:520, 671, 1422, 1484).

### 7.5 Gestures

- Click, Shift-click: rule 1.3 (M/renderers/render-citations.ts:264).
- Mod-click on the drawn citation: selects the source, as a click does (M/renderers/render-citations.ts:264, 276-278).
- Mod-click or follow key on the source: no target. The key goes to the next binding (M/util/reference-navigation.ts:154-224; M/plugins/click-listeners.ts:117-120).

### 7.6 Hover

- Delay 500 ms (M/tooltips/citations.ts:133). Above the citation, for its whole range (77-80).
- "Loading…" first (84). Then the bibliography entry of each key, one time for each key (44-55, 104-121). IPC `citeproc-provider` / `get-bibliography`.
- No entry: "The library holds no entry of this citation, or the library is not loaded." (95-100).
- The call fails: "Could not fetch bibliography for citation." (123-126).
- No tooltip if one of the keys is a cross-reference key (73-75).

### 7.7 Right-click

Menu, in order (M/context-menu/citation-menu.ts:36-94):

| Item | Enabled | Action |
| --- | --- | --- |
| The rendered citation, or its source text (53-55, 63-73). Not present if it is blank | never | none |
| separator (71) | | |
| One item for each key. Label: the rendered citation of that key, or the key (48-52, 77-79). On darwin a second line "Open PDF for %s" (80) | always | Opens the PDF: IPC `application` / `open-attachment` (82-89) |

- The menu has no fixed label for "open PDF" on Linux and Windows (80).
- The render fails: no menu. The log gets "Could not render citation context menu" (56-59).
- The menu opens on the drawn citation (M/renderers/render-citations.ts:266-271) and on the source (M/plugins/default-context-menu.ts:48-54). A cluster of cross-references gets the menu of section 8.6.
- On a drawn citation with a Pandoc error: the same menu. The listener is of the text, not of the drawn citation (M/plugins/default-context-menu.ts).

Opening the PDF (CMD/open-attachment.ts):

- The first file that the library names and that exists (68-82).
- Else Better BibTeX of Zotero at `zotero.localServer` + `/better-bibtex/json-rpc`, method `item.attachments` (108-129). It takes the first PDF (153-165).
- Failure: "Could not open an attachment of %s: %s." (91), as an error toast (CMD/index.ts:695-722). Causes:
  - "the library names no file for it, and %s" (89)
  - "Zotero did not answer at %s: %s" (128)
  - "Better BibTeX gave no answer object" (132)
  - "Zotero answered: %s" (140)
  - "Better BibTeX gave an answer without a list of attachments" (150)
  - "Zotero has no PDF for it" (156)

### 7.8 Edits in place

- None. No control on the citation writes (M/renderers/render-citations.ts:186-274).

### 7.9 Services and configuration keys

- The library: the bibliography of the front matter. Else the bibliography of the Quarto book together with the main library. Else the main library (docs/agents/citations.md:3-17; source/win-main/MainEditor.vue:505-521, 1419-1432).
- `export.cslLibrary`, `export.cslStyle` (docs/agents/citations.md:78-83). `editor.citeStyle` (source/win-main/MainEditor.vue:846-866). `zotero.localServer`. `display.renderCitations`.
- External programs: Pandoc (the reading), Zotero with Better BibTeX (the PDF).

### 7.10 Tests

- test/editor-citation-locator-prefix.spec.ts:89. test/editor-citation-async.spec.ts:41, 88. test/editor-citation-cluster.spec.ts:103. test/pandoc-live-citations.spec.ts:5. test/pandoc-citation-parser-comprehensive.spec.ts. test/pandoc-citation-differential-oracle.spec.ts. test/editor-pandoc-div-multiline-citation.spec.ts. test/editor-widget-dom-reuse.spec.ts:33. test/citeproc-render-invariants.spec.ts:103. test/citeproc-unreadable-style.spec.ts:165. test/citeproc-library-parse-thread.spec.ts. test/citeproc-main-db-sentinel.spec.ts. test/quarto-editor-citation-resolution.spec.ts:147. test/open-attachment.spec.ts:144, 152. test/responsiveness-regressions.spec.ts:52.
- e2e/citation-style.spec.ts:114. e2e/unreadable-citation-style.spec.ts:180, 217, 258. e2e/citation-library-thread.spec.ts:202, 227, 236. e2e/document-bibliography.spec.ts:245. e2e/quarto-bibliography-union.spec.ts:90. e2e/citation-tooltip-unknown-key.spec.ts:126, 134. e2e/open-attachment-refused.spec.ts:96. e2e/preview-citation-failure.spec.ts.

## 8. Cross-references and reference chips

### 8.1 Syntax

- A citation cluster (section 7.1) whose keys have a reference family (M/renderers/render-reference-chips.ts:193-230).
- Key: prefix, then the first `:` or `-`, then a name that is not empty (source/types/common/references.ts:74-77, 107-125).
- Pandoc-crossref prefixes (source/common/util/pandoc-quick-reference.ts:24-60): `fig` Figure, `tbl` Table, `eq` Equation, `sec` Section, `lst` Listing.
- Theorem prefixes (source/common/util/pandoc-quick-reference.ts:133-152): `thm` Theorem, `lem` Lemma, `prop` Proposition, `cor` Corollary, `def` Definition, `rmk` Remark, `ex` Example, `conj` Conjecture, `clm` Claim, `obs` Observation, `qst` Question, `prob` Problem, `ass` Assumption, `warn` Warning, `exr` Exercise, `cons` Construction, `not` Notation, `conv` Convention.
- Quarto prefixes (source/common/util/pandoc-quick-reference.ts:156-162): `prp` is `prop`, `cnj` is `conj`, `exm` is `ex`, `rem` is `rmk`, `wrn` is `warn`.
- Any other prefix, for example `table:`, is a bibliography key (source/types/common/references.ts:107-125).

### 8.2 Rendered

- The source text of the cluster without its brackets. A chip replaces each `@key` (M/renderers/render-reference-chips.ts:111-149). Prefixes, locators, suffixes, punctuation and the `-` of a suppressed author stay as text.
- Chip label: the word and the number that an export of the document prints for the key, for example "theorem 1A.1", "fig. 1" or "eq. (2)". The LaTeX template of the document, the Project or the app decides them (`docs/agents/export.md`, "One numbering for each output"). `-@key` shows the number alone.
- A key whose definition has no number in the export, for example a heading that the template does not number, stays as source text.
- Classes and attributes: `reference-chip-cluster`, `reference-chip`, `data-reference-key`, `data-reference-family` (M/renderers/render-reference-chips.ts:109, 133-135). No icon.
- A key in braces, `@{fig:key}`, is drawn as `@fig:key` is. The chip replaces the braces too. A rename keeps the braces.

### 8.3 When the source shows

- Rule 1.2.
- Before the first workspace reference view arrives (M/renderers/render-reference-chips.ts:194-198).
- If one key of the cluster is a bibliography key (M/renderers/render-reference-chips.ts:207-213).
- If one key is missing or is defined more than one time (M/renderers/render-reference-chips.ts:215-221).

### 8.4 Gestures

- Click, Shift-click: rule 1.3 (M/renderers/render-reference-chips.ts:159-166).
- Mod-click on a chip: goes to the definition (M/renderers/render-reference-chips.ts:167-178). In a cluster, the key at the start of the cluster comes first if its text starts there. Then the key of the clicked chip, then the first key that resolves (M/util/reference-navigation.ts:178-193). For a cluster without brackets, the position is the start of the widget, so its own key is used (M/renderers/render-reference-chips.ts:171-172).
- No target: a Mod-click selects the source (M/renderers/render-reference-chips.ts:173-176).
- Mod-click or follow key on the source: goes to the definition of the key at that place (M/plugins/click-listeners.ts:91-95; M/util/reference-navigation.ts:178-208). A missing or duplicate key has no target.
- An unsaved document without a path has no target (M/util/reference-navigation.ts:295-298).
- Definition in the same file: the caret goes to its start, the view centres it, and its range has the color of a search match for a moment. Nothing is selected (M/plugins/jump.ts, `jumpTo`).
- Definition in another file: IPC `documents-provider` / `open-file` with `newTab: true` (M/util/reference-navigation.ts:331-347). The caret, the scroll position and the folds of the source are stored for "Go back" (M/util/reference-navigation.ts:110-129).

### 8.5 Hover

- Delay 500 ms (M/tooltips/references.ts:246). For each `@key` of its own (85-88, 106-108). Above (109).
- No tooltip: before the workspace view arrives, on a missing key, on a duplicate key (79-96).
- Content, in order (147-228):
  1. Type name and key (150-163).
  2. Path of the defining file. Then " § " and the section, if there is one (165-179).
  3. Project status, only if the project roots are known (206-217): "This file", "In current Project", "Not included in current Project", "Another Project" or "Outside any Project" (source/common/pandoc-util/project-reference-status.ts:328-341).
  4. Excerpt of the definition (181-190). The source text shows first, then the rendered text (M/util/reference-preview.ts:47-70).
  5. Button "Expand". It changes to "Collapse" (192-199). These words are not translated.
  6. "Ctrl+Click to go to definition" or "Cmd+Click to go to definition". The text " · Click to reveal source" follows only when the chip is drawn (221-226; M/tooltips/link-gesture.ts:26-38).
- The excerpt cannot be rendered: its source, then "This preview could not be rendered: %s" (source/common/util/unrendered-preview.ts:23-33). The log gets "Could not render the reference excerpt" (M/util/reference-preview.ts:47-70).

### 8.6 Right-click

- On the source and on the drawn chip: the source of the reference (never enabled), a separator, "Go to definition" (one item for each label of a cluster), "Copy reference", "Remove reference" ([issue 299](https://github.com/dzackgarza/zettlr-pandoc/issues/299)).

### 8.7 Edits in place

- None. No control on the chip writes (M/renderers/render-reference-chips.ts:107-182).

### 8.8 Failures

- Missing key: the source shows. The Problems view lists the warning "Undefined reference `@key`." with the rule `reference/missing-workspace-definition` (e2e/reference-diagnostics.spec.ts:169-176).
- Duplicate key: the source shows. The Problems view lists the error "`#key` is defined more than once" in each defining document, with the rule `reference/duplicate-workspace-definition` (e2e/reference-diagnostics.spec.ts:159-184).
- These two texts come from the external linter Flowmark (M/diagnostics/markdown-diagnostic-plugins.ts:35-51). They are not in this repository. The test is the source here. The marks on the text: [checks.md](checks.md).
- The open of the defining file fails: the log gets "Following the reference failed" (M/util/reference-navigation.ts:348-350). An error toast shows the cause (source/app/service-providers/documents/index.ts:1166-1175).
- An update of the workspace view fails: "Could not update workspace reference entries" (source/win-main/MainEditor.vue:530-537).

### 8.9 Configuration keys

- `display.renderCitations`, `display.renderingMode`, `display.previewModeShowSyntaxWhenCursorIsAdjacent`; `zkn.linkFormat` for the excerpt (M/tooltips/references.ts:190). No network service.

### 8.10 Tests

- test/editor-reference-chips.spec.ts:213. test/reference-navigation.spec.ts:214, 239, 261, 283, 308, 334, 374, 403. test/reference-hover.spec.ts:87. test/reference-hover-project-status.spec.ts:147. test/reference-numbering.spec.ts:50. test/extract-references.spec.ts. test/editor-reference-completion.spec.ts.
- e2e/cross-reference-hover.spec.ts:108, 123. e2e/reference-diagnostics.spec.ts:140, 155, 187. e2e/reference-unsaved-text.spec.ts:202. e2e/preview-citation-failure.spec.ts:144. e2e/chip-link-affordance.spec.ts:207. e2e/shift-click-widgets.spec.ts:178.

### 8.11 Completion of a label

- The list opens while the author types after `@`: at the start of a line, or after a space, `[`, `(` or `-` (M/autocomplete/citations.ts:132-151). It has the citations of the library, then the labels of the workspace (M/autocomplete/references.ts).
- An option has an icon, the key, the detail, and the column `[Ref]` (M/autocomplete/completion-presentation.ts:215-240). The detail is the name of the family, " — " and the title, or the name alone without a title (M/autocomplete/references.ts).
- The typed text selects an option if the key has its letters in that order, without regard to case (CodeMirror filters the list).
- The panel beside the selected option has the detail, then the excerpt of the definition as in section 8.5, item 4, then the button "Pandoc quick reference…" (M/autocomplete/references.ts). The excerpt that cannot be rendered: section 8.5.
- The choice puts the key in place of the typed text. It adds no bracket (M/autocomplete/references.ts).
- Words of the document can stand in the same list, with the column `[Buffer]`.
- Keys: Tab accepts if `editor.autocompleteWithTab` is on, Enter if `editor.autocompleteWithEnter` is on; the shortcuts `autocomplete-invoke` and `autocomplete-accept` open the list and accept (M/keymaps/default.ts:187-214, 403-404).
- A label of another Project shows and cannot be inserted. The insertion of a label whose file the active Project does not list adds that file to the Project and says so in a toast (M/autocomplete/references.ts).
- Tests: test/editor-reference-completion.spec.ts, test/editor-reference-completion-help.spec.ts, test/editor-reference-completion-project-status.spec.ts, test/completion-presentation.spec.ts, e2e/reference-completion.spec.ts:213, 225, 238, 259.

## 9. Reference definitions and their badges

### 9.1 Syntax

- An attribute block with an id that has a family: `{#fig:key}` on a figure, a table caption, an equation, a heading or a listing (source/types/common/references.ts:188-235).
- A fenced div of a theorem family (source/types/common/references.ts:188-235). A proof div is never a definition.

### 9.2 Rendered

- The badges do not hide any text of the author (M/renderers/render-reference-definitions.ts:1-69).
- At the end of the line of the definition (M/renderers/render-reference-definitions.ts:243-257):
  1. `reference-definition-badge`: the key, with `data-reference-key`.
  2. `reference-count-badge`: "1 reference" or "N references", also "0 references", with `data-citing-count`. These words are not translated.
- N is the number of uses in the workspace (M/renderers/render-reference-definitions.ts:360-371).
- The badges take room at the end of the line. If the line has no room, they go to a row of their own (M/renderers/render-reference-definitions.ts:1-69).
- A line whose end another renderer replaced has no badges (M/renderers/render-reference-definitions.ts:1-69).
- The layer has `aria-hidden` (M/renderers/render-reference-definitions.ts:286).

### 9.3 When they show

- Always, wherever the caret is (M/renderers/render-reference-definitions.ts:373-381).
- Not before the first workspace view arrives (M/renderers/render-reference-definitions.ts:356-358).
- The place moves with an edit (M/renderers/render-reference-definitions.ts:311-320).

### 9.4 Gestures

- Click on the count badge: opens the overlay "Reference uses" (M/renderers/render-reference-definitions.ts:258-265; M/index.ts:459-461; source/win-main/MainEditor.vue:1309-1311; source/win-main/launcher/ReferenceSearchView.vue:239).
  - No use: "No uses of this reference were found" (source/win-main/launcher/ReferenceSearchView.vue:60).
  - A selected use opens its file with `newTab: false` and puts the caret at the start of its range. Nothing is selected (M/plugins/jump.ts).
- Click on the key badge: the badge takes no pointer events (M/renderers/render-reference-definitions.ts:567-608).
- Shift-click, Mod-click: no code of their own (M/renderers/render-reference-definitions.ts:243-265).
- Hover: no tooltip. Right-click: no menu of its own (M/renderers/render-reference-definitions.ts:243-265).

### 9.5 Edit of a key: the rename offer

- The offer opens when the caret leaves the id of a definition after the id changed (M/plugins/reference-key-edit-prompt.ts:129-155). One change gives one offer. If the author restores the old key, there is no offer.
- Popup at the id, in order (source/win-main/MainEditor.vue:1764-1795):
  1. `Rename "%s" to "%s" across the workspace…`
  2. "Keep this edit only". It does nothing more.
- The first item puts the old key back in the editor and asks for the preview (source/win-main/MainEditor.vue:1823-1856).
- The preview dialog has the title "Rename reference" and the text "Each use of the reference gets the new key. Nothing changes until you apply." (source/win-main/MainEditor.vue:51-57). It shows the old key, "→", the new key, the totals, and each changed line before and after (source/win-main/MainEditor.vue:58-64; source/common/vue/WorkspaceEditPreviewDialog.vue:13-47).
- Buttons: "Cancel", "Apply" (source/common/vue/WorkspaceEditPreviewDialog.vue:49-65). Cancel, or a press on the backdrop, puts the typed key back (source/common/vue/WorkspaceEditPreviewDialog.vue:5; source/win-main/MainEditor.vue:1862-1883).
- Apply writes all documents (source/win-main/MainEditor.vue:1893-1905). Then "Renamed %s to %s across %s documents." shows for 8000 ms with the button "Undo" (source/win-main/MainEditor.vue:1918-1928). "Undo" undoes the rename of the whole workspace (source/win-main/MainEditor.vue:1939-1961).

| Failure | Message | Place in source/win-main/MainEditor.vue |
| --- | --- | --- |
| New key is not valid | `Cannot rename: "%s" is not a valid reference key.` | 1736-1755 |
| Family changes | `Cannot rename: the reference type cannot change from "%s:" to "%s:".` | 1736-1755 |
| New key exists | `Cannot rename: %s is already defined in %s.` | 1736-1755 |
| Old key not found | `Cannot rename: %s is not defined anywhere in this workspace.` | 1736-1755 |
| Preview call fails | "Workspace rename failed: <cause>" (source/common/util/run-recoverably.ts:59-75) | 1780-1782, 1844-1847 |
| Apply call fails | The same message, and a toast with the cause alone (CMD/index.ts:695-722) | 55 |
| A document changed before Apply | "Rename aborted: %s changed concurrently. No document was modified." | 1907-1916 |
| Nothing to undo | "Nothing to undo: no workspace rename is pending." | 1939-1961 |
| A document changed before Undo | "Undo aborted: %s changed after the rename. No document was modified." | 1939-1961 |
| Undo call fails | A toast with the cause alone (CMD/index.ts:695-722). The log gets "Workspace rename undo failed" | 1925 |

- After a successful undo: "Workspace rename undone." (source/win-main/MainEditor.vue:1939-1961).
- After a refused, failed or cancelled preview, the typed key goes back into the editor, if the definition still has the old key (source/win-main/MainEditor.vue:1844-1853, 1862-1868).

### 9.6 Make a label: "Create reference label…"

- Item of the default menu. It is present only on an object that can have a label and has none (M/context-menu/reference-label-item.ts:34-47; M/plugins/create-reference-label.ts:203-213).
- Objects: a fenced div of a theorem family, a `#` heading, an underlined heading of level 1 or 2, an image, a fenced code block, a display equation (M/plugins/create-reference-label.ts:94-114).
- The command `createReferenceLabel` does the same at the caret (M/plugins/create-reference-label.ts:520-522; M/commands/editor-commands.ts:51).
- The dialog (source/win-main/CreateReferenceLabelDialog.vue): heading "Create %s label" (13), the fixed prefix (15), an input with the name "Label key" (16-23), the buttons "Cancel" and "Create label" (31-42).
- The start value is at most 4 words of the title, in lower case with `-` between them. It is empty for an equation and for a div without a title (M/plugins/create-reference-label.ts:162-170).
- The separator is `:`. It is `-` for figure, table, equation, section and listing in a Quarto project (source/types/common/references.ts:99-105).
- Messages of the input: "Enter a label key", "%s is already defined in this workspace", "%s is available" (source/win-main/CreateReferenceLabelDialog.vue:122-130). "Create label" is disabled for an empty or a used key (118-120).
- Enter confirms. Escape or a press on the backdrop closes (source/win-main/CreateReferenceLabelDialog.vue:5, 153-161).

| Object | Written (M/plugins/create-reference-label.ts) |
| --- | --- |
| Div with braces | ` #key` before `}` (246-262) |
| Div `::: theorem` | `{.theorem #key}` (265-278) |
| Heading | ` {#key}`, or the id in the block that is there (281-307) |
| Image | `{#key}` after `)` (309-322) |
| Display equation | ` {#key}` (324-332) |
| Code block | The id in the braces, or `{.lang #key}`, or `{#key}` (334-371) |

- The write is one dispatch (source/win-main/MainEditor.vue:1354-1365). Undo: section 1.7.
- Then `@key` goes to the clipboard, and "Created %s — %s copied to the clipboard." shows (source/win-main/App.vue:546-590).
- The dialog cannot open: "Loading workspace references failed: <cause>" as a toast if the snapshot call fails (source/win-main/App.vue:514-518; source/common/util/run-recoverably.ts:59-75). Else the log gets "Could not open the create-reference-label dialog" (source/win-main/App.vue:534), and a toast shows the cause (CMD/index.ts:695-722).
- Failures after the confirmation, as error toasts (source/win-main/App.vue:546-590):
  - "Created %s. The clipboard copy failed."
  - "No label created: the target gained a label while the dialog was open."
  - "No label created: the target no longer exists in the document."

### 9.7 Tests

- Badges: test/editor-reference-badges.spec.ts:141, 167, 190, 203, 218, 240. e2e/reference-unsaved-text.spec.ts:139, 145, 154. e2e/titled-fenced-divs.spec.ts. e2e/document-open.spec.ts.
- Rename: e2e/reference-rename-preview.spec.ts:129, 170, 216. e2e/reference-diagnostics.spec.ts:187.
- Label: test/reference-create-label.spec.ts:117. test/reference-create-label-confirm.spec.ts:101, 157, 178. e2e/quarto-reference-label.spec.ts:166, 184, 209, 227, 242.

## 10. Footnotes

### 10.1 Syntax (V/pandoc/footnotes.ts)

- Reference: `[^label]`. The label has no whitespace, `^`, `[` or `]` (27, 93-148).
- Inline note: `^[text]` with balanced brackets. Brackets in code and math do not count (51-83). It is not a note if `(`, `[` or valid `{attributes}` follow (109-112).
- Body: `[^label]:` at the start of a line, then whitespace or the end of the line (31). It is recognised at the top level of the document only (156).
- More lines of a body have 4 spaces or a tab (181-189). A new body line ends the paragraph of the body before it (172-178).

### 10.2 Rendered (P/renderers/render-emphasis.ts:138-146)

- `[^label]`: only the label shows. `^[text]`: only the text shows.
- Label of a body: `[^` and `]:` are hidden. The label shows.
- There is no number and no icon in the text. The classes are `footnote`, `footnote-ref` and `footnote-ref-label` (P/theme/syntax.ts:27-29).
- Lines of a body have the class `cm-footnote-body`, with `-first` on the first line and `-last` on the last (M/plugins/footnote-background.ts:31-57). A body of one line has only `-first` (48-49). They do not depend on the caret.
- Gutter: an arrow icon beside each body line, with the HTML title "Go to footnote reference" (M/plugins/footnote-gutter.ts:25-34). It uses the text pattern `^(\[\^.+?\]):`, also in code blocks (42, 52-59). Without a match the gutter has no width (48-50).

### 10.3 When the source shows

- Rule 1.2, on the range of the reference, the inline note or the body label (P/renderers/render-emphasis.ts:82-85).

### 10.4 Gestures

- Click, Shift-click on the text: no footnote code handles them (M/plugins/click-listeners.ts:122-125).
- Mod-click or follow key on `[^label]`: the caret goes to the start of the text of the body, and the view centres it. The body has the color of a search match for a moment. Nothing is selected (M/util/reference-navigation.ts, `jumpTo` in M/plugins/jump.ts).
- No body, or an inline note: nothing happens. No message (M/util/reference-navigation.ts:236-238, 262-264).
- Click on the gutter icon: the caret goes behind the first text `[^label]` in the document. Nothing is selected (M/plugins/footnote-gutter.ts). That can be the body itself, if the body comes before the reference.

### 10.5 Hover (M/tooltips/footnotes.ts)

- Delay 100 ms (138). Only on `[^label]` (77-85). Above (94-97).
- Content: the rendered body with its label (104-111). Then the button "Edit" (122-124). "Edit" goes to the body as the follow key does (section 10.4).
- No body: "No footnote text found." and no button (104-105, 118-120).
- The body cannot be rendered: its source, then "This preview could not be rendered: %s" (112-115; source/common/util/unrendered-preview.ts:23-33). The log gets "Could not render the footnote".
- If two bodies have the same label, the last one shows (36-69).
- There is no loading text (98-116).

### 10.6 Right-click

- The default menu (M/plugins/default-context-menu.ts:41-80).

### 10.7 Edits in place

- "Insert footnote": Mod-Alt-F (mac Mod-Alt-R), and the menu (source/common/commands/command-registry.ts:114-123). It inserts `[^n]` at the start of the selection, or after the footnote that the caret is in. It inserts `[^n]: ` in the order of the bodies. It changes the numbers of the later numeric notes. The caret goes to the new body (M/commands/footnotes.ts:33-161). One dispatch. Undo: section 1.7.
- Backspace directly after a footnote, with no selection: selects the whole footnote first (M/commands/footnotes.ts:174-187; M/keymaps/default.ts:236).

### 10.8 Configuration keys

- `renderEmphasis` and `display.renderingMode` (P/index.ts:45-54). `zkn.linkFormat` and the library of the document for the tooltip (M/tooltips/footnotes.ts:88-108). No external service.

### 10.9 Tests

- test/editor-footnote-ref-label.spec.ts:41, 45, 49. test/editor-footnote-background.spec.ts:55, 67, 72, 84. test/reference-navigation.spec.ts:239, 403. e2e/preview-citation-failure.spec.ts:156. test/toolbar-commands.spec.ts and test/command-launcher.spec.ts (the command only).
- No spec covers the gutter, "Edit", the new numbers of "Insert footnote", or the Backspace rule.

## 11. Table of contents field

- The field draws nothing in the text (M/plugins/toc-field.ts:158-272).
- An entry has the line, position, text, level, rendered level and id (M/plugins/toc-field.ts:158-183).
- Only headings at the top level and in fenced divs count (M/plugins/toc-field.ts:207-214).
- The id is the `{#id}` at the end of the heading, else the identifier that Pandoc makes (M/plugins/toc-field.ts:113-156, 236-244). A second use gets `-1`, a third `-2`. An empty identifier becomes `section`.
- It is made again at each change of the document (M/plugins/toc-field.ts:260-272). The parser gets up to 1000 ms. After that, the part that is parsed counts (M/plugins/toc-field.ts:200-203).
- It has no click, tooltip, menu, edit, loading text or failure message (M/plugins/toc-field.ts:158-272).
- Users of the field: `#id` links (M/util/open-markdown-link.ts:53-61), the outline of the window (M/index.ts:1302-1304; source/win-main/MainEditor.vue:1247, 1279), the move of a section (M/index.ts:844-848), the completion of headings (M/autocomplete/headings.ts:33).
- Tests: test/editor-heading-identifiers.spec.ts:80, 85. test/move-section.spec.ts. test/pandoc-deep-headings.spec.ts. test/quarto-semantic-integration.spec.ts. e2e/document-bibliography.spec.ts:268. e2e/preview-citation-failure.spec.ts:180.

## 12. Overview of delays and gestures

| Construct | Click | Mod-click | Hover delay | Right-click |
| --- | --- | --- | --- | --- |
| Inline link | caret | opens the address | 1000 ms | link menu |
| Reference-style link | caret | nothing | 1000 ms | link menu |
| Autolink | caret | opens the address | 1000 ms | link menu |
| Wikilink chip | selects the source | opens the target | 100 ms | link menu |
| Tag | caret | global search | none | default menu |
| Citation | selects the source | selects the source | 500 ms | citation menu |
| Reference chip | selects the source | goes to the definition | 500 ms | reference menu |
| Count badge | overlay of uses | as click | none | none of its own |
| Footnote reference | caret | goes to the body | 100 ms | default menu |

Places: sections 2 to 10.

## 13. Default context menu

Order (M/context-menu/default-menu.ts:138-289; labels from source/common/commands/editing-menu-items.ts:44-126):

1. Extra items: the annotation item, "Create reference label…", then a separator. Only if they apply.
2. On a misspelled word: "Add to dictionary", separator, the suggestions or a disabled "No suggestions", separator.
3. "Add to prose completion dictionary" and a separator. Only if it applies.
4. "Bold", "Italic", separator.
5. "Link", "Bullet list", "Numbered list", "Task list", "Block quote", "Table" with a submenu "%s rows × %s columns" (2 to 4 each), separator.
6. "Cut", "Copy", "Copy as HTML", "Paste", "Paste without style", separator.
7. "Select all", separator.
8. "Transform" with a submenu.

Tests: e2e/editor-context-menu.spec.ts:190, 211, 266, 308.

## 14. Points that the reading left open

The packaged application settled each point that a text can show. The case of [cases.json](../../../packages/pandoc-editor/comparison/cases.json) that holds the result is in the last column.

| # | Point | Result in the application | Case |
| --- | --- | --- | --- |
| 1 | `![[x]]` (5.1) | The source shows. No chip, no image. | `wikilinks.embed` |
| 2 | Right-click on a drawn wikilink chip and on a drawn reference chip (5.7, 8.6) | The menu of the source opens on the drawn chip too ([issue 299](https://github.com/dzackgarza/zettlr-pandoc/issues/299)). | `wikilinks.menu-chip`, `references.menu-chip` |
| 2 | Right-click on `[-@fig:]` (7.7) | It is drawn as an unknown key, so the citation menu opens: `[-@fig:]`, `fig`. | `citations.menu-type` |
| 2 | Right-click on a citation with a Pandoc error (7.7) | No text gives this state, because Pandoc reads only the citations (source/app/service-providers/workspace-edits/pandoc-citations.ts:97-133). | None |
| 3 | "Remove link" on an autolink (4) | The text does not change. | `autolinks.remove` |
| 4 | A cluster with `@{fig:key}` (8.2) | At the reference revision it stopped the application ([issue 257](https://github.com/dzackgarza/zettlr-pandoc/issues/257)). It is now drawn as the form without braces. | `references.braces`, `references.braces-mod-click` |
| 5 | Text and set of the Flowmark findings on references (8.8) | They belong to the cases of [checks.md](checks.md). | None here |
