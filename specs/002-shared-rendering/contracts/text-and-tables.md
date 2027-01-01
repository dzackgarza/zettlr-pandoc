# Contract: text, tables, equations, code, review marks and view modes

Reference: zettlr-pandoc at commit `4080d325fa4e130389bb30911b8ce03689a26052`. Taken by reading code. No build, test or run of the app was made.

Path prefixes used below:

| Prefix | Path in the repository |
| --- | --- |
| P/ | packages/pandoc-editor/src/ |
| M/ | source/common/modules/markdown-editor/ |
| V/ | vendor/lezer-markdown-pandoc/src/ |
| EC/ | source/win-main/editor-collaboration/ |
| DS/ | source/app/service-providers/documents/ |

"No test found" means: no hit of the function, class or label name in e2e/*.spec.ts and test/**/*.spec.ts. "Inference" marks a conclusion from code that was not run.

## 1. Rules that hold for many constructs

### 1.1 Which renderers run

- `markdownRenderers(config)` always adds the code renderer. With `renderingMode === "raw"` it adds nothing else (P/index.ts:45-47).
- In "preview" it adds, in this order: links (`renderLinks`), task boxes (`renderTasks`), headings (`renderHeadings`), emphasis and block quotes (both `renderEmphasis`), horizontal rules (`renderHorizontalRules`) (P/index.ts:48-52).
- In "preview" the app adds YAML frontmatter, mermaid and TikZ always; images (`renderImages`), wikilinks (`renderLinks`), equations (`renderMath`), citations, reference chips and reference definitions (`renderCitations`), tables (`renderTables`), iframes (`renderIframes`), Pandoc divs, spans and attributes (`renderPandoc`) (M/renderers/index.ts:53-78).
- A configuration update rebuilds the renderer set only when the set changes (M/renderers/index.ts:84-103).
- YAML frontmatter, mermaid, TikZ, images, wikilinks, citations, reference chips and iframes are not in this part.

### 1.2 Configuration keys

| Application key | Editor key | Default | file:line of the map | file:line of the default |
| --- | --- | --- | --- | --- |
| `display.renderingMode` | renderingMode | "preview" | source/win-main/MainEditor.vue:853 | M/util/configuration.ts:94-159 |
| `display.previewModeShowSyntaxWhenCursorIsAdjacent` | same name | true | source/win-main/MainEditor.vue:851 | same |
| `display.renderCitations` | renderCitations | true | source/win-main/MainEditor.vue:852 | same |
| `display.renderLinks` | renderLinks | true | source/win-main/MainEditor.vue:856 | same |
| `display.renderMath` | renderMath | true | source/win-main/MainEditor.vue:857 | same |
| `display.renderTasks` | renderTasks | true | source/win-main/MainEditor.vue:858 | same |
| `display.renderHTags` | renderHeadings | true | source/win-main/MainEditor.vue:859 | same |
| `editor.enableTableHelper` | renderTables | true | source/win-main/MainEditor.vue:860 | same |
| `display.renderEmphasis` | renderEmphasis | true | source/win-main/MainEditor.vue:861 | same |
| `display.renderPandoc` | renderPandoc | true | source/win-main/MainEditor.vue:862 | same |
| `display.renderHorizontalRules` | renderHorizontalRules | true | source/win-main/MainEditor.vue:863 | same |
| `editor.boldFormatting` | boldFormatting | "**" | source/win-main/MainEditor.vue:843 | same |
| `editor.italicFormatting` | italicFormatting | "_" | source/win-main/MainEditor.vue:844 | same |
| `editor.highlightFormatting` | highlightFormatting | "==" (other value "span") | source/win-main/MainEditor.vue:845 | same |
| `muteLines` | muteLines | true | source/win-main/MainEditor.vue:846 | same |
| `editor.readabilityAlgorithm` | readabilityAlgorithm | "dale-chall" | source/win-main/MainEditor.vue:848 | same |
| `editor.showWhitespace` | highlightWhitespace | false | source/win-main/MainEditor.vue:874 | same |
| `editor.showMarkdownLineNumbers` | showMarkdownLineNumbers | false | source/win-main/MainEditor.vue:875 | same |
| `display.theme` | theme | "berlin" | source/win-main/MainEditor.vue:873 | same |
| `darkMode`, dark mode of the editor | darkMode, darkModeEditor | false, "match" | source/win-main/MainEditor.vue:871-872 | same |
| `zkn.linkFormat` | zknLinkFormat | "link\|title" | source/win-main/MainEditor.vue:864 | same |
| `shortcuts.editor` | shortcuts | [] | source/win-main/MainEditor.vue:877-879 | same |

- readabilityMode, typewriterMode, metadata, linkPreference and margins belong to the editor, not to the application configuration (M/util/configuration.ts:185-188). Test: test/editor-configuration-ownership.spec.ts:123.
- The defaults are those of the editor module. The defaults of the application configuration were not compared.

### 1.3 When the source shows

- Config-adjacent rule. With `previewModeShowSyntaxWhenCursorIsAdjacent` true, the source of a range shows when a selection range touches it, edges included: `range.to >= from && range.from <= to`. With false, a cursor on an edge does not reveal: `range.to > from && range.from < to` (P/util/range-in-selection.ts:32-43).
- Each range of a multiple selection counts (P/util/range-in-selection.ts:32-43).
- A review suggestion that touches the range also shows the source, independent of the selection (P/util/range-in-preview-suppression.ts:108-119; which suggestions: M/plugins/review-chunks.ts:190-206, see 17).
- More than one suppression host raises `preview suppression takes one host, received N` (P/util/range-in-preview-suppression.ts:60).
- No preview configuration raises `The renderers require the preview configuration of the host.` (P/util/configuration.ts:15).
- "Always-adjacent rule" below means: edges reveal whatever the key says.
- Widgets are computed again on a change of the document, viewport, selection, syntax tree or review (P/renderers/base-renderer.ts:400-413).

### 1.4 Click, Shift-click

- Widgets that use `clickToEdit`: mousedown of the primary button shows the source and puts the caret into it, between its marks, at the character that is then at the clicked point or at the closest one. Nothing is selected. The other buttons do nothing in this handler (P/renderers/click-to-edit.ts). The editor gets the focus and scrolls the caret into view (P/renderers/reveal-rendered-source.ts, `placeCursorInRenderedSource`).
- The caret then touches the range, so the source stays shown (1.3).
- Shift-click keeps the anchor of the main selection. The head goes to the start of the source when the anchor is at or after its end, else to the end of the source (P/renderers/reveal-rendered-source.ts:59-75).
- Contract: docs/agents/shared-markdown-editor.md:16-25.
- Tests: e2e/shift-click-widgets.spec.ts:170,178,186,194,208; e2e/math-click-to-edit.spec.ts:127,151,193.

### 1.5 Mod-click

- Mod is Meta on macOS and Ctrl on the other platforms (M/plugins/click-listeners.ts:126-142).
- mousedown with Mod follows the link at the position. With no link there, the handler does nothing (M/plugins/click-listeners.ts:59-110,126-142).
- Targets: URL; wikilink; tag (opened with its text after the mark); reference and footnote navigation; URL of the enclosing link (M/plugins/click-listeners.ts:59-110).
- F12 (`nav-follow-link`) does the same at the cursor (M/plugins/click-listeners.ts:117-120; source/common/commands/command-registry.ts:286-291).
- `#id`: finds the heading, without regard to case, puts the caret at the start of its line, and centres it. Nothing is selected. No match: nothing (M/util/open-markdown-link.ts:36-60).
- Local file: opens in the app (M/util/open-markdown-link.ts:84-90). Other addresses: `window.location.assign`, which the main process stops and opens outside (M/util/open-markdown-link.ts:93; source/app/util/attach-app-navigation-handlers.ts:96-110). `#page=N` on a file starts `okular --page N path` (source/app/util/attach-app-navigation-handlers.ts:39-48).
- Failure text: `Could not open %s: %s.` (source/app/util/attach-app-navigation-handlers.ts:39-61; source/app/util/open-path.ts:134-143). Causes: "error in command line syntax", "the item does not exist", "a required tool could not be found", "the action failed", "xdg-open ended with the exit code %s", "xdg-open ended with the signal %s" (source/app/util/open-path.ts:30-43,76).
- Contract: docs/agents/commands-keys-menus.md:45-66. Tests: e2e/follow-link-key.spec.ts:174-208; e2e/follow-link-refused.spec.ts:150,157.

### 1.6 Right-click

- Widgets with their own menu: equations (3) and tables (2). All other text and marks in this part use the default menu (24).

### 1.7 Undo

- The editor uses `history()` with its defaults (M/editor-extension-sets.ts:227). A change without a `userEvent` joins the previous undo step only when the two changes are adjacent and less than 500 ms apart (node_modules/@codemirror/commands/dist/index.js:488-512). Else it is its own step.

### 1.8 Read-only

- No use of `readOnly` or `editable` was found under M/. Only source/common/vue/CodeEditor.vue:83-122 has one. The code has no read-only case for any construct below.

### 1.9 Loading and reload

- Constructs past the parsed part of the document show as source until the parser gets there: docs/agents/shared-markdown-editor.md:27-86. Tests: test/editor-incremental-rendering.spec.ts:125-187,517-551.
- A reload keeps the caret, scroll and folds. Folds past the end are dropped (M/index.ts:580-640). Test: e2e/remote-change-keeps-place.spec.ts:198,289.

### 1.10 Wrapped lines

- Wrapped lines of a list item or quote align with the text after the mark (P/plugins/visual-indent.ts:24-28,100-107). Not for fenced code (P/plugins/visual-indent.ts:50-53).
- Tests: test/editor-visual-indent-measure.spec.ts:20; test/editor-widget-indent.spec.ts:98,120,138.

## 2. Tables

### 2.1 Syntax

- Recognised as a pipe table: a header row and, on the next line, a delimiter row. The header must start a new block (V/pandoc/tables.ts:287-292).
- Each delimiter cell matches `^\s*:?-+:?\s*$`. Delimiter cells split at `|` or `+` (V/pandoc/tables.ts:182-194).
- Outer pipes are optional. A table with one column needs an outer pipe (V/pandoc/tables.ts:175-177,192).
- Pipes in code, math, inline HTML, raw LaTeX and after a backslash do not separate cells (V/pandoc/tables.ts, `pipeChunkEnd`, after Pandoc's `pipeTableRow`). A `<` or a `$` that begins neither HTML nor math is text, and a pipe after it separates cells.
- The table ends before the first line without a separating pipe (V/pandoc/tables.ts:265-271).
- Grid tables (`+---+`) are parsed (V/pandoc/tables.ts:300-712) but never rendered (M/table-editor/widget.ts:326-333).
- Each row of a pipe table gets the number of cells of the delimiter row, as in Pandoc: extra cells are not shown and missing cells are empty (source/common/modules/markdown-utils/markdown-ast/parse-table-node.ts:352-374). The source keeps the extra cells.
- Tests: test/pandoc-table-differential-oracle.spec.ts:178,184,204.

### 2.2 Rendered state

- A block widget replaces the whole table: `div.cm-table-editor-widget-wrapper` with a `<table>` (M/table-editor/widget.ts:167-201,336-341).
- Header cells are `th`, the others `td`. Alignment comes from the delimiter row; no alignment shows left (M/table-editor/widget.ts:603-612; M/table-editor/index.ts:119).
- Cell content is rendered as sanitised HTML. An empty cell shows a space (M/table-editor/widget.ts:411-455). A character after a backslash shows without the backslash, so `\|` shows `|`; a `<` that begins no HTML shows as it is (P/markdown-utils/markdown-to-html.ts).
- A cell with a citation shows the citation source until the citation provider answers (M/table-editor/widget.ts:403-455).
- The controls on hover are in 2.6.

### 2.3 When the source shows

- Never through the cursor or selection. The cell that holds the main selection becomes an editor of its source; the other cells stay rendered (M/table-editor/widget.ts:357-362,617-658).
- The full source shows when `editor.enableTableHelper` is off, in raw mode (M/renderers/index.ts:53-78), and for the tables that 2.1 excludes.

### 2.4 Click, hover

- Click on a cell (mousedown, any button): the caret goes to the clicked text in the cell. With no text there, to the start of the cell (M/table-editor/widget.ts:546-556,702-729). The cell editor mounts in the next animation frame, class `editing` (M/table-editor/widget.ts:647-658).
- Click in the cell that is already edited: normal editor behaviour (M/table-editor/widget.ts:546-556).
- Shift-click: no special case in the code. It acts as a click.
- Click on a link in a rendered cell: opens the link, with any button and without Mod (M/table-editor/util/anchor-callbacks.ts:24-41).
- Mod-click in the cell editor follows links (M/table-editor/subview.ts:297-328). Wikilinks and tags do nothing there, because the cell editor has no opener for them (M/table-editor/subview.ts:297-328).
- Hover tooltip on a rendered cell: none in the widget code.

### 2.5 Right-click menu

- Right-click on a cell selects that cell if it is not edited, then shows the menu (M/table-editor/widget.ts:558-574).
- No item has an enabled condition (M/table-editor/context-menu.ts:42-228).

| Order | Label | Action |
| --- | --- | --- |
| 1 | Bold | as in 5.4, in the cell |
| 2 | Italic | as in 5.4, in the cell |
| - | separator | |
| 3 | Link | as in 12.4, in the cell |
| - | separator | |
| 4 | Cut | |
| 5 | Copy | |
| 6 | Copy as HTML | |
| 7 | Paste | |
| 8 | Paste without style | |
| - | separator | |
| 9 | Select all | selects the cell content only |
| - | separator | |
| 10 | Transform (submenu) | as in 24.4 |
| - | separator | |
| 11 | Row (submenu) | "Insert new row above", "Insert new row below", separator, "Move row up", "Move row down", separator, "Clear row", "Delete row" |
| 12 | Column (submenu) | "Insert new column left", "Insert new column right", separator, "Move column left", "Move column right", separator, "Align column text left", "Align column text center", "Align column text right", separator, "Clear column", "Delete column" |
| 13 | Table (submenu) | "Clear table", "Delete table" |

Source for the table: M/table-editor/context-menu.ts:42-228. The commands are in 2.7.

### 2.6 Controls in the table

- Header cell of the selected column: a plus on the left adds a column before, a plus on the right adds a column after (M/table-editor/widget-dom.ts:55-115).
- First cell of the selected row: a plus on top adds a row before, a plus at the bottom adds a row after (M/table-editor/widget-dom.ts:55-115).
- They act on mousedown of any button. A grab handle element exists and is not displayed (M/table-editor/widget-dom.ts:55-115).

### 2.7 Commands

The commands find the table at the head of each selection range (M/table-editor/commands/util.ts:289-329). They return false and change nothing when they do not apply. Each is one change without `userEvent`; undo as in 1.7.

| Command | Effect | Does nothing | Source |
| --- | --- | --- | --- |
| Go to next row | Caret to the start of the cell below | On the last row | M/table-editor/commands/rows.ts:36-66 |
| Go to previous row | Caret to the cell above | On the first row | M/table-editor/commands/rows.ts:76-102 |
| Move row down | Exchanges the text of the line with the next row, over the delimiter row. First selection range only. Caret moves with the row | On the last line | M/table-editor/commands/rows.ts:112-169 |
| Move row up | Mirror of the above | On the first line | M/table-editor/commands/rows.ts:178-233 |
| Insert new row below | Adds a row with the same pipes and spaces and no text. From the header it goes below the delimiter row. Caret to the same column of the new row | On the delimiter line | M/table-editor/commands/rows.ts:242-303 |
| Insert new row above | Adds the empty row before. The caret stays at its offset, which is then in the new row | On the header row | M/table-editor/commands/rows.ts:312-366 |
| Delete row | Deletes the lines of all selected rows. When the header goes, the delimiter row moves below the next row | | M/table-editor/commands/rows.ts:375-438 |
| Clear row | Replaces each cell of the row by the same number of spaces | | M/table-editor/commands/rows.ts:447-465 |
| Go to next cell | Caret to the start of the next cell; from the last column to the first cell of the next row; from the last cell of a pipe table it adds an empty row and goes there | | M/table-editor/commands/columns.ts:40-97 |
| Go to previous cell | Caret to the end of the previous cell | On the first cell | M/table-editor/commands/columns.ts:107-139 |
| Move column right | Exchanges the cells with those of the next column in each row, and their parts of the delimiter row, so the alignment goes with its column, as in the Markdown mode of Emacs. Caret moves with the cell | On the last column | M/table-editor/commands/columns.ts:149-194 |
| Move column left | Mirror of the above | On the first column | M/table-editor/commands/columns.ts:204-252 |
| Insert new column right | Adds `\|  ` after the cell in each row and `\|--` in the delimiter row (`+--` if that row has a `+`), so the other columns keep their alignment. Caret to the new column. Pipe tables only | | M/table-editor/commands/columns.ts:262-321 |
| Insert new column left | Adds `  \|` and `--\|` before the cell. Pipe tables only | | M/table-editor/commands/columns.ts:331-390 |
| Delete column | Deletes the cell and its following delimiter in each row, the delimiter row included, for all selected columns | | M/table-editor/commands/columns.ts:400-443 |
| Clear column | Replaces the cells by spaces. Delimiter row stays | | M/table-editor/commands/columns.ts:453-484 |
| Align column text left / center / right | Writes `:--`, `:-:`, `--:` in the delimiter cell, same width, at least 3 characters. First selection range only | | M/table-editor/commands/tables.ts:35-100 |
| Clear table | Replaces all cells, header included, by spaces. Delimiter row stays | | M/table-editor/commands/tables.ts:109-124 |
| Delete table | Removes the table text and focuses the editor | | M/table-editor/commands/tables.ts:133-146 |
| Align Markdown table under cursor | Writes the table again with padded columns. Key only, not in the menu. In a cell it changes nothing, because the cell editor refuses a change outside the cell (M/table-editor/subview.ts:105-130); it acts where the source shows | | M/table-editor/commands/tables.ts:149-228 |

### 2.8 Keys

- In a cell (M/keymaps/table-editor.ts:89-148):

| Key | Action |
| --- | --- |
| Enter | Go to next row. Always consumed, so it never adds a newline (96-103) |
| Shift-Enter | Go to previous row. Always consumed (104-107) |
| Ctrl-Enter, Mod-Enter | Nothing (110-111) |
| Mod-z, Shift-Mod-z | Undo, redo of the main editor (113-118) |
| Mod-a | Selects the cell content (120) |
| Tab, Shift-Tab | Next cell, previous cell (122) |
| the `table-*` shortcuts below | the same commands (123-143) |
| all other editor keys | as in the main editor (147) |

- Default shortcuts (source/common/commands/command-registry.ts:332-436): align table Mod-Shift-a; move row up Alt-ArrowUp; down Alt-ArrowDown; move column left Alt-ArrowLeft; right Alt-ArrowRight; insert row above Alt-Shift-ArrowUp; below Alt-Shift-ArrowDown; insert column left Alt-Shift-ArrowLeft; right Alt-Shift-ArrowRight. The three alignment commands have no default key (341-364).
- In the main editor the same shortcuts run (M/keymaps/default.ts:259-318). Tab, Shift-Tab, Enter and Shift-Enter try the table move after completion and snippets, before list and indent actions (M/keymaps/default.ts:214-233).
- The user can change the shortcuts through `shortcuts.editor`. Test of the mechanism: e2e/window-shortcut-keys.spec.ts:165,212.

### 2.9 Edits in the cell

- The cell editor holds the whole document and hides all text outside the cell (M/table-editor/subview.ts:234-269).
- The selection cannot leave the cell. Changes outside the cell are dropped. A run of newlines in inserted text becomes one space (M/table-editor/subview.ts:105-185). A change that would delete the bounds of the cell is refused (M/table-editor/subview.ts:142-144).
- A `|` typed or pasted into the cell is a letter of the cell, as in LibreOffice Writer (M/table-editor/util/row-cells.ts, `keepCells`):
  - In text the source gets `\|`, and the cell shows `|`. The caret goes over the two characters in one step, one Backspace or Delete removes both, and a copy gives `|`.
  - In code and in a formula the source gets `|`, since Pandoc keeps a cell with such a `|` whole.
  - When an edit begins or ends a formula or code, the backslashes of its pipes go or come with it. A backslash that the author typed stays, as in the norm `\|x\|`, and is shown.
  - With Vim keys in normal and visual mode the backslash is a character as in the text outside a table: the caret stops at it, and it shows while the caret is at it, as each Vim command counts characters.
  - This holds for every caret that is in a cell.
- Each change goes to the main editor with the same `userEvent` (M/table-editor/util/data-exchange.ts:30-72). The cell editor has no history of its own; the main history groups the edits as in 1.7 (M/table-editor/subview.ts:297-328).
- Rendered in the cell editor: code, math, emphasis, links, citations and reference chips, Pandoc attributes, each under its key. Nothing in raw mode. Not rendered: images, wikilinks (M/table-editor/subview.ts:76-98).

### 2.10 Review changes in a table

- A table that suggestions touch gets class `cm-table-review-changed` and a note `1 proposed table change` or `N proposed table changes` (M/table-editor/widget.ts:49-72).

### 2.11 Failure states

- Render error: the widget shows `Could not render table: <message>`, or `Could not render table: Unknown error`, and reports the error (M/table-editor/widget.ts:167-201). Messages: `Cannot render table: Likely malformed` (176), `Cannot render table: the editor state does not hold this table widget` (390), `Cannot render table: no table starts at position N` (398).
- Click errors: `Cannot select a table cell outside of a table widget` (705); `Cannot select a table cell that carries no source offsets` (711); `Cannot select a table cell: the window has no selection object` (717) (M/table-editor/widget.ts:702-729).
- Citation failure: reports `Citation preview IPC failed`; the citation source stays (M/table-editor/widget.ts:411-455).

### 2.12 Services, keys, read-only

- Keys: `editor.enableTableHelper`, `zkn.linkFormat`, the library of the document (M/table-editor/widget.ts:416-418). Service: the citation provider.
- Read-only: not handled (1.8).

### 2.13 Tests

- test/editor-table-widget.spec.ts:103,110,128,143,159; test/editor-table-cell-render.spec.ts:51; test/editor-widget-indent.spec.ts:138; test/editor-review-diff.spec.ts:368,403; test/build-pipe-table.spec.ts:94; e2e/editor-context-menu.spec.ts:266 (insert a table).
- test/editor-table-cell-bars.spec.ts (pipes in a cell); test/editor-table-columns.spec.ts (the alignment of a column that moves).
- No test found: the other commands of 2.7, the table menu, the keys of 2.8 in a cell.

## 3. Equations

### 3.1 Syntax

- Inline `$…$`: no whitespace after the opening `$`; no whitespace before the closing `$`; no digit after the closing `$`. It can cross single newlines and no blank line. A closing mark inside `\text{…}` or after a backslash does not count (V/pandoc/math.ts:31-91,124-140).
- Inline `\(…\)`: spaces allowed inside; same digit rule (V/pandoc/math.ts:55-91,142-159).
- Display `$$…$$` and `\[…\]`: at least one character inside, a space included; no blank line inside; the first closing mark ends it (V/pandoc/math.ts:93-106).
- A LaTeX math environment is rendered when it is the entire raw LaTeX node. The environment decides display or inline (P/renderers/render-math.ts:150-156).
- Ordinary code is not an equation (P/renderers/render-math.ts:158-162).
- Contract: docs/agents/math-delimiters.md.

### 3.2 Rendered state

- MathJax output replaces the source (P/renderers/render-math.ts:68-103). Test hooks: `span.preview-math` with `data-equation` and `data-math-mode` "display" or "inline" (P/renderers/render-math.ts:68-103).
- An inline equation keeps touching text on its line; a display equation does not (P/renderers/render-math.ts:60-62).
- Wide display equations scroll (source/common/util/mathtex-to-html.ts:187).

### 3.3 When the source shows

- Config-adjacent rule on the whole equation with its delimiters (P/renderers/render-math.ts:141-146).
- The source has TeX highlighting (P/parser/math-parser.ts).
- A display equation whose source shows is also drawn below its last line (`div.equation-preview`), for a selection inside the equation. A key draws it again after the frame of the key. A press on the drawing does nothing.

### 3.4 Click, hover, menu

- Click and Shift-click: 1.4 (P/renderers/render-math.ts:73).
- Mod-click: a click with Mod runs the same click handler; an equation has no link.
- Hover: none.
- Right-click menu (P/renderers/render-math.ts:74-82; M/context-menu/equation-menu.ts:31-53):

| Order | Label | Condition | Action |
| --- | --- | --- | --- |
| 1 | Create reference label… | Present only when the target can take a label and has none (M/context-menu/reference-label-item.ts:34-47) | Opens the label dialog (M/index.ts:473-475) |
| - | separator | with item 1 | |
| 2 | Copy equation code | Always, enabled | Copies the TeX without delimiters |

- Copy failure: reported through `reportError`; no other text (M/context-menu/equation-menu.ts:31-53).

### 3.5 Edits in place

- None. The user edits the source.

### 3.6 Loading, empty, failure

- Loading: rendering is synchronous; no loading state in the widget. Empty: `$$$$` is not an equation. `$$ $$` with a space is an equation with blank content (V/pandoc/math.ts:93-106); the widget has no case for it.
- TeX error: MathJax shows an error node with the first line of its own message (node_modules/@mathjax/src/mjs/input/tex.js:96-102). Section 25 has the texts.
- Unknown macro: shows its name, because the `noundefined` package is on (packages/tikz-render/src/mathjax-config.ts:4-13).
- Errors raised by the host: `MathJax must be initialized before rendering` (source/common/util/mathtex-to-html.ts:243), `Browser MathJax renderer is unavailable` (208), `MathJax did not produce HTML` (221), `Math rendering requires a host.` (P/renderers/render-math.ts:47).
- The widget does not catch these errors. CodeMirror calls the widget without a catch, so the error leaves the update (node_modules/@codemirror/view/dist/index.js:2155-2162,7995-8024). No equation text provokes them in the packaged application (section 25).

### 3.7 Services and keys

- Key: `display.renderMath`. When it is off, the emphasis renderer still hides the `$` and `$$` marks away from the caret, so the TeX shows without them.
- Macros: ~/.pandoc/templates/css/mathjax-macros.json through IPC `mathjax-macros`. A change needs a restart (docs/agents/macro-system.md).

### 3.8 Tests

- test/editor-math-widget.spec.ts:27-177; test/editor-math-environments.spec.ts:61-109; test/editor-latex-delimiters.spec.ts:21-44; test/mathtex-to-html.spec.ts:16-171; test/load-mathjax-macros.spec.ts; test/editor-widget-dom-reuse.spec.ts:33; e2e/math-click-to-edit.spec.ts; e2e/shift-click-widgets.spec.ts; e2e/inline-math-background.spec.ts:175; e2e/inline-widget-line-breaks.spec.ts:242; e2e/markdown-rendering.spec.ts:108,199; e2e/quarto-reference-label.spec.ts:227.
- No test found: "Copy equation code".

## 4. Headings

### 4.1 Syntax

- ATX: a run of `#` of any length, then a space or the end of the line (V/markdown.ts:356-362,549-564). A trailing run of `#` after a space is a closing mark (V/markdown.ts:553-559).
- Setext: one line of text, then a line of `=` (level 1) or `-` (level 2), indent under 4 (V/markdown.ts:364-371,687-697; P/util/heading-level.ts:10-19).
- An ATX heading directly below a line of a paragraph is not a heading. It needs a blank line before it (V/markdown.ts:717-727).

### 4.2 Rendered state

- ATX: the opening marks and the spaces after them are hidden (P/renderers/render-headings.ts:54-64). Closing marks stay visible. A Setext underline stays visible.
- Font sizes for levels 1 to 6 follow the width of the editor: `clamp(1.25em, 0.75em + 4cqi, 2em)`, `clamp(1.2em, 0.7em + 3.6cqi, 1.8em)`, `clamp(1.15em, 0.65em + 3cqi, 1.5em)`, `clamp(1.1em, 0.6em + 2.6cqi, 1.3em)`, 1em, 1em (P/theme/editor.ts:168-177). Deeper levels use the size of level 6 (P/renderers/render-headings.ts:153-189). Lines in a quote do not get these sizes (P/theme/editor.ts:588-612).
- The gutter shows `h1`, `h2` and so on at each ATX heading, not at a Setext heading (P/renderers/render-headings.ts:159-176).
- The gutter and the sizes are always on, also with `display.renderHTags` off (M/editor-extension-sets.ts:351).
- An attribute block at the end of the heading is hidden by the Pandoc renderer and shows on the cursor line. Tests: e2e/markdown-rendering.spec.ts:221; test/editor-pandoc-attributes.spec.ts:126-251.

### 4.3 When the source shows

- Always-adjacent rule on the heading (P/renderers/render-headings.ts:46).

### 4.4 Click, hover, menu

- No handler of its own. Normal text click. Right-click: default menu (24), with "Create reference label…" when the heading can take a label and has none (M/context-menu/reference-label-item.ts:34-47).

### 4.5 Commands

- Heading 1 to 6: each line of the selection becomes marks, a space, and the line without its earlier `#` marks of level 1 to 6 (M/commands/markdown.ts:150-188,446-533). A line with the same level already keeps it; the command never removes a heading.
- An existing `>` mark is not removed, although the code tries: its pattern `/^(\s{,3})>\s/` matches the literal text `{,3}` (M/commands/markdown.ts:154; inference from the JavaScript regular expression rules).
- They are palette or menu commands (M/commands/editor-commands.ts:56-61). No default key found in the editor keymap (M/keymaps/default.ts:406-417).

### 4.6 State, keys, tests

- Failure, loading: none. Key: `display.renderHTags` for hiding the marks only.
- Tests: test/editor-pandoc-deep-heading.spec.ts:21,42; test/pandoc-deep-headings.spec.ts:13-92; test/editor-heading-folding.spec.ts; test/editor-heading-identifiers.spec.ts:80,85; e2e/markdown-rendering.spec.ts:108,221. No test found for the heading commands.

## 5. Emphasis, strong, strikethrough, highlight, superscript, subscript, escapes

### 5.1 Syntax

| Construct | Source | Not recognised | file:line |
| --- | --- | --- | --- |
| Emphasis, strong | `*a*`, `_a_`, `**a**`, `__a__` by the CommonMark delimiter rules | `*a**b*` stays literal | V/markdown.ts:1579-1633,1706-1721 |
| Strikethrough | `~~a~~` | Third `~` at the opening, whitespace after the opening, empty content | V/pandoc/strikeout.ts:68-88 |
| Highlight | `==a==`, `::a::` | Space, symbol or punctuation directly after the opening; a letter directly before the opening or after the closing | P/parser/highlight-parser.ts:41-66 |
| Superscript, subscript | `^a^`, `~a~` | Whitespace inside | V/extension.ts:245-287 |
| Escape | backslash and a character | | P/renderers/render-emphasis.ts:92-95 |
| Emoji | none: `:name:` stays text | | V/index.ts:48-50 |

- The highlight syntax is an addition of the app, not of Pandoc (P/parser/markdown-parser.ts:280-282).

### 5.2 Rendered state

- The marks are hidden (P/renderers/render-emphasis.ts:97-118). An escape hides only the backslash (92-95).
- Styles: italic; bold; line-through 2px; highlight background `#ffff0080` in light mode and `#ffff0060` in dark mode (P/theme/editor.ts:133-134,508-551).
- The styles stay in raw mode, because they come from the syntax highlighter (P/index.ts:66-67).
- Superscript and subscript: no renderer hides their marks (P/renderers/render-emphasis.ts:74-193).

### 5.3 When the source shows; interaction

- Config-adjacent rule on each construct (P/renderers/render-emphasis.ts:83-85).
- No click, hover or menu of its own. Right-click: 24.

### 5.4 Commands

Each acts on each selection range (M/commands/inline-markup.ts).

The commands read the syntax tree and act as LibreOffice Writer does ([#305](https://github.com/dzackgarza/zettlr-pandoc/issues/305)):

1. Caret inside a word: the word gets the marks, or loses them, and the caret stays at its letter. A formula, a citation, a link, a footnote or another such object counts as one word.
2. Caret at an end of a formatted text: the caret goes to the other side of the mark. No text changes.
3. Caret elsewhere: an empty pair of marks with the caret between them. The same command again takes the pair away.
4. A selection that has the formatting in all of its text loses it. In the middle of a formatted text, only the selected part does.
5. Any other selection gets the formatting. The marks stand within one block, beside a letter, and do not cross other marks. The selection stays on the content.

| Command | Marks | Default key | file:line |
| --- | --- | --- | --- |
| Bold | `editor.boldFormatting` | Mod-b | M/commands/markdown.ts:322-330; source/common/commands/command-registry.ts:142-151 |
| Italic | `editor.italicFormatting` | Mod-i | M/commands/markdown.ts:339-347; source/common/commands/command-registry.ts:152-161 |
| Highlight | `==` or `[` and `]{.mark}` | Ctrl-Shift-h | M/commands/markdown.ts:388-402; source/common/commands/command-registry.ts:124-132 |
| Comment | `<!-- ` and ` -->` | Mod-Shift-c | M/commands/markdown.ts:372-379; source/common/commands/command-registry.ts:172-181 |
| Strikethrough | `~~` | none found | M/commands/markdown.ts:411-419 |
| Code | one backtick | none found | M/commands/markdown.ts:356-363 |

- The commands do nothing in a document that is not Markdown (M/commands/markdown.ts:37-39).

### 5.5 Keys, tests

- Key: `display.renderEmphasis`.
- Tests: test/pandoc-core-syntax-differential-oracle.spec.ts:190 (strikeout, super- and subscript syntax); test/pandoc-language-torture-differential.spec.ts; test/toolbar-commands.spec.ts:73. No test found for the hidden marks of highlight.

## 6. Inline code

- Syntax: CommonMark backtick runs. `$…$` and `\(…\)` are equations, not code (P/renderers/render-math.ts:158-162).
- Rendered: the backticks are hidden (P/renderers/render-emphasis.ts:120-128). The text has the code font and a background (P/renderers/render-code.ts:27-38; P/plugins/code-background.ts). An equation source gets no background (P/plugins/code-background.ts:100).
- The background and font are always on, also in raw mode (P/index.ts:46).
- Source shows: config-adjacent rule (P/renderers/render-emphasis.ts:83-85).
- Click, hover, menu: none of its own; 24.
- Key: `display.renderEmphasis` for hiding the backticks.
- Tests: e2e/inline-math-background.spec.ts:175. No test found for the hidden backticks.

## 7. Code blocks

- Syntax, fenced: three or more backticks or `~`. A backtick fence cannot have a backtick in its info text (V/markdown.ts:296-303,466-506). It can follow a paragraph without a blank line (V/markdown.ts:717-727).
- Syntax, indented: four or more columns of indent (V/markdown.ts:425-464).
- Rendered: the fence marks and the language name are hidden (P/renderers/render-emphasis.ts:120-128). The fence lines stay as empty lines. The code lines have a full-width background with rounded corners (P/plugins/code-background.ts).
- Language: the start of the info text that matches `^{?([a-z.#+-]+)` in lower case, without a leading dot (P/parser/markdown-parser.ts:238-260). Digits are not part of the name.
- Known names (P/parser/markdown-parser.ts:94-173): markdown, md, angular, c++, cpp, css, go, html, java, javascript, js, node, typescript, ts, jinja, json, less, lezer, liquid, nix, php, python, py, rust, rs, scss, sql, vue, wast, xml, yaml, yml, hcl, terraform, tikz, tikzcd, mermaid, c, clojure, cobol, clisp, commonlisp, c#, csharp, cs, dart, dt, diff, docker, dockerfile, elixir, ex, exs, elm, fortran, f#, fsharp, haskell, hs, julia, jl, kotlin, kt, lua, objective-c, objectivec, objc, octave, pascal, perl, pl, powershell, r, ruby, rb, scala, scheme, shell, sh, bash, smalltalk, st, sparql, latex, tex, math, swift, tcl, toml, ini, turtle, ttl, vb.net, vb, visualbasic, verilog, v, systemverilog, vhdl, vhd.
- Unknown language or none: no syntax colours, no message (P/parser/markdown-parser.ts:253-259). Colours: P/theme/code.ts:74-168.
- Source shows: config-adjacent rule on the whole block (P/renderers/render-emphasis.ts:83-85).
- Mermaid and TikZ blocks have their own renderers (1.1), not in this part.
- Click, hover, menu: none of its own; 24. No copy button and no run button were found in the renderer.
- Folding: 20.
- Tests: test/editor-tikz-syntax.spec.ts:35-199 (TikZ colours). No test found for the block background or the hidden fences.

## 8. Block quotes

- Syntax: `>` with an optional space (V/markdown.ts:305-307). Following non-blank lines without `>` stay in the quote, except a line that opens a fenced code block (V/markdown.ts:241-248). A quote directly below a paragraph line is not a quote; it needs a blank line (V/markdown.ts:717-727).
- Rendered: a solid left border in the primary colour, and text with opacity .7 (P/renderers/render-blockquotes.ts:105-117). Each nested quote has its own border (59-67). The `>` and up to two following spaces are hidden (P/renderers/render-emphasis.ts:147-176).
- Source shows, marks: when the outermost quote is touched, all marks of it show (P/renderers/render-emphasis.ts:154-167). For a mark itself, the mark node must be untouched too (83-85). Both use the config-adjacent rule.
- Source shows, border: it goes when the quote or the outermost quote is touched (P/renderers/render-blockquotes.ts:29-57).
- Click, hover, menu: none of its own; 24.
- Command "Block quote": puts `> ` before each line of the selection, after it removes a heading mark of level 1 to 6 (M/commands/markdown.ts:150-188,542-549). A second use adds a second `>` (inference; same cause as in 4.5). No default key found.
- Key: `display.renderEmphasis`.
- Tests: no test found for the border; quote grammar only in the differential oracle specs.

## 9. Lists

- Syntax, bullet: `-`, `+` or `*`, then a space or the end of the line (V/markdown.ts:333-337). Ordered: 1 to 9 digits, `.` or `)`, then a space or the end of the line (V/markdown.ts:339-354).
- A list directly below a paragraph line is not a list, unless the paragraph is itself in a list (V/markdown.ts:717-727).
- Rendered: a bullet mark becomes `•` (P/renderers/render-emphasis.ts:177-187). Ordered marks do not change (178-180).
- Source shows: config-adjacent rule on the whole list item, with its nested content. The mark shows in each item that contains the cursor (P/renderers/render-emphasis.ts:83-85,177-187).
- Click, hover, menu: none of its own; 24.
- Commands "Bullet list", "Numbered list", "Task list": each line of the selection becomes `* `, `1. ` and so on from 1, or `- [ ] `, then the line without a heading mark (M/commands/markdown.ts:257-278). An existing list mark stays, so the command never turns a list off. The task command has the label "Toggle task list" and the key Mod-t (source/common/commands/command-registry.ts:162-171).
- Keys in a list: Tab and Shift-Tab indent and unindent the item (M/keymaps/default.ts:214-223); Enter continues the list (226-230); Backspace removes the mark (238).
- Key: `display.renderEmphasis` for the bullet.
- Tests: test/editor-visual-indent-measure.spec.ts:20; test/editor-widget-indent.spec.ts:98,120. No test found for the `•`.

## 10. Task boxes

- Syntax: `[ ]`, `[x]` or `[X]` at the start of a list item, then a space or tab (V/extension.ts:137-165). Not recognised: outside a list item, or without the space.
- Rendered: a check box. Checked for any marker other than `[ ]` (P/renderers/render-tasks.ts:38-40,70-71).
- Source shows: config-adjacent rule on the three characters of the marker (P/renderers/render-tasks.ts:65-67; P/renderers/base-renderer.ts).
- Click: writes `[x]` or `[ ]` over the marker and focuses the editor (P/renderers/render-tasks.ts:48-56). `[X]` is written back as `[x]` after two clicks.
- Shift-click: extends the selection as in 1.4 and does not toggle (P/renderers/render-tasks.ts:43-52).
- Mod-click: the renderer has no special case, so it toggles as a click does. Hover: none. Right-click: 24.
- Undo: the toggle has no `userEvent`; 1.7.
- Key: `display.renderTasks`. Read-only: the click handler does not check it (P/renderers/render-tasks.ts:48-56).
- Tests: e2e/shift-click-widgets.spec.ts:194; test/pandoc-core-syntax-differential-oracle.spec.ts:198 (syntax). No test found for the toggle by a plain click.

## 11. Horizontal rules

- Syntax: three or more of the same `*`, `-` or `_`, with only spaces between (V/markdown.ts:309-321,517-523). `---` directly below a line of text is a Setext heading. A rule directly below a paragraph needs a blank line (V/markdown.ts:717-727).
- Rendered: a line across the text (P/renderers/render-hr.ts:21-29,46-48).
- Source shows: always-adjacent rule (P/renderers/render-hr.ts:36-41).
- Click: no handler of its own. The caret goes before the first mark of the rule (seen in the packaged app).
- Hover: none. Right-click: 24.
- Command: writes a newline, `***` and a newline at the start of the main selection. The selected text stays (M/commands/markdown.ts:428-437).
- Key: `display.renderHorizontalRules`.
- Tests: grammar only, test/pandoc-language-torture-differential.spec.ts. No test found for the rendered line.

## 12. Links

### 12.1 Syntax and rendered state

- Hidden: `[` and `](address)`, or `[` and the reference label (P/renderers/render-links.ts:55-71). The link text shows with the title attribute `Ctrl/Command-click to open link` (33-36).
- Not hidden: a link with empty text, `[](x)` (63-65).
- Source shows: config-adjacent rule on the whole link (48).

### 12.2 Click, menu

- Click: sets the caret, and then the source shows. Mod-click: 1.5. Right-click: the link menu, not the default menu (M/plugins/default-context-menu.ts:41-46). That menu is not in this part.

### 12.3 Hover tooltip

- After 1000 ms, above the link (M/tooltips/hyperlinks.ts:37-146).
- First text: `Fetching link preview…` (90).
- Content, in order: title; image, if present; summary, if present; short address (99-136). With no preview data: the short address only (95).
- Failure: the tooltip keeps `Fetching link preview…` and `Could not generate link preview for URL …` is reported (138-140).
- Service: IPC `application`, command `fetch-link-preview` (92).

### 12.4 Command Link

- Key Mod-k. Writes `[selection](address)`. The address is the clipboard text if it is an address, else empty (M/commands/markdown.ts:41-82).
- Caret: with text and address, after the link; with text only, in the parentheses; with no text, in the brackets (62-71). Clipboard failure: reported, and nothing is written (81).

### 12.5 Tests

- e2e/markdown-rendering.spec.ts:108; e2e/follow-link-refused.spec.ts:150,157; e2e/follow-link-key.spec.ts:174-208; e2e/chip-link-affordance.spec.ts.

## 13. Pandoc spans, divs and attributes

- Syntax, span: `[text]{attributes}` (V/pandoc/div-span.ts:82-127).
- Rendered, span: the brackets and the attributes are hidden (P/renderers/render-emphasis.ts:130-137). Key `display.renderEmphasis`. Source shows: config-adjacent rule.
- Attribute blocks of headings, captions and images: hidden, and shown on the line that carries them; a block over several lines stays visible. Key `display.renderPandoc` (M/renderers/index.ts:53-78).
- Marks inside an attribute block are never hidden one by one (P/renderers/render-emphasis.ts:87-89).
- Divs: folding only is in this part (20).
- Tests: test/pandoc-core-syntax-differential-oracle.spec.ts:125; test/editor-pandoc-attributes.spec.ts:126-251.

## 14. Footnotes

- Syntax: reference `[^id]`, no space, `^` or bracket in the id (V/pandoc/footnotes.ts:27). Inline `^[text]` with balanced brackets, not directly followed by `(`, `[` or an attribute list (104-122). Definition `[^id]:` at the start of a line at the top level (31,156), with following lines indented by four or more (181-189).
- Rendered: `[^` and `]` are hidden; the label shows raised and small (P/renderers/render-emphasis.ts:140-146). In a definition `[^` and `]:` are hidden (140-146). The definition has a background (M/plugins/footnote-background.ts:31-57).
- Source shows: config-adjacent rule on each reference or label.
- Mod-click or F12 on a reference: goes to its definition (M/plugins/click-listeners.ts:59-110).
- Gutter at a definition: an arrow icon, title `Go to footnote reference`. Click puts the caret behind the first text `[^id]` in the document, whose source then shows. Nothing is selected (M/plugins/footnote-gutter.ts).
- Hover on a reference, after 100 ms: the rendered text of the definition, then the button `Edit`, which puts the caret at the start of the text of the definition and scrolls to it (M/tooltips/footnotes.ts). No definition: `No footnote text found.` and no button (105,118-120). Render failure: the unrendered text, and `Could not render the footnote` is reported (112-115). Inline footnotes have no tooltip (75-138).
- Right-click: 24.
- Key: `display.renderEmphasis`.
- Tests: test/pandoc-core-syntax-differential-oracle.spec.ts:136; test/editor-footnote-background.spec.ts:55-84; test/editor-footnote-ref-label.spec.ts:41-49; e2e/preview-citation-failure.spec.ts:156.

## 15. Tags and tag classes

- Syntax: one or two `#`, then letters, digits, emoji, `_` or `-`, then an optional `#`. Before it: the start, a space, tab, newline, `(`, `{` or `[` (P/parser/zkn-tag-parser.ts).
- Rendered: tag colour, class `cm-zkn-tag`. No mark is hidden, so there is no source state.
- Mod-click or F12: global search for the tag (source/win-main/MainEditor.vue:1302-1304).
- Tag classes: each visible tag also gets `cm-zkn-tag-<name>`, with the name made safe for CSS (M/plugins/tag-classes.ts:41-67). This changes nothing visible unless the CSS of the user names the class. No configuration key.
- Hover: none. Right-click: 24.
- Tests: no test found.

## 16. Comments

- HTML comments have the background of code: a comment block as a block, an inline comment as inline code (P/plugins/code-background.ts). They are not hidden.
- Command: 5.4.

## 17. Review suggestion chunks

### 17.1 Source and rendered state

- Not Markdown syntax. The suggestions come from the review of the document provider (M/plugins/review-chunks.ts:65-190; M/index.ts:1176-1261).
- Inserted text: a mark `cm-changedText` on the text and `cm-changedLine` on its lines (M/plugins/review-chunks.ts:284-294).
- Removed text: shown as deleted text (`<del class="cm-deletedText">`) at the place of the change (272-283,702-707). It is not in the document.
- A suggestion that touches a rendered construct shows the source of that construct (190-206). Tables stay rendered (2.10).

### 17.2 Block under each chunk

The block is below the last line of the chunk (M/plugins/collaboration-controls.ts:190-198). Contents, in order (EC/ReviewChunkControls.vue:6-49):

| Order | Control | Title | Action |
| --- | --- | --- | --- |
| 1 | Wand icon and the description of the change | | |
| 2 | Input, placeholder `Comment…` | `Add a note without accepting or rejecting this change. Clear the field to remove the note.` | Saves on Enter and on leaving the field, only if the text changed. Empty text removes the note |
| 3 | `Accept` | `Accept this change` | Marks the change accepted. The text does not change |
| 4 | `Reject` | `Reject this change` | Takes the change out of the text |

- Accept keeps the text and Reject writes the text back: DS/review-transitions.ts:977-985.
- All controls are disabled during an action (EC/ReviewChunkControls.vue:13-49).

### 17.3 Bar at the bottom

Shown while at least one change is pending (M/plugins/collaboration-controls.ts:305-336). Contents, in order (EC/ReviewBar.vue:4-104):

| Order | Control | Title | Action |
| --- | --- | --- | --- |
| 1 | `1 change pending` or `%s changes pending` (100-104) | | |
| 2 | Up button | `Previous change (Shift-F8)` | Previous change |
| 3 | Down button | `Next change (F8)` | Next change |
| 4 | Input `Review comment…` | | Enter sends |
| 5 | `Comment` | | Sends. Disabled when the field is empty or an action runs |
| 6 | `Reject all` | `Reject every change still pending in this document` | |
| 7 | `Accept all` | `Accept every change still pending in this document` | |

- The input and the buttons 5 to 7 are disabled during an action (EC/ReviewBar.vue:35,41,49,56).
- The step buttons stay enabled during an action (EC/ReviewBar.vue:4-29).

### 17.4 Keys

- F8 and Shift-F8: next and previous change by line, with wrap. The caret goes to the change and the view centres it. With no change the key is not consumed (M/plugins/review-chunks.ts:559-595,665-668).
- Copy of a selection that touches a suggestion: plain text in CriticMarkup, `{++new++}`, `{--old--}`, `{~~old~>new~~}`, followed by `{>>description<<}` (607-663).

### 17.5 Click, hover, right-click

- Click on inserted text: normal caret. The deleted text ignores events (M/plugins/review-chunks.ts:709). Hover: no tooltip apart from the titles above. Right-click: 24. Test: e2e/editor-context-menu.spec.ts:308.

### 17.6 Undo

- Accept, Accept all: no text change, so no undo step (DS/review-transitions.ts:978-979; DS/document-collaboration-application-service.ts:1765-1791).
- Reject, Reject all: the provider changes the document and puts the change in its list of updates (DS/index.ts:3718-3732). The editor pulls it with `receiveUpdates` (M/plugins/remote-doc.ts:210-219), which keeps it out of the history (node_modules/@codemirror/collab/dist/index.js:99). So undo in the editor does not bring the rejected text back. This is an inference from code.

### 17.7 States and failures

- Controls inactive and dimmed (opacity .55) while the editor text and the review differ (M/plugins/collaboration-controls.ts:117-125,175-185,351).
- The review opens later when the text does not match yet (M/index.ts:428-431,1237-1242). When it opens, the editor takes the focus (1220-1222).
- Frozen review: no chunks in the editor (M/index.ts:1183-1186).
- Refused action: a toast with the message. Error in transport: `[InlineCollaborationControls] Could not send the review action` is reported (EC/InlineCollaborationControls.vue:138-163).
- Refusal messages:
  - `Review not found.` (DS/document-collaboration-application-service.ts:1353)
  - `The reviewed document is no longer open.` (1361)
  - `This review changed while the action was being applied. Try the action again.` (1390)
  - `The document changed while the action was being applied. Try the action again.` (1402)
  - `Couldn't read the reviewed file from disk, so this review is no longer current.` (1426)
  - `Couldn't save the review state, so <action> was not applied: <cause>` (361-367)
  - `Change <id> is no longer pending in this review.` (DS/review-transitions.ts:970-975)
  - `The file changed on disk after this review opened, so its suggestions are frozen. Reapply the review to the current text, or discard it.` (DS/review-transitions.ts:195-197)
- Update failures: `Pulling updates for failed (retrying): …` (M/plugins/remote-doc.ts:222), `Pulling updates failed: …` (227). Lost synchronisation: the document reloads (199-208).
- Setup errors: `review chunks require exactly one configuration, received N` (M/plugins/review-chunks.ts:65); `collaboration controls require exactly one host, received N` (M/plugins/collaboration-controls.ts:91).

### 17.8 Tests

- test/editor-review-diff.spec.ts:89-587; test/editor-review-ready.spec.ts:14; test/editor-review-chunk-cost.spec.ts:154,203,302; test/editor-collaboration-controls.spec.ts:168-276; e2e/review-authority-sync.spec.ts:478-696; e2e/review-diff-composite.spec.ts:285; e2e/review-diff-save-gate.spec.ts:361-698; e2e/review-persistence-failure.spec.ts:320-854.
- No test found by name for the F8 key.

## 18. Text annotations

### 18.1 Rendered state

- Not Markdown syntax. The annotation comes from the document provider.
- The target text has a mark. The open annotation has a stronger mark and marked lines (M/plugins/text-annotations.ts:211-244). A resolved annotation shows only when the panel shows resolved ones (186).
- Gutter chip on the line: icon and number (133-156). Titles: `Annotation N`; `N annotations` for several on one line, with their count as the number; `Annotation N — target lost, needs reattaching`, which shows at line 1 (145-154).
- Numbers follow the document order over open and resolved annotations (source/win-main/sidebar/annotations/annotation-panel-model.ts:131-174).
- Edits move the marks with the text (M/plugins/text-annotations.ts:319-323).

### 18.2 Click

- Click on a chip (any button) opens the thread of the lowest number on that line, or closes it when it is open. The caret does not move (M/plugins/text-annotations.ts:364-377; source/win-main/MainEditor.vue:1313-1320).
- Click on the marked text: no handler; normal caret. Hover: the chip title only. Right-click on the text: 24.

### 18.3 Thread

Opens below the last line of the target; at line 1 when the target is lost (M/plugins/text-annotations.ts:390-413). Contents, in order (EC/InlineAnnotationThread.vue):

1. Number, state `Resolved`, `Acted` or `Open` (195-200), button `Close` (15-26).
2. The quoted text, only when the target is lost (31-35).
3. The messages: `AI` or `You`, a relative time or `Just now`, a pill `Acted`, the text as Markdown (EC/AnnotationThread.vue).
4. The card `Proposed changes`, when there are changes (EC/ProposalActionCard.vue): `Done`, `1 suggestion` or `%s suggestions`; button `Show diff` when changes are pending and not frozen; the note `%s of %s pending. Accept or reject each change where it appears in the document.` or the outcome; frozen: `The file changed on disk, so these changes are frozen. Reapply, return or discard the review in the annotations panel.`
5. Reply field `Ask a question or request changes…` and `Send`. Ctrl/Cmd-Enter sends, Escape clears, `Send` is disabled when empty (EC/AnnotationComposer.vue).
6. `Delete` (99-117); `Reattach` only when the target is lost, title `Select the new target text in the document, then click here` (67-80); `Resolve` or `Reopen` (81-91).

- Delete asks: `Delete this annotation?`, `Its thread and any proposed changes go with it. This cannot be undone.`, buttons `Cancel` and `Delete` (EC/InlineAnnotationThread.vue:99-117).

### 18.4 Failures

- Refused action: a toast with the message: `The document containing this annotation is no longer open.` (DS/document-collaboration-application-service.ts:2293), `The document containing this annotation was not found.` (2321), `The annotation is no longer present.` (2407).
- Error in transport, reported: `Could not send the reply`, `Could not change the annotation resolution`, `Could not delete the annotation` (EC/InlineCollaborationControls.vue:165-233).
- `Show diff` with no matching change: toast `No change that this annotation proposed is in the review.` (EC/InlineCollaborationControls.vue:165-233).
- Reattach with no selection: toast `Select the new location for this annotation, then click Reattach again.` (source/win-main/MainEditor.vue:1035-1055).

### 18.5 Creation

- "Annotate for AI…" (24) opens the dialog `AI Annotation` (source/win-main/AnnotationCreateDialog.vue:15). It has no default key.
- Contents, in order: `Excerpt` with the rendered selection (25-32); `Instruction for AI`, placeholder `What should the AI do with this text?`, at most 500 characters, counter `n/500` (42-60,146); refusal text (62-68); `Cancel`, `Save annotation` (70-84).
- `Save annotation` is enabled only with a target, a non-blank instruction, and no save in progress (178-180).
- Ctrl/Cmd-Enter saves; Escape or a click outside cancels (5,231-243).
- Target deleted while open: `The selected text was deleted. Cancel and reselect to annotate.` (33-39). Excerpt failure: the unrendered text, and `Could not render the annotation excerpt` is reported (272-275).
- Service: IPC `documents:create-annotation` (201-208).

### 18.6 Tests

- test/editor-annotations.spec.ts:111-284; test/annotation-anchors.spec.ts; test/annotation-context-menu.spec.ts:63,73; test/annotation-multi-pane.spec.ts; test/annotation-presentation.spec.ts:39-127; test/annotation-reattach-selection.spec.ts:47,53; test/annotation-restart.spec.ts:202,263; test/annotation-transitions.spec.ts; e2e/annotation-panel.spec.ts:216-446; e2e/annotation-button-colours.spec.ts:308; e2e/annotation-bulk-refused.spec.ts:122.

## 19. Highlighted ranges

- Not syntax. After a global search, the editor marks all matches of the search in the open file with class `cm-selectionMatch` (M/plugins/highlight-ranges.ts:19-41; source/win-main/MainEditor.vue:2044-2059).
- The marks move with edits (M/plugins/highlight-ranges.ts:19-41). A search with no result for the file clears them (source/win-main/MainEditor.vue:2044-2059).
- Click, hover, menu, key: none. Rendered constructs do not show their source because of a mark.
- Tests: no test found.

## 20. Folding and its gutter

### 20.1 What folds

| Construct | Folded range | file:line |
| --- | --- | --- |
| ATX heading at the start of a line | From the end of the heading to before the next top-level heading of the same or a higher level, else to the end of the document | M/code-folding/markdown.ts:51-82 |
| Setext heading, text line | From the end of the text line, underline included, to before the next Setext heading of the same or a higher level in the same block. ATX headings do not stop it. Inference, see below | node_modules/@codemirror/lang-markdown/dist/index.js:26-55 |
| Setext heading, underline | As an ATX heading. Inference | M/code-folding/markdown.ts:55-77 |
| Pandoc div, YAML frontmatter | From the end of the first line to the end | P/parser/markdown-parser.ts:176-182 |
| List item, block quote, code block, paragraph, HTML block, over more than one line | From the end of the first line to the end | node_modules/@codemirror/lang-markdown/dist/index.js:11-16 |
| Pipe table | Does not fold. It is a widget | node_modules/@codemirror/lang-markdown/dist/index.js:63-69 |

- Reason for the Setext rows: the fold service of lang-markdown is asked first, because `markdownEditor` (M/editor-extension-sets.ts:342) comes before `markdownFolding` (376). It knows headings only by the names `ATXHeading1`, `SetextHeading1` and so on (node_modules/@codemirror/lang-markdown/dist/index.js:26-29). The parser here names ATX headings `ATXHeading`. This was read, not run.
- A heading in a list, quote or div does not end the fold of a top-level heading (M/code-folding/markdown.ts:29-45).

### 20.2 Gutter and keys

- Icons: `⌄` open, `›` folded (node_modules/@codemirror/language/dist/index.js:1562-1579). They are invisible until the pointer is over the gutters (P/editor.css:349-363). Click on an icon folds or unfolds.
- Folded text shows as `…` (P/theme/editor.ts:512-515). A click on it unfolds (CodeMirror default).
- Keys (source/common/commands/command-registry.ts:296-328): fold at cursor Ctrl-Shift-[ (macOS Cmd-Alt-[); unfold at cursor Ctrl-Shift-] (macOS Cmd-Alt-]); fold all Ctrl-Alt-[; unfold all Ctrl-Alt-].
- No configuration key. Folds survive a reload (1.9).
- Tests: test/editor-heading-folding.spec.ts:67,82,86,90; test/pandoc-deep-headings.spec.ts:92; e2e/remote-change-keeps-place.spec.ts:198,221. No test found for Setext, list, quote, div or code block folds.

## 21. Visible whitespace

- Key `editor.showWhitespace`. On: marks for spaces and tabs, marks for trailing whitespace, and `¶` at the end of each line (M/plugins/highlight-whitespace.ts:38-58,179).
- No `¶` on a folded line or at a line end in code, YAML frontmatter, Pandoc div marks or Pandoc attributes (60-68,91-98).
- The `¶` has no width and ignores the pointer (128-147). Copied text does not contain it, because it is not in the document.
- Tests: no test found.

## 22. Line numbers

- Key `editor.showMarkdownLineNumbers`. Width 3 to 6 characters; a longer number is cut (M/plugins/line-numbers.ts:64-86). Click: no action.
- Code files (TeX, YAML, JSON) always have line numbers (M/editor-extension-sets.ts:282-290).
- Test: test/editor-line-number-gutter.spec.ts:29.

## 23. Writing modes and appearance

### 23.1 Typewriter mode

- Command `toggle-typewriter-mode`, Mod-Alt-t (source/common/commands/command-registry.ts:771). Acts only on the editor with the focus (source/win-main/MainEditor.vue:606-613).
- The line of the caret has a border and a background (M/plugins/typewriter.ts:96-103,126-138). The text has a margin of half the window height above and below (28-37).
- The caret line goes to the centre after each document change and when the mode changes. A move of the caret alone does not scroll (72-76).
- The state belongs to the editor and is not saved in the configuration (M/util/configuration.ts:185-188).
- Tests: no test of the behaviour found; test/editor-configuration-ownership.spec.ts:57 names the key only.

### 23.2 Distraction-free mode, muted lines

- Key Mod-j (source/common/commands/command-registry.ts:768). Only the active file shows; tabs and side bars are hidden (source/win-main/EditorPane.vue:6-52,187-196).
- With `muteLines` on, all lines except the line of the main caret have opacity 0.2 (M/plugins/distraction-free.ts:27-60). With `muteLines` off, no line is muted. Outside this mode no line is muted.
- Tests: e2e/distraction-free-restart.spec.ts:150,177 (window state). No test found for the muted lines.

### 23.3 Readability colours

- Status bar button `Readability mode (%s)` (source/win-main/MainStatusbar.vue:50-56,300-301). The state belongs to the editor.
- Key `editor.readabilityAlgorithm`: "dale-chall", "gunning-fog", "coleman-liau", "automated-readability".
- Each sentence of the visible text gets a background from green (score 0) to red (score 10) (M/plugins/readability.ts:27-39,314-336). A sentence ends at `.`, `:`, `!` or `?` with whitespace after it, or at a newline (238).
- Scores (n = words per sentence): Dale-Chall 115-161; Gunning-Fog 162-196; Coleman-Liau 197-211; automated index 212-229 (M/plugins/readability.ts). A difficult word is longer than the mean plus two standard deviations.
- The colours are computed again only when the document or the visible part changes, not when the mode or the algorithm changes (297-301). So a toggle alone does not change the colours until the next edit or scroll. Inference from code.
- Tests: test/editor-configuration-ownership.spec.ts:123-137 (toggle state). No test found for the colours.

### 23.4 Themes

- Key `display.theme`. Five themes, each light and dark (P/theme/index.ts:20-24):

| Theme | Primary colour | Selection light / dark | Fonts, other |
| --- | --- | --- | --- |
| berlin | #1cb27e | #b4f0aacc / #5aaa50cc | Code font Inconsolata |
| bielefeld | #ffb46c | #cdcdaa / var(--grey-6) | Liberation Mono |
| bordeaux | #1bd4e9 | #b8f0f6cc / #0c616acc | Inconsolata; background #fffff8 / #002b36; links underlined |
| frankfurt | #1d75b3 | #c8dcf0cc / #1d3786cc | Crimson; code Inconsolata |
| karl-marx-stadt | #dc2d2d | #fbceb1 / #a32323b3 | System sans font; code Inconsolata |

- Source of the table: P/theme/themes/berlin.ts, bielefeld.ts, bordeaux.ts, frankfurt.ts:18-42, karl-marx-stadt.ts:16-41. Common values: P/theme/editor.ts:121-372.
- Dark editor: `darkModeEditor` "match" follows the application, "dark" and "light" are fixed (P/theme/dark-mode.ts:134-146). Mod-Alt-d toggles the dark mode of the application (source/common/commands/command-registry.ts:762).
- Tests: test/editor-theme-mode.spec.ts:5; e2e/editor-theme-mode.spec.ts:211. No test found for the five palettes.

## 24. Default context menu of ordinary text

### 24.1 When it shows

- Right-click on text. No menu when the pointer is not over a document position (M/plugins/default-context-menu.ts:35-37).
- On a link, image, address or reference: the link menu (41-46). On a citation: the citation menu (48-54). Neither is in this part.
- With no selection, the word at the pointer is selected first (70-75).
- Failure: reported through `reportError`; no menu (78).
- Contract: docs/agents/commands-keys-menus.md:15-20,102-108.

### 24.2 Items, in order

| Order | Label | Condition | Action |
| --- | --- | --- | --- |
| 1 | Annotate for AI… | Text was selected before the right-click (M/plugins/default-context-menu.ts:56-63) | Opens the dialog of 18.5 |
| 2 | Create reference label… | The target can take a label and has none (68) | Opens the label dialog |
| 3 | Add to dictionary | Spelling mark at the pointer (M/context-menu/default-menu.ts:153-173) | Adds the word to the user dictionary and clears its marks (217-247) |
| 4 | the suggestions, or `No suggestions` (disabled) | with item 3 (189-215) | Replaces the word |
| 5 | Add to prose completion dictionary | The position is in prose and there is a word (43-73,273-276) | Adds the word |
| 6 | Bold, Italic | | 5.4 |
| 7 | Link, Bullet list, Numbered list, Task list, Block quote | | 12.4, 9, 8 |
| 8 | Table (submenu) | | `2 rows × 2 columns` to `4 rows × 4 columns`, nine items; replaces the selection by an empty pipe table (source/common/commands/editing-menu-items.ts:81-101; M/context-menu/menu-accelerator.ts:75-93) |
| 9 | Cut, Copy, Copy as HTML, Paste, Paste without style | | 24.3 |
| 10 | Select all | | |
| 11 | Transform (submenu) | | 24.4 |

- Separators: after items 1-2 together, after 3, after 4, after 5, after 6, after 8, after 9, after 10 (M/context-menu/default-menu.ts:217-286).
- Items 6 to 11 have no enabled condition in the code: they are always enabled (M/context-menu/default-menu.ts:251-271).
- The right-click on a misspelled word selects that word (167-173).
- The findings behind items 3 and 4: [checks.md](checks.md).

### 24.3 Clipboard items

- Copy as HTML: puts the rendered HTML and the source text on the clipboard (M/util/copy-paste-cut.ts:30-56). Key Mod-Alt-c. Failure: toast `Copy as HTML failed: %s`.
- Paste without style: inserts the plain text (M/util/copy-paste-cut.ts:63-72). Key Mod-Shift-v.
- Cut, Copy, Paste, Select all: focus the editor and run the item of the application menu (M/context-menu/menu-accelerator.ts:99-110).

### 24.4 Transform submenu, in order

1. Zap gremlins; Strip duplicate spaces; Italics to quotes; Quotes to italics; Remove excess line breaks
2. separator; Straighten quotes; Convert quotes to Magic Quotes; Ensure double quotes; Double quotes to single; Single quotes to double
3. separator; Emdash — Add spaces around; Emdash — Remove spaces around
4. separator; To sentence case; To title case

Source: M/context-menu/transform-items.ts:43-165. They act on the prose of the selected text. Formulas, code, raw TeX, citation keys, labels, addresses, attributes and the front matter stay byte for byte ([#300](https://github.com/dzackgarza/zettlr-pandoc/issues/300)). Zap gremlins takes the control characters from all of the selection.

### 24.5 Services, failures

- Suggestions: LanguageTool, or IPC `dictionary-provider` `suggest` (M/context-menu/default-menu.ts:107-123,175-187). Add to dictionary: IPC `dictionary-provider` `add`; failure is reported (227-243). Add to prose completion: IPC `add-prose-completion`; a refusal shows a refusal message (43-73).

### 24.6 Tests

- e2e/editor-context-menu.spec.ts:190,211,266,308; test/annotation-context-menu.spec.ts:63,73; test/prose-completion-context-menu.spec.ts:62,81; test/command-registry.spec.ts:40,68,90,101; e2e/user-dictionary-write-refused.spec.ts:110; e2e/prose-completion-refused.spec.ts:89; e2e/quarto-reference-label.spec.ts:166-242; e2e/preview-citation-failure.spec.ts:193; test/transform-selected-text/*.spec.ts; test/build-pipe-table.spec.ts:94.

## 25. Points that the reading left open

The packaged application settled the points as follows.

1. Text of a TeX error (3.6): the first line of the MathJax message. The case `equations.errors` has `Missing close brace`, `Double exponent: use braces to clarify`, `Extra \left or missing \right`, `Misplaced &`, `Missing superscript or subscript argument`.
2. An error that the equation renderer itself raises (3.6): no text provokes one, because these errors say that the host has no MathJax. The packaged application always has it. So there is no case.

Conclusions from code that were not run: Setext fold ranges (20.1), no undo step for reject (17.6), readability colours after a toggle (23.3), the block quote mark that the commands do not remove (4.5, 8).

Behaviour without a covering test is marked "No test found" in each section.
