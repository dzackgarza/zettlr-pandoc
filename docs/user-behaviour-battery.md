# The user-behaviour battery

What a person does in this editor, one behaviour to a row. A session that
tries the application as its user works through this list and writes down what
it found; it does not decide during the run what to try.

**Why it exists.** The first live trial had no list. It tried what came to
mind, reported on that, and passed over ordinary acts such as scrolling
quickly, which failed for the author on the same day. A gap in an improvised
trial is invisible, because nothing says what was left out. Here each
untried row says so.

**Where the rows come from.** From the published manual test plans and
command indexes of mature editors, and from the commands, menus, settings and
rendered elements of this application. The Source column names them. A row
that is missing is added with its source; a row is removed only when the
application no longer has the behaviour.

**How a row is judged.** The same action runs on the same document and the
same screen in the program of the Reference column, and both values are
written down next to each other. The list holds no tolerance: with no
reference the result is unknown, not good or bad. Vim is the reference for
the handling of text. Gummi and `latexmk` are the references for drawings and
the PDF. Where Vim has no counterpart, a graphical program is named. Anything
inconvenient, odd or surprising is recorded too, not only a delay.

**Order.** The constant acts of a writer first (TY to RE), then the rest.
The BG rows cross these acts with work in the background.

**Documents.** Real ones of the author, always as copies:

| Name | Document | Size |
| --- | --- | --- |
| talk | `writing/talks/2026-12-k3-moduli/source-comparison.md` (71 KB) and `main.md` (31 KB) of the research repository, with TikZ figures and tables | small, dense |
| dissertation | `Dissertation.md` of the notes repository | 457 KB |
| notes | `HomologicalAlgebra.md` (404 KB) and `LieAlgebraF22.md` (377 KB) of the notes repository | 0.4 MB |
| books | `conway1999sphere.md` (2.0 MB), `peters-sterk_symmetric-quadratic-forms.md` (1.65 MB) and `huybrechts_k3_lectures.md` (1.45 MB) of the research repository | 1.4 to 2.0 MB |

The notes repository is private: its text and pictures of it stay out of
public issues.

**Status.** Each document of a row is `not tried` or `tried`, with the issue
of a defect that was found. The measured values of a run, both columns, are
in the results file of that run beside this one.

**Sources.**

| Key | Source |
| --- | --- |
| VS | [Smoke test of VS Code](https://github.com/microsoft/vscode/wiki/Smoke-Test) |
| VT | [An iteration test plan of VS Code](https://github.com/microsoft/vscode/wiki/December-Test-Plan) |
| VB | [Basic editing in VS Code](https://code.visualstudio.com/docs/editing/codebasics) |
| IME | [Input method test of VS Code](https://github.com/microsoft/vscode/wiki/IME-Test) |
| BR | [Smoke tests of Brackets](https://github.com/adobe/brackets/wiki/Brackets-Smoke-Tests) |
| BP | [Performance testing of Brackets](https://github.com/adobe/brackets/wiki/Performance-Testing) |
| EC | [Manual test of the Eclipse text editor](https://eclipse.googlesource.com/platform/eclipse.platform.ui/+/35425c5c4e8141d5fd16b02977905a5e225cfd61/tests/org.eclipse.ui.tests/Manual%20Component%20Tests/TextEditor.txt) |
| MK, ME, MF | Mozilla Composer test cases: [keyboard and selection](https://www-archive.mozilla.org/quality/browser/front-end/testcases/composer/composer-kybd-nav), [editing](https://www-archive.mozilla.org/quality/browser/front-end/testcases/composer/composer-editing), [find and replace](https://www-archive.mozilla.org/quality/browser/front-end/testcases/composer/composer-find-replace) |
| MS | [Mozilla keyboard scrolling and focus test cases](https://www-archive.mozilla.org/quality/browser/front-end/testcases/keyboard-nav/scrolling) |
| UG | [Ubuntu test plan of GNOME Text Editor](https://wiki.ubuntu.com/DesktopTeam/TestPlans/GnomeTextEditor) |
| KA | [Areas to test in Kate](https://community.kde.org/Getinvolved/Quality/Beta/4.10/AreasToTest/Kate) |
| DO | [Text editor behaviour list of Donner](https://jwmcglynn.github.io/donner/md_docs_2design__docs_2text__editor__behavior.html) |
| OL | [Keyboard shortcuts of Overleaf](https://docs.overleaf.com/navigating-in-the-editor/keyboard-shortcuts) |
| TX | [Manual of TeXstudio](https://texstudio-org.github.io/) |
| VI | Index of commands and `scroll.txt` in the help of Vim 9.1 |
| CM | The default key maps of CodeMirror 6 (`@codemirror/commands`, `search`, `autocomplete`, `language`) |
| APP | This repository: `source/common/commands/command-registry.ts` (a name in code type is a command id), the menus, the context menus, `source/win-preferences/schema/`, the renderers, the specs of `e2e/` |
| trial | The first live trial (its findings are the sub-issues of #269) |
| brief | The examples of actions that the work order of this battery names |

## TY. Typing

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| TY01 | Type a sentence at ordinary speed in the middle of a paragraph | gvim | BP, brief | talk, dissertation, notes, books: not tried |
| TY02 | Type a burst as fast as a fast typist (12 keys a second) in the middle of a paragraph | gvim | BP | talk, dissertation, notes, books: not tried |
| TY03 | Type at the very start of the document | gvim | DO | talk, dissertation, notes, books: not tried |
| TY04 | Jump to the end of the document and type at once | gvim | brief, VI `<C-End>` | talk, dissertation, notes, books: not tried |
| TY05 | Type on the last visible line until the text runs past the bottom of the view | gvim | VI | talk, dissertation, notes, books: not tried |
| TY06 | Type in a paragraph until its line wraps onto a new screen line | gvim | VT, VI | talk, dissertation, notes, books: not tried |
| TY07 | Hold one letter key down for three seconds | gvim | VI | talk, dissertation, notes, books: not tried |
| TY08 | Type in a source line of several thousand characters | gvim | BP long lines | talk, notes, books: not tried |
| TY09 | Type in a heading | gvim | APP render headings | talk, dissertation, notes, books: not tried |
| TY10 | Type in a list item | gvim | APP render lists | talk, dissertation, notes: not tried |
| TY11 | Type in a block quote | gvim | APP render blockquotes | talk, dissertation, notes: not tried |
| TY12 | Type inside a fenced div | gvim | APP render divs | talk, dissertation, notes: not tried |
| TY13 | Type inside a footnote definition | gvim | APP render footnotes | talk, dissertation, notes: not tried |
| TY14 | Type inside the YAML front matter | gvim | APP render YAML card | talk, dissertation, notes: not tried |
| TY15 | Type in an empty new document | gvim | DO empty buffer | talk: not tried |
| TY16 | Press Enter in the middle of a paragraph | gvim | VI `i_<CR>`, DO | talk, dissertation, notes, books: not tried |
| TY17 | Press Enter at the end of a list item, then again on the empty item | Overleaf has no counterpart; Kate | APP keymap Enter | talk, dissertation, notes: not tried |
| TY18 | Hold Enter for two seconds | gvim | VI | talk, dissertation, notes, books: not tried |
| TY19 | Insert a blank line below without moving to the line end (Ctrl+Enter) | VS Code list; no local reference | CM `insertBlankLine` | talk, dissertation, notes: not tried |
| TY20 | Split the line at the caret (Ctrl+O on macOS) | gvim | CM `splitLine` | talk: not tried |
| TY21 | Tab and Shift+Tab in a list item | Kate | APP keymap Tab, OL | talk, dissertation, notes: not tried |
| TY22 | Tab in plain text | gvim | APP keymap Tab, DO | talk, dissertation, notes: not tried |
| TY23 | Indent and unindent with Ctrl+] and Ctrl+[ | gvim | CM `indentMore`, VB | talk, dissertation, notes: not tried |
| TY24 | Reindent a selection | gvim | `selection-indent` | talk, dissertation, notes: not tried |
| TY25 | Type a bracket, a quote and a dollar sign: the closing character appears; type over it | Kate | APP prefs closing pairs, DO | talk, dissertation, notes: not tried |
| TY26 | Backspace between an empty bracket pair removes both | Kate | CM `deleteBracketPair` | talk, dissertation, notes: not tried |
| TY27 | Type a bracket or a star with text selected: the selection is wrapped | Kate | APP keymap | talk, dissertation, notes: not tried |
| TY28 | Type accented letters, CJK and emoji | gvim | DO UTF-8, IME | talk, notes: not tried |
| TY29 | Compose text with an input method and commit it | mousepad | IME | talk: not tried |
| TY30 | Transpose two characters (Ctrl+T on macOS keymap) | gvim | CM `transposeChars` | talk: not tried |
| TY31 | Toggle overtype with Insert and type | gvim | VB, VI `i_<Insert>` | talk: not tried |
| TY32 | Type with Caps Lock on, then press shortcuts | gvim | VT keyboard | talk: not tried |
| TY33 | Type while the previous save is still running | gvim | brief | talk, dissertation, notes, books: not tried |
| TY34 | Pause for ten seconds, then type: the first letters after the pause | gvim | BP | talk, dissertation, notes, books: not tried |
| TY35 | Type for several minutes without a stop in one document | gvim | BP | talk, dissertation, notes, books: not tried |

## DE. Deleting

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| DE01 | Press Backspace once in a paragraph | gvim | VI `i_<BS>` | talk, dissertation, notes, books: not tried |
| DE02 | Hold Backspace for three seconds inside a paragraph | gvim | brief | talk, dissertation, notes, books: not tried |
| DE03 | Hold Backspace across the start of a paragraph into the one above | gvim | DO merge lines | talk, dissertation, notes, books: not tried |
| DE04 | Hold Backspace backwards through inline formulas | gvim | brief, APP render math | talk, dissertation, notes, books: not tried |
| DE05 | Hold Backspace backwards through a displayed formula | gvim | brief, APP render math | talk, dissertation, notes: not tried |
| DE06 | Press Delete once; hold Delete for three seconds | gvim | VI `i_<Del>` | talk, dissertation, notes, books: not tried |
| DE07 | Hold Delete forwards through formulas and into the next paragraph | gvim | DO merge lines | talk, dissertation, notes: not tried |
| DE08 | Delete the word before the caret (Ctrl+Backspace), once and held | gvim | brief, VI `i_CTRL-W` | talk, dissertation, notes, books: not tried |
| DE09 | Delete the word after the caret (Ctrl+Delete), once and held | gvim | CM `deleteGroupForward` | talk, dissertation, notes, books: not tried |
| DE10 | Delete to the line end (Ctrl+K on macOS) | gvim | CM `deleteToLineEnd` | talk: not tried |
| DE11 | Delete the whole line (Ctrl+Shift+K), once and held | gvim | CM `deleteLine`, OL | talk, dissertation, notes, books: not tried |
| DE12 | Delete a selection of a few words | gvim | DO | talk, dissertation, notes, books: not tried |
| DE13 | Delete a selection of several hundred lines | gvim | DO | dissertation, notes, books: not tried |
| DE14 | Select all and delete, then undo | gvim | DO, UG | talk, dissertation, notes, books: not tried |
| DE15 | Backspace at the start and Delete at the end of the document: nothing happens | gvim | DO no-op | talk, dissertation, notes, books: not tried |
| DE16 | Backspace at the start of a list item and of a heading | gvim | APP keymap Backspace | talk, dissertation, notes: not tried |
| DE17 | Delete a fence line of a fenced div and type it again | gvim | APP render divs | talk, dissertation, notes: not tried |
| DE18 | Delete one dollar sign of a formula and type it again | gvim | APP render math | talk, dissertation, notes: not tried |

## MV. Moving the caret by keyboard

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| MV01 | Press Left or Right once; hold each for three seconds | gvim | brief, VI | talk, dissertation, notes, books: not tried |
| MV02 | Press Up or Down once; hold each for three seconds | gvim | brief, VI | talk, dissertation, notes, books: not tried |
| MV03 | Hold Down across formulas, figures and tables | gvim | brief, APP render | talk, dissertation, notes: not tried |
| MV04 | Hold Up from the end of the document | gvim | VI | talk, dissertation, notes, books: not tried |
| MV05 | Up and Down inside a wrapped paragraph move by screen line and keep the column | gvim | VI `gj`, DO | talk, dissertation, notes, books: not tried |
| MV06 | Move by word (Ctrl+Left, Ctrl+Right), once and held | gvim | VI, DO | talk, dissertation, notes, books: not tried |
| MV07 | Move by syntax node (Ctrl+Alt+Left, Ctrl+Alt+Right) | none | APP keymap | talk, notes: not tried |
| MV08 | Home and End on a wrapped line, pressed once and twice | gvim | VI, VT | talk, dissertation, notes, books: not tried |
| MV09 | Page Down and Page Up, pressed once | gvim | VI, MS | talk, dissertation, notes, books: not tried |
| MV10 | Hold Page Down for three seconds; hold Page Up | gvim | brief, MS | talk, dissertation, notes, books: not tried |
| MV11 | Ctrl+Home and Ctrl+End | gvim | VI, OL | talk, dissertation, notes, books: not tried |
| MV12 | Ctrl+Home and Ctrl+End pressed in quick turn, five times | gvim | VI | talk, dissertation, notes, books: not tried |
| MV13 | Go to a line by number | gvim | `search-go-to-line`, VS, OL | talk, dissertation, notes, books: not tried |
| MV14 | Jump to the matching bracket (Ctrl+Shift+\) | gvim | CM, VI `%` | talk, notes: not tried |
| MV15 | Go back and forward in the history of the pane | gvim | `nav-history-back`, `nav-history-forward`, VI `CTRL-O` | talk, dissertation, notes: not tried |
| MV16 | Go to the next and the previous problem (F8, Shift+F8) | VS Code list; none local | `nav-next-problem`, `nav-previous-problem` | talk, notes: not tried |
| MV17 | Go to a heading from the table of contents | Kate | APP sidebar ToC | talk, dissertation, notes, books: not tried |
| MV18 | Move into a rendered inline formula with Right and out at the other side | none | APP render math | talk, dissertation, notes: not tried |
| MV19 | Move into a rendered block formula with Down and out below | none | APP render math | talk, dissertation, notes: not tried |
| MV20 | Move over a rendered link, citation, cross reference and wikilink | none | APP render | talk, dissertation, notes: not tried |
| MV21 | Arrow keys with a selection: the caret goes to its start or end | gvim (mswin keys) | MK | talk, dissertation, notes, books: not tried |
| MV22 | Move the caret out of view by scrolling, then press an arrow key | gvim | VI, VT | talk, dissertation, notes, books: not tried |
| MV23 | Move the caret out of view by scrolling, then type a letter | mousepad | VT | talk, dissertation, notes, books: not tried |

## SE. Selecting

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| SE01 | Shift+Left/Right, once and held for three seconds | gvim | MK, DO | talk, dissertation, notes, books: not tried |
| SE02 | Shift+Up/Down, held for three seconds | gvim | MK | talk, dissertation, notes, books: not tried |
| SE03 | Shift+Ctrl+Left/Right by word | gvim | MK, DO | talk, dissertation, notes, books: not tried |
| SE04 | Shift+Home, Shift+End | gvim | CM | talk, dissertation, notes, books: not tried |
| SE05 | Shift+Page Down held | gvim | CM | talk, dissertation, notes, books: not tried |
| SE06 | Shift+Ctrl+Home, Shift+Ctrl+End | gvim | CM | talk, dissertation, notes, books: not tried |
| SE07 | Select all (Ctrl+A) | gvim | `select-all`, UG | talk, dissertation, notes, books: not tried |
| SE08 | Double click a word | gvim | brief, MK | talk, dissertation, notes, books: not tried |
| SE09 | Triple click a line or paragraph | gvim | brief, MK | talk, dissertation, notes, books: not tried |
| SE10 | Double click and drag: extends by whole words | gvim | MK | talk, dissertation, notes, books: not tried |
| SE11 | Click, then Shift+click further down, further up, and beyond a screen | gvim | MK | talk, dissertation, notes, books: not tried |
| SE12 | Drag a selection inside the view | gvim | MK | talk, dissertation, notes, books: not tried |
| SE13 | Drag a selection past the bottom edge and hold: the view scrolls | gvim | brief, DO | talk, dissertation, notes, books: not tried |
| SE14 | Drag a selection past the top edge and hold | gvim | brief, DO | talk, dissertation, notes, books: not tried |
| SE15 | Drag a selection with the pointer outside the window | gvim | brief | talk, dissertation, notes, books: not tried |
| SE16 | Drag a selection across formulas, a figure and a table | gvim | APP render | talk, dissertation, notes: not tried |
| SE17 | Scroll with the wheel while the mouse button is held in a selection | gvim | DO | talk, dissertation, notes, books: not tried |
| SE18 | Select line (Alt+L), pressed several times | gvim `V` | `selection-line`, VT | talk, dissertation, notes, books: not tried |
| SE19 | Select the parent syntax (Ctrl+Shift+Space), several times | none | `selection-parent-syntax` | talk, notes: not tried |
| SE20 | Undo and redo a selection (Ctrl+U, Alt+U) | none | `selection-undo`, `selection-redo` | talk: not tried |
| SE21 | Select the next occurrence (Ctrl+D), several times, and type | Kate | `search-select-next`, VB | talk, dissertation, notes, books: not tried |
| SE22 | Select all matches of the search and type | Kate | `search-select-matches`, VB | talk, dissertation, notes, books: not tried |
| SE23 | Add a caret above or below (Ctrl+Alt+Up/Down) and type | gvim block insert | CM `addCursorAbove`, VB | talk, dissertation, notes: not tried |
| SE24 | Add a caret with Ctrl+click and type | Kate | VB | talk, dissertation, notes: not tried |
| SE25 | Rectangular selection with Alt+drag | gvim `CTRL-V` | VB, VI | talk, notes: not tried |
| SE26 | Escape with several carets returns to one | Kate | CM `simplifySelection` | talk: not tried |
| SE27 | Move a line up or down with Alt+Up/Down, once and held | Kate | CM `moveLineUp`, VB | talk, dissertation, notes, books: not tried |
| SE28 | Copy a line up or down with Alt+Shift+Up/Down | Kate | CM `copyLineUp`, VB | talk, dissertation, notes: not tried |
| SE29 | Click elsewhere removes a selection | gvim | MK | talk, dissertation, notes, books: not tried |
| SE30 | Click on a selection without a drag | mousepad | MK | talk, dissertation, notes, books: not tried |
| SE31 | The word and character counts follow a selection | mousepad | APP status bar | talk, dissertation, notes, books: not tried |

## SC. Scrolling

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| SC01 | Turn the wheel one notch | gvim | VI, MS | talk, dissertation, notes, books: not tried |
| SC02 | Turn the wheel at an ordinary reading pace for ten seconds | gvim | BP scrolling framerate | talk, dissertation, notes, books: not tried |
| SC03 | Flick the wheel hard down, several flicks in a row | gvim | brief, a report of the author | talk, dissertation, notes, books: not tried |
| SC04 | Flick the wheel hard down, then up at once | gvim | brief, a report of the author | talk, dissertation, notes, books: not tried |
| SC05 | Scroll from the top to the end of the document in one go | gvim | BP | talk, dissertation, notes, books: not tried |
| SC06 | Scroll quickly through a part that is all formulas | gvim | a report of the author, BP | talk, dissertation, notes: not tried |
| SC07 | Scroll quickly through a part with TikZ figures and images | gvim | BR inline editor | talk, dissertation, notes: not tried |
| SC08 | Scroll quickly through a part with tables | gvim | BP | talk, dissertation, notes: not tried |
| SC09 | The same quick scrolls in the raw view | gvim | a report of the author | talk, dissertation, notes, books: not tried |
| SC10 | Scroll again through a part that was shown before | gvim | BP | talk, dissertation, notes, books: not tried |
| SC11 | Scroll by touch pad in small steps (smooth events) | mousepad | MS | talk, dissertation, notes, books: not tried |
| SC12 | Drag the scroll bar thumb slowly | gvim | EC, KA | talk, dissertation, notes, books: not tried |
| SC13 | Drag the scroll bar thumb quickly to the end and back | gvim | brief, KA | talk, dissertation, notes, books: not tried |
| SC14 | Click in the trough of the scroll bar | gvim | EC | talk, dissertation, notes, books: not tried |
| SC15 | Middle click in the trough of the scroll bar | gvim | EC | talk, dissertation, notes, books: not tried |
| SC16 | Press the scroll bar, then type | gvim | EC, trial | talk, dissertation, notes, books: not tried |
| SC17 | Scroll by line without moving the caret (Ctrl+Up/Down) | gvim `CTRL-E` | VT line scrolling, TX | talk, dissertation, notes, books: not tried |
| SC18 | Shift+wheel: scroll sideways over a wide formula or table | gvim | VI | talk, dissertation, notes: not tried |
| SC19 | Scroll inside a wide code block, table or formula | none | APP render | talk, dissertation, notes: not tried |
| SC20 | The wheel over a popup, tooltip or side panel scrolls that, not the text | Kate | MS | talk, dissertation, notes: not tried |
| SC21 | Scroll, stop, and read: the text under the eye stays where it is while drawings appear | gvim | trial | talk, dissertation, notes, books: not tried |
| SC22 | Scroll while a key is held down | gvim | brief | talk, dissertation, notes, books: not tried |
| SC23 | Scroll straight after opening a document | gvim | brief | talk, dissertation, notes, books: not tried |
| SC24 | Scroll with the caret inside a formula that shows its source | gvim | APP render math | talk, dissertation, notes: not tried |
| SC25 | Scroll in the PDF, the image and the comparison view | Gummi | APP viewers | talk: not tried |
| SC26 | Zoom in and out with Ctrl+wheel | mousepad | VB, APP menu View | talk, dissertation, notes, books: not tried |

## CK. Clicking in the text

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| CK01 | Click in a paragraph: the caret lands at the letter under the pointer | gvim | MK | talk, dissertation, notes, books: not tried |
| CK02 | Click in five different paragraphs quickly one after another | gvim | a report of the author | talk, dissertation, notes, books: not tried |
| CK03 | Click right of the end of a line and below the last line | gvim | MK | talk, dissertation, notes, books: not tried |
| CK04 | Click in the left margin or gutter | gvim | VB | talk, dissertation, notes, books: not tried |
| CK05 | Click on a rendered inline formula | none (Overleaf's visual editor is not available here) | APP render math | talk, dissertation, notes: not tried |
| CK06 | Click on a rendered displayed formula | none | APP render math | talk, dissertation, notes: not tried |
| CK07 | Click beside, above and under a displayed formula | none | APP render math | talk, dissertation, notes: not tried |
| CK08 | Click on a rendered figure | none | APP render TikZ | talk, dissertation, notes: not tried |
| CK09 | Click on a rendered image | none | APP render images | talk, dissertation, notes: not tried |
| CK10 | Click into a table cell | LibreOffice Writer | APP table editor | talk, dissertation, notes: not tried |
| CK11 | Click on a link, citation, cross reference, wikilink and URL, with and without Ctrl | Kate for URLs | APP render links | talk, dissertation, notes: not tried |
| CK12 | Click on a footnote mark | none | APP render footnotes | talk, dissertation, notes: not tried |
| CK13 | Click on a task check box | none | APP render tasks | talk, dissertation, notes: not tried |
| CK14 | Click on a fenced div title and on its fold mark | none | APP render divs | talk, dissertation, notes: not tried |
| CK15 | Click on a heading mark | none | APP render headings | talk, dissertation, notes: not tried |
| CK16 | Click on the front matter card and on its fields | none | APP render YAML | talk, dissertation, notes: not tried |
| CK17 | Shift+click on a rendered formula, figure or citation | none | APP e2e shift-click-widgets | talk, dissertation, notes: not tried |
| CK18 | Right click in text, on a formula, a link, an image, a citation, a table, a marked word | Kate | APP context menus | talk, dissertation, notes: not tried |
| CK19 | Press Escape or click elsewhere to close a context menu, then type | Kate | MS | talk, dissertation, notes: not tried |
| CK20 | Hover a citation, reference, footnote, link, wikilink and formula | none | APP tooltips | talk, dissertation, notes: not tried |
| CK21 | Move the pointer over many links quickly | none | APP tooltips | talk, dissertation, notes: not tried |
| CK22 | Middle click in the text pastes the primary selection on Linux | gvim | ME | talk, dissertation, notes: not tried |

## VW. Raw and rendered view

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| VW01 | Switch from the rendered view to the raw view | none | APP status bar Raw/Preview | talk, dissertation, notes, books: not tried |
| VW02 | Switch back | none | APP status bar Raw/Preview | talk, dissertation, notes, books: not tried |
| VW03 | Switch five times quickly | none | brief | talk, dissertation, notes, books: not tried |
| VW04 | The place in the text stays on the same line after a switch | none | APP | talk, dissertation, notes, books: not tried |
| VW05 | Type at once after a switch | gvim | brief | talk, dissertation, notes, books: not tried |
| VW06 | Scroll at once after a switch | gvim | brief | talk, dissertation, notes, books: not tried |
| VW07 | Switch with a selection, with an open search, with folded sections | none | APP | talk, dissertation, notes: not tried |
| VW08 | Undo across a switch | none | APP | talk, dissertation, notes: not tried |
| VW09 | The source under the caret shows when it enters an element and hides when it leaves | none | APP prefs show syntax | talk, dissertation, notes: not tried |
| VW10 | Lines do not jump up or down when an element shows its source | none | trial | talk, dissertation, notes: not tried |

## RE. Editing in and beside rendered elements

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| RE01 | Type a new inline formula from an empty line to the closing dollar | gvim | APP render math | talk, dissertation, notes: not tried |
| RE02 | Type a new displayed formula, `$$` and `\[` | gvim | APP render math | talk, dissertation, notes: not tried |
| RE03 | Edit one letter inside an inline formula | gvim | brief | talk, dissertation, notes: not tried |
| RE04 | Edit one letter inside a displayed formula of many lines | gvim | brief | talk, dissertation, notes: not tried |
| RE05 | Type directly before and directly after an inline formula | gvim | brief | talk, dissertation, notes: not tried |
| RE06 | Type on the line directly above and directly under a displayed formula | gvim | brief | talk, dissertation, notes: not tried |
| RE07 | Break a formula (unclosed brace) and repair it | Gummi | APP render math | talk, dissertation, notes: not tried |
| RE08 | Use a macro of the author's macro files in a formula | latexmk | APP macros | talk, dissertation, notes: not tried |
| RE09 | Define a macro in the document and use it | latexmk | APP macros | talk, dissertation, notes: not tried |
| RE10 | The rendered formula against the typeset one | latexmk, Gummi | brief | talk, dissertation, notes: not tried |
| RE11 | From the last letter of a formula to its new drawing | Gummi preview | brief | talk, dissertation, notes: not tried |
| RE12 | Edit one coordinate in a TikZ picture: until the new drawing | Gummi, latexmk | brief, APP TikZ | talk, dissertation, notes: not tried |
| RE13 | Type outside a TikZ picture: the picture is not drawn again | none | a report of the author | talk, dissertation, notes: not tried |
| RE14 | Type directly above and directly under a figure | gvim | brief | talk, dissertation, notes: not tried |
| RE15 | A TikZ picture with an error: message, and the text stays editable | Gummi | APP TikZ | talk, dissertation, notes: not tried |
| RE16 | An `\input` figure and its file changed outside | latexmk | APP TikZ | talk, dissertation: not tried |
| RE17 | Open the visual TikZ editor on a figure, change it, return | none | APP TikZ | talk: not tried |
| RE18 | Render a picture for the first time and again after a restart | latexmk | APP TikZ | talk, dissertation, notes: not tried |
| RE19 | Copy an equation as code | none | APP context equation | talk, dissertation, notes: not tried |
| RE20 | Type inside a code block, change its language | Kate | APP render code | talk, notes: not tried |
| RE21 | Type inside a theorem div; change its title | gvim | APP render divs | talk, dissertation, notes: not tried |
| RE22 | Edit a field of the front matter card | gvim | APP render YAML | talk, dissertation, notes: not tried |
| RE23 | Type a footnote and its text | gvim | `md-insert-footnote` | talk, dissertation, notes: not tried |
| RE24 | Rename a heading by typing in it: the table of contents follows | Kate | APP sidebar ToC | talk, dissertation, notes: not tried |
| RE25 | Make and tick a task list | none | `md-task-list` | talk, notes: not tried |
| RE26 | Add an image by typing its path | none | APP render images | talk, notes: not tried |
| RE27 | Resize or restrict images (width and height settings) | none | APP prefs image size | talk: not tried |
| RE28 | Horizontal rules, emphasis, strong, strike, highlight, super- and subscript as typed | pandoc HTML output | APP render | talk, dissertation, notes: not tried |
| RE29 | Raw HTML, raw LaTeX blocks and comments as typed | pandoc, latexmk | APP render | talk, dissertation, notes: not tried |

## CB. Clipboard, drag and drop

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| CB01 | Copy, cut and paste a word | gvim | `copy`, `cut`, `paste`, ME, UG | talk, dissertation, notes, books: not tried |
| CB02 | Copy, cut and paste by menu and by context menu | mousepad | ME, EC | talk: not tried |
| CB03 | Cut and copy with nothing selected (whole line) | Kate | DO | talk, dissertation, notes: not tried |
| CB04 | Paste ten lines | gvim | ME | talk, dissertation, notes, books: not tried |
| CB05 | Paste a block of 500 lines | gvim | brief | talk, dissertation, notes, books: not tried |
| CB06 | Paste a block of 5,000 lines with formulas | gvim | brief | talk, dissertation, notes, books: not tried |
| CB07 | Paste the same text ten times quickly | gvim | ME | talk, dissertation, notes, books: not tried |
| CB08 | Paste over a selection | gvim | ME, DO | talk, dissertation, notes, books: not tried |
| CB09 | Paste rich text from a web page | LibreOffice Writer | APP paste handler | talk, notes: not tried |
| CB10 | Paste as plain text (Ctrl+Shift+V) | LibreOffice Writer | `edit-paste-as-plain` | talk, notes: not tried |
| CB11 | Paste text copied from a PDF | gvim | ME | talk, notes: not tried |
| CB12 | Paste a table from a spreadsheet | LibreOffice Writer | APP paste handler | talk, notes: not tried |
| CB13 | Paste an image: the dialog, name and folder | LibreOffice Writer | APP paste image | talk: not tried |
| CB14 | Paste a URL over a selected word | none | APP paste handler | talk, notes: not tried |
| CB15 | Copy as HTML: a phrase, a list, a cell, a theorem, the whole document | pandoc | `edit-copy-as-html` | talk, notes: not tried |
| CB16 | Copy across a formula, a figure and a table, paste in another program | gvim | ME | talk, dissertation, notes: not tried |
| CB17 | Copy in the app, close the app, paste elsewhere | gvim | ME | talk: not tried |
| CB18 | Drag a selection to another place in the text | mousepad | ME | talk, dissertation, notes: not tried |
| CB19 | Drag a file from the file manager into the text | Kate | BR | talk: not tried |
| CB20 | Drag an image into the text | LibreOffice Writer | BR, APP drop handler | talk: not tried |
| CB21 | Drag a document of the workspace into the text: a wikilink | none | APP e2e | talk, notes: not tried |
| CB22 | Drag a file from the desktop into the workspace tree | Kate | VS, BR | talk: not tried |

## UN. Undo and redo

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| UN01 | Type a sentence, undo step by step, redo step by step | gvim | `undo`, `redo`, ME, UG | talk, dissertation, notes, books: not tried |
| UN02 | Hold Ctrl+Z for three seconds, then hold Ctrl+Shift+Z | gvim | brief | talk, dissertation, notes, books: not tried |
| UN03 | What one undo takes back after a sentence, a paste, a deletion | gvim, mousepad | ME | talk, dissertation, notes, books: not tried |
| UN04 | Undo a change that is out of view: where the view goes | gvim | trial | talk, dissertation, notes, books: not tried |
| UN05 | Undo a large paste and a large deletion | gvim | ME | talk, dissertation, notes, books: not tried |
| UN06 | Undo a replace all | gvim | ME, MF | talk, dissertation, notes, books: not tried |
| UN07 | Undo after a save, after a format, after a rename of a reference | gvim | ME | talk, dissertation, notes: not tried |
| UN08 | Type after an undo: the redo steps are gone | gvim | DO | talk: not tried |
| UN09 | Undo back to the saved text: the change mark goes | gvim | EC, UG | talk, dissertation, notes, books: not tried |
| UN10 | Undo after switching to another tab and back | gvim | APP | talk, dissertation, notes: not tried |
| UN11 | Undo after closing and reopening a document | gvim (undofile) | APP | talk, dissertation, notes: not tried |

## FR. Find and replace in the document

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| FR01 | Open the search, type a word, press Enter | gvim | `search-find`, MF | talk, dissertation, notes, books: not tried |
| FR02 | Matches appear while the word is typed | gvim incsearch | MF | talk, dissertation, notes, books: not tried |
| FR03 | Next and previous match, once and held | gvim | `search-find-next`, `search-find-previous`, MF | talk, dissertation, notes, books: not tried |
| FR04 | A word with hundreds of matches | gvim | MF | dissertation, notes, books: not tried |
| FR05 | A word with no match | gvim | MF | talk, dissertation, notes, books: not tried |
| FR06 | The search wraps at the end and at the start | gvim | MF | talk, dissertation, notes, books: not tried |
| FR07 | Case, whole word and regular expression options | Kate | MF, VT | talk, dissertation, notes: not tried |
| FR08 | Search for a formula source, a tab, a line break | gvim | MF | talk, dissertation, notes: not tried |
| FR09 | A match inside a rendered formula, a fold or a figure | none | APP render | talk, dissertation, notes: not tried |
| FR10 | Search for the selected text | Kate | VB | talk, dissertation, notes, books: not tried |
| FR11 | Replace one match, then the next | gvim | `search-replace`, MF | talk, dissertation, notes, books: not tried |
| FR12 | Replace all, few matches | gvim | MF, brief | talk, dissertation, notes, books: not tried |
| FR13 | Replace all, hundreds of matches | gvim | MF, brief | dissertation, notes, books: not tried |
| FR14 | Replace with nothing and with the same word | gvim | MF | talk: not tried |
| FR15 | Replace with groups of a regular expression | gvim | UG | talk: not tried |
| FR16 | Type in the document while the search panel is open | Kate | MF | talk, dissertation, notes, books: not tried |
| FR17 | Close the search with Escape: where the caret is | gvim | MF | talk, dissertation, notes, books: not tried |
| FR18 | Go to line: a number past the end, a letter, a relative number | gvim | DO | talk: not tried |

## FM. Formatting and transformations

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| FM01 | Bold and italic on a selection, on a word under the caret, with nothing selected; again to remove | LibreOffice Writer | `md-bold`, `md-italic`, OL | talk, dissertation, notes: not tried |
| FM02 | Code, strikethrough, bullet list, numbered list, block quote from the Format menu | LibreOffice Writer | APP menu Format | talk, dissertation, notes: not tried |
| FM03 | Highlight a selection | LibreOffice Writer | `md-highlight` | talk, notes: not tried |
| FM04 | Insert a link on a selection and with a URL in the clipboard | LibreOffice Writer | `md-insert-link` | talk, notes: not tried |
| FM05 | Insert an image | LibreOffice Writer | `md-insert-image` | talk: not tried |
| FM06 | Insert a comment | none | `md-comment` | talk: not tried |
| FM07 | Toggle line comment and block comment | Kate | `edit-toggle-comment`, `edit-toggle-block-comment`, OL | talk: not tried |
| FM08 | Format the document by command | none | `md-format-document`, VS format | talk, dissertation, notes, books: not tried |
| FM09 | Format the document, then undo | none | `md-format-document` | talk, dissertation, notes: not tried |
| FM10 | Format on save | none | APP prefs General | talk, dissertation, notes, books: not tried |
| FM11 | Zap gremlins | none | `tr-zap-gremlins` | talk: not tried |
| FM12 | Strip duplicate spaces | gvim `:s` | `tr-strip-duplicate-spaces` | talk, notes: not tried |
| FM13 | Sentence case and title case | Kate | `tr-sentence-case`, `tr-title-case`, OL case | talk: not tried |
| FM14 | Italics to quotes and quotes to italics | none | `tr-italics-to-quotes`, `tr-quotes-to-italics` | talk: not tried |
| FM15 | Remove excess line breaks | gvim `J` | `tr-remove-line-breaks` | talk, notes: not tried |
| FM16 | Straighten quotes and convert to Magic Quotes | none | `tr-straighten-quotes`, `tr-quotes-to-magic` | talk: not tried |
| FM17 | Ensure double quotes; double to single; single to double | none | `tr-ensure-double-quotes`, `tr-double-quotes-to-single`, `tr-single-quotes-to-double` | talk: not tried |
| FM18 | Em dash: add and remove spaces | none | `tr-emdash-add-spaces`, `tr-emdash-remove-spaces` | talk: not tried |
| FM19 | A transformation on the whole of a long document | gvim | APP context Transform | dissertation, notes, books: not tried |
| FM20 | Toggle the Tab key focus mode | VS Code list | `misc-toggle-tab-focus`, VS accessibility | talk: not tried |
| FM21 | Insert the current file's ID; copy the ID | none | `generate-id`, `copy-id` | talk: not tried |

## CO. Completion, snippets, QuickTeX

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| CO01 | A completion list opens while typing: how often, and what Enter, Tab and Escape do | Kate, Gummi | `autocomplete-accept`, trial | talk, dissertation, notes: not tried |
| CO02 | Ask for completion with Ctrl+Space | Kate | `autocomplete-invoke`, OL | talk, dissertation, notes: not tried |
| CO03 | Move in the list with arrows and Page Down; scroll it; click an entry | Kate | CM | talk, dissertation, notes: not tried |
| CO04 | Keep typing through an open list without accepting | Kate | VS intellisense | talk, dissertation, notes, books: not tried |
| CO05 | Complete a citation key after `@` and inside brackets | Gummi, Kate | APP autocomplete citations, OL | talk, dissertation, notes: not tried |
| CO06 | Complete a cross reference label | none | APP autocomplete references | talk, dissertation, notes: not tried |
| CO07 | Complete a file after `[[` | none | APP autocomplete files | talk, dissertation, notes: not tried |
| CO08 | Complete a heading, a tag, an emoji, a code language, a phrase | none | APP autocomplete | talk, notes: not tried |
| CO09 | Complete a TeX command inside a formula | Gummi | APP autocomplete tex | talk, dissertation, notes: not tried |
| CO10 | Expand a snippet and go through its fields with Tab | none | APP snippets, CM | talk, dissertation, notes: not tried |
| CO11 | Expand a QuickTeX keyword in text and inside a formula, then Space | gvim with QuickTeX | APP QuickTeX | talk, dissertation, notes: not tried |
| CO12 | Type a whole paragraph of mathematics with QuickTeX at full speed | gvim with QuickTeX | APP QuickTeX | talk, dissertation, notes: not tried |
| CO13 | Autocorrect replacement while typing; undo it with Backspace | LibreOffice Writer | APP prefs autocorrect | talk: not tried |
| CO14 | Magic Quotes while typing, in text and in a formula | LibreOffice Writer | APP prefs Magic Quotes, status bar | talk: not tried |
| CO15 | Add a word to the prose completion dictionary | none | APP context default | talk: not tried |

## TB. Tables

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| TB01 | Click into a cell and type | LibreOffice Writer | APP table editor | talk, dissertation, notes: not tried |
| TB02 | Type in a cell that holds a formula | LibreOffice Writer | APP table editor | talk, dissertation, notes: not tried |
| TB03 | Tab and Shift+Tab through cells; Tab in the last cell | LibreOffice Writer | APP keymap table | talk, dissertation, notes: not tried |
| TB04 | Enter, arrows, Home and End in a cell and across its border | LibreOffice Writer | APP keymap table | talk, dissertation, notes: not tried |
| TB05 | Insert a table from the menu | LibreOffice Writer | APP menu Insert Table | talk: not tried |
| TB06 | Insert a row above or below, a column left or right | LibreOffice Writer | `table-add-row-before`, `table-add-row-after`, `table-add-col-before`, `table-add-col-after` | talk: not tried |
| TB07 | Move a row or a column | LibreOffice Writer | `table-swap-prev-row`, `table-swap-next-row`, `table-swap-prev-col`, `table-swap-next-col` | talk: not tried |
| TB08 | Align a column left, center, right | LibreOffice Writer | `table-align-col-left`, `table-align-col-center`, `table-align-col-right` | talk: not tried |
| TB09 | Align the source of the table | none | `table-align` | talk: not tried |
| TB10 | Clear and delete a row, a column, the table | LibreOffice Writer | APP context table | talk: not tried |
| TB11 | Sort by a column | LibreOffice Writer | APP context table | talk: not tried |
| TB12 | Select several cells by dragging and by Shift+arrows; copy; paste | LibreOffice Writer | APP table editor | talk: not tried |
| TB13 | Type a pipe table by hand in the rendered view | gvim | APP table editor | talk, notes: not tried |
| TB14 | Edit a wide table and one of a hundred rows | LibreOffice Writer | APP table editor | talk, notes: not tried |
| TB15 | Undo inside a table | LibreOffice Writer | APP table editor | talk: not tried |
| TB16 | Grid tables and tables with captions | pandoc | APP render tables | talk, dissertation, notes: not tried |

## RF. Citations, references, links

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| RF01 | Follow the link at the caret (F12) and by Ctrl+click | none | `nav-follow-link` | talk, dissertation, notes: not tried |
| RF02 | Follow a link, then go back to the place left | gvim tags | `nav-history-back` | talk, dissertation, notes: not tried |
| RF03 | Hover a citation with a known and with an unknown key | none | APP tooltips | talk, dissertation, notes: not tried |
| RF04 | Open the PDF of a citation | none | APP context citation | talk: not tried |
| RF05 | A document without a bibliography; a bibliography changed outside | none | APP citations | talk, dissertation, notes: not tried |
| RF06 | Create a reference label | none | APP context reference | talk, notes: not tried |
| RF07 | Rename a label: preview, apply, undo | none | APP references | talk, notes: not tried |
| RF08 | Follow a wikilink to an existing and to a missing document | none | APP wikilinks | talk, notes: not tried |
| RF09 | Rename a document that others link to | none | APP link update | talk: not tried |
| RF10 | Find a reference (reference search in the launcher) | none | APP launcher | talk, dissertation, notes: not tried |
| RF11 | Equation, theorem, figure, table, section and list reference as shown and as exported | latexmk | APP references | talk, dissertation, notes: not tried |
| RF12 | Remove a link; copy a link; copy an image; open an image | LibreOffice Writer | APP context link and image | talk: not tried |

## FO. Folding

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| FO01 | Fold and unfold at the caret and by the gutter | Kate | `folding-fold-at-cursor`, `folding-unfold-at-cursor`, VS | talk, dissertation, notes, books: not tried |
| FO02 | Fold all and unfold all | Kate | `folding-fold-all`, `folding-unfold-all` | talk, dissertation, notes, books: not tried |
| FO03 | Move, type, scroll and search with folds closed | Kate | VB | talk, dissertation, notes, books: not tried |
| FO04 | Folds after a tab switch and after a reopen | Kate | APP | talk, dissertation, notes: not tried |

## TP. Tabs and panes

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| TP01 | Open five documents, one after another | gvim tabs | BP opening files | talk, dissertation, notes, books: not tried |
| TP02 | Switch to the next and previous tab, once | gvim tabs | `next-tab`, `previous-tab`, MS | talk, dissertation, notes, books: not tried |
| TP03 | Hold Ctrl+Tab for three seconds | gvim tabs | brief | talk, dissertation, notes, books: not tried |
| TP04 | Click ten tabs quickly | Kate | brief | talk, dissertation, notes, books: not tried |
| TP05 | Type at once after a tab switch | gvim tabs | MS focus | talk, dissertation, notes, books: not tried |
| TP06 | Place, selection and folds are kept across a tab switch | gvim tabs | APP e2e tab-return-state | talk, dissertation, notes, books: not tried |
| TP07 | Close a tab, with and without unsaved text | Kate | `close-tab`, VS data loss | talk, dissertation, notes: not tried |
| TP08 | Close with the middle button and the cross | Kate | APP tabs | talk: not tried |
| TP09 | Close all, close others | Kate | APP tabs, BR | talk: not tried |
| TP10 | Reopen the closed tab: text and place | Kate | `reopen-closed-tab` | talk, dissertation, notes: not tried |
| TP11 | Move a tab by dragging; pin a tab | Kate | APP tabs, BR | talk: not tried |
| TP12 | More tabs than the bar can hold | Kate | APP tabs | talk: not tried |
| TP13 | Split the view to the right and below; close a pane | gvim splits | APP tabs, BR | talk, dissertation, notes: not tried |
| TP14 | Drag the border between panes, slowly and quickly | gvim splits | brief, BR | talk, dissertation, notes, books: not tried |
| TP15 | Drag a tab to another pane | Kate | BR | talk: not tried |
| TP16 | The same document in two panes: type in one, watch the other | gvim splits | BR | talk, dissertation, notes, books: not tried |
| TP17 | Scroll one pane while the other stays | gvim splits | BR | talk, dissertation, notes, books: not tried |
| TP18 | Tab context menu: copy path, copy ID, reveal, move | Kate | APP tabs | talk: not tried |
| TP19 | Focus after closing a tab, a pane, a dialog, a menu | Kate | MS | talk, dissertation, notes: not tried |

## WI. Window, zoom, display

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| WI01 | Resize the window by dragging its corner, slowly and quickly | gvim | brief, BR | talk, dissertation, notes, books: not tried |
| WI02 | Maximize and restore | gvim | VB | talk, dissertation, notes, books: not tried |
| WI03 | A narrow window and a very wide window | gvim | BR | talk, dissertation, notes: not tried |
| WI04 | Full screen and back | gvim | `toggle-fullscreen` | talk, dissertation, notes: not tried |
| WI05 | Minimize and bring back | gvim | `minimize-window` | talk: not tried |
| WI06 | Zoom in, zoom out, reset, once and held | gvim font size | `zoom-in`, `zoom-out`, `reset-zoom`, BR font size | talk, dissertation, notes, books: not tried |
| WI07 | Switch to another program and back, then type | gvim | MS | talk, dissertation, notes, books: not tried |
| WI08 | Another window covers the app and goes away | gvim | a report of the author | talk, dissertation, notes, books: not tried |
| WI09 | Show and hide the sidebar | Kate | `toggle-navigation-sidebar` | talk, dissertation, notes, books: not tried |
| WI10 | Drag the border of the sidebar | Kate | BR | talk, dissertation, notes, books: not tried |
| WI11 | Distraction-free mode: in, type, scroll, out | FocusWriter | `toggle-distraction-free` | talk, dissertation, notes: not tried |
| WI12 | Typewriter mode: type, move, scroll | gvim scrolloff=999 | `toggle-typewriter-mode` | talk, dissertation, notes, books: not tried |
| WI13 | Dark mode and back, with a long document open | Kate | `toggle-theme` | talk, dissertation, notes, books: not tried |
| WI14 | File information panel | none | `toggle-file-meta` | talk: not tried |
| WI15 | A new window; the same document in both; type in one | gvim | `new-window` | talk, dissertation, notes: not tried |
| WI16 | Close the window with unsaved text | gvim | `close-window`, VS data loss | talk: not tried |
| WI17 | Reload the window | none | `reload-window` | talk: not tried |
| WI18 | Developer tools and logs open and close | none | `toggle-devtools`, `open-logs` | talk: not tried |
| WI19 | A second screen with another scale factor | gvim | VB | talk: not tried |
| WI20 | Hide the app (macOS) | none | `hide`, `hide-others` | talk: not tried |

## FI. Files

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| FI01 | New Markdown, TeX, YAML and JSON file | gvim | `new-file`, APP menu File | talk: not tried |
| FI02 | New folder | Kate | APP menu File | talk: not tried |
| FI03 | Open a file by dialog, from the command line and from a file manager | gvim | `open-file`, UG | talk, dissertation, notes, books: not tried |
| FI04 | From the open command to readable text; to text that takes a letter; to finished drawings | gvim, Gummi | BP opening files | talk, dissertation, notes, books: not tried |
| FI05 | Type before the document has finished loading | gvim | brief | talk, dissertation, notes, books: not tried |
| FI06 | Open a recent file; clear the recent files | Kate | APP menu File | talk: not tried |
| FI07 | Open a file by the launcher (Go to file) | Kate quick open | `open-file-launcher`, VS quick open | talk: not tried |
| FI08 | Previous and next file | gvim | APP menu File | talk: not tried |
| FI09 | Open a workspace, close a workspace, two workspaces at once | Kate | `open-workspace`, VS multi root | talk: not tried |
| FI10 | Save | gvim | `save-file` | talk, dissertation, notes, books: not tried |
| FI11 | Hold Ctrl+S, or press it after every word | gvim | brief | talk, dissertation, notes, books: not tried |
| FI12 | Save all; save all and close | Kate | APP menu Window | talk: not tried |
| FI13 | Type during and straight after a save | gvim | APP e2e save-after-typing | talk, dissertation, notes, books: not tried |
| FI14 | The saved bytes equal the text shown: line ends, last line, encoding | gvim | BR encoding, DO | talk, dissertation, notes, books: not tried |
| FI15 | A file with CRLF line ends, a byte order mark, tabs, no final newline | gvim | BR encoding | talk: not tried |
| FI16 | Autosave | Kate | APP prefs autosave, VB | talk, dissertation, notes: not tried |
| FI17 | Rename a file in the app: tree, title bar and menu | Kate | `rename-file`, BR | talk, notes: not tried |
| FI18 | Duplicate a file | Kate | APP context file | talk: not tried |
| FI19 | Delete a file: question, trash | Kate | `delete-file`, VS, BR | talk: not tried |
| FI20 | Move a file to another folder by dragging | Kate | VS, BR | talk: not tried |
| FI21 | Copy path, copy filename, reveal in the file browser | Kate | APP context file | talk: not tried |
| FI22 | Properties of a file and a folder | Kate | APP context | talk: not tried |
| FI23 | Hide and unhide a file or folder; edit the file filters | Kate | APP context ignore | talk: not tried |
| FI24 | Import files | pandoc | APP menu File | talk: not tried |
| FI25 | Add a file to a Quarto book | none | APP context file | talk: not tried |
| FI26 | A read-only file; a full disk; a file without permission | gvim | UG, APP | talk: not tried |
| FI27 | Open a 2 MB file twice in turn | gvim | BP | books: not tried |
| FI28 | Open an image, a PDF, a file of an unknown kind | Kate | APP viewers, UG | talk: not tried |
| FI29 | Close and reopen a document: the place in the text | gvim viminfo | brief | talk, dissertation, notes, books: not tried |

## EX. Changes from outside

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| EX01 | Another program changes the open file, no unsaved text here | gvim | BR, trial | talk, dissertation, notes, books: not tried |
| EX02 | Another program changes the open file, unsaved text here | gvim | BR, trial | talk, dissertation, notes: not tried |
| EX03 | Another program appends to the file every second while one types here | gvim | BR | talk, dissertation, notes: not tried |
| EX04 | Another program renames or deletes the open file | gvim | BR | talk, dissertation, notes: not tried |
| EX05 | Git switches a branch under the workspace | Kate | BR | talk: not tried |
| EX06 | Many files appear in the workspace at once | Kate | BR | talk: not tried |

## XP. Export and print

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| XP01 | Export to PDF, first time and again | latexmk, Gummi | `export-file`, UG | talk, dissertation, notes, books: not tried |
| XP02 | Type, scroll and switch tabs while the export runs | gvim | brief | talk, dissertation, notes, books: not tried |
| XP03 | Export to HTML, Word and LaTeX | pandoc | `export-file` | talk, dissertation, notes: not tried |
| XP04 | Export with an error in the text | Gummi | APP export | talk, dissertation, notes: not tried |
| XP05 | Export with an undefined citation or reference | latexmk | APP export | talk, dissertation, notes: not tried |
| XP06 | Cancel an export and its save dialog | none | APP export | talk: not tried |
| XP07 | The PDF opens; export again while it is open | Gummi | APP export | talk: not tried |
| XP08 | Export a project; export a Quarto book | none | APP export | talk: not tried |
| XP09 | Print | mousepad | APP menu File, UG | talk, dissertation, notes: not tried |

## SB. Sidebar and file tree

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| SB01 | Scroll the file tree of a large workspace | Kate | BR | talk: not tried |
| SB02 | Expand and collapse folders, quickly | Kate | BR | talk: not tried |
| SB03 | Move in the tree with arrows, Enter, typing a name | Kate | VS explorer | talk: not tried |
| SB04 | Sort, group and display options of the explorer | Kate | APP explorer view | talk: not tried |
| SB05 | Filter files by name | Kate | `filter-files` | talk: not tried |
| SB06 | The tree follows the active document | Kate | APP e2e | talk: not tried |
| SB07 | Table of contents: long list, scroll, click, follows the caret | Kate | APP sidebar ToC | talk, dissertation, notes, books: not tried |
| SB08 | References view, related files view | none | APP sidebar | talk, dissertation, notes: not tried |
| SB09 | Switch between the sidebar views quickly | Kate | APP sidebar | talk, dissertation, notes, books: not tried |

## WS. Search in the workspace and launcher

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| WS01 | Search all files for a word, a phrase, a regular expression | grep, Kate | `find-in-workspace`, VS search | talk: not tried |
| WS02 | Type more letters while the search runs; stop it | Kate | VS search | talk: not tried |
| WS03 | Open a result; go through results | Kate | VS search | talk: not tried |
| WS04 | Filter by folder and file; dismiss a result; replace in files | Kate | VS search | talk: not tried |
| WS05 | The command launcher: open, type, run, cancel | Kate | `open-command-launcher`, VS | talk: not tried |
| WS06 | Run a recipe of the justfile from the launcher | none | APP launcher | talk: not tried |
| WS07 | Open the launcher and type at once | Kate | brief | talk: not tried |

## PR. Problems, lint, spelling

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| PR01 | Problems appear and go while typing | Gummi | APP Problems | talk, dissertation, notes, books: not tried |
| PR02 | Open the Problems view, scroll, click a problem | Kate | `show-problems`, VS | talk, dissertation, notes, books: not tried |
| PR03 | Hover a mark; use its fix | Kate | APP lint tooltip | talk, dissertation, notes: not tried |
| PR04 | Fix All: preview, apply, undo | none | APP Fix All | talk, dissertation, notes: not tried |
| PR05 | Ignore a rule | none | APP ignore rules | talk: not tried |
| PR06 | A wrong word is marked; right click; take a suggestion; add it to the dictionary | LibreOffice Writer | APP context default, UG | talk, dissertation, notes: not tried |
| PR07 | Type while a long document is checked | gvim | brief | talk, dissertation, notes, books: not tried |
| PR08 | LanguageTool: check, suggestion, ignore | none | APP LanguageTool | talk, notes: not tried |

## AN. Annotations, review, comparison

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| AN01 | Annotate a selection; answer; resolve; delete | LibreOffice Writer comments | `annotate-selection` | talk: not tried |
| AN02 | Show and hide the annotations panel | LibreOffice Writer | `toggle-annotation-panel` | talk, dissertation, notes: not tried |
| AN03 | Type before and inside an annotated passage | LibreOffice Writer | APP annotations | talk, dissertation, notes: not tried |
| AN04 | An outside edit under review: accept, reject, accept all, next and previous | LibreOffice Writer changes | APP review bar | talk, dissertation, notes: not tried |
| AN05 | Type, scroll and save while a review is open | LibreOffice Writer | APP review | talk, dissertation, notes: not tried |
| AN06 | Compare two versions or files | gvim diff | APP comparison, VB compare | talk: not tried |

## ST. Status bar and other windows

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| ST01 | Each item of the status bar, clicked quickly in turn | Kate | APP status bar, VS status bar | talk, dissertation, notes: not tried |
| ST02 | Word and character count while typing | LibreOffice Writer | APP status bar | talk, dissertation, notes, books: not tried |
| ST03 | Readability mode | none | APP status bar | talk, notes: not tried |
| ST04 | Pomodoro timer: start, end, sound | none | APP status bar | talk: not tried |
| ST05 | Notification centre | none | APP | talk: not tried |
| ST06 | Pandoc quick reference: open, search, insert | none | APP quick help | talk: not tried |
| ST07 | Assets manager | none | `open-assets-manager` | talk: not tried |
| ST08 | Tags manager | none | APP menu File | talk: not tried |
| ST09 | Statistics window | none | APP windows | talk: not tried |
| ST10 | Project properties | none | APP windows | talk: not tried |
| ST11 | Log viewer | none | `open-logs` | talk: not tried |
| ST12 | Update window | none | APP windows | talk: not tried |
| ST13 | About; documentation; tutorial; support and website links | none | `open-docs`, APP menu Help | talk: not tried |
| ST14 | First start with no settings (onboarding) | none | VS first user, APP onboarding | talk: not tried |
| ST15 | Import a translation and a dictionary; clear the FSAL cache | none | APP menu | talk: not tried |
| ST16 | Open the preferences, search, change, close | Kate | `open-preferences`, UG | talk: not tried |
| ST17 | Change a shortcut and use it | Kate | VS shortcuts, APP prefs | talk: not tried |

## BG. Typing and scrolling while something else runs

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| BG01 | Type while a TikZ picture is being drawn | gvim | brief | talk, dissertation, notes: not tried |
| BG02 | Type while the workspace is being read after a start | gvim | brief | talk, dissertation, notes, books: not tried |
| BG03 | Type while the lint of a long document runs | gvim | brief | talk, dissertation, notes, books: not tried |
| BG04 | Type while Flowmark formats | gvim | brief | talk, dissertation, notes, books: not tried |
| BG05 | Type while a workspace search runs | gvim | brief | talk, dissertation, notes: not tried |
| BG06 | Type while another document loads in the other pane | gvim | brief | talk, dissertation, notes, books: not tried |
| BG07 | Type while the citation library loads | gvim | brief | talk, dissertation, notes: not tried |
| BG08 | Type while the machine is busy with a LaTeX build outside the app | gvim | brief | talk, dissertation, notes, books: not tried |
| BG09 | Scroll while each of these runs | gvim | brief | talk, dissertation, notes, books: not tried |
| BG10 | Click and select while each of these runs | gvim | brief | talk, dissertation, notes, books: not tried |

## LS. Start, quit, long use

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| LS01 | Start the app: until a window, until text, until a letter is taken | gvim, Gummi | BP | talk: not tried |
| LS02 | Start with ten tabs restored | Kate | VS data migration | talk, dissertation, notes, books: not tried |
| LS03 | Quit with unsaved text and with a new unnamed file | Kate | `quit`, VS data loss | talk, dissertation, notes: not tried |
| LS04 | Start again: tabs, place in the text, window size | Kate | VS data migration, BR | talk, dissertation, notes, books: not tried |
| LS05 | The app is killed; start again: unsaved text | gvim swap file | VS hot exit | talk, dissertation, notes: not tried |
| LS06 | Edit for an hour: does typing get slower, does memory grow | gvim | BP | talk, dissertation, notes, books: not tried |
| LS07 | Leave the app idle: processor use | gvim | BP | talk, dissertation, notes, books: not tried |
| LS08 | Start the app a second time while it runs | Kate | UG | talk: not tried |
| LS09 | Suspend and wake the machine | gvim | VB | talk: not tried |

## MO. Vim and Emacs input modes

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| MO01 | Vim mode: insert, normal, visual; `dd`, `ciw`, `.`, `/`, `u`, `:w` | gvim | APP prefs input mode, VI | talk, dissertation, notes, books: not tried |
| MO02 | Vim mode: hold `j` and `k`; Ctrl+D, Ctrl+F, `gg`, `G`, `zz` | gvim | APP prefs input mode, VI | talk, dissertation, notes, books: not tried |
| MO03 | Vim mode with rendered formulas: move into, change, leave | gvim | APP prefs input mode | talk, dissertation, notes: not tried |
| MO04 | Vim mode: marks, registers, macros, counts, block mode | gvim | VI | talk: not tried |
| MO05 | Emacs mode: the usual moves and kills | none | APP prefs input mode | talk: not tried |
| MO06 | Right-to-left writing direction | gvim | APP prefs direction | talk: not tried |

## PF. Preferences: change each setting while a long document is open, look at the effect, type, change it back

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| PF01 | general: Updates | Kate | APP `schema/general.ts` | talk: not tried |
| PF02 | general: Automatically check for updates | Kate | APP `schema/general.ts` | talk: not tried |
| PF03 | general: Application language | Kate | APP `schema/general.ts` | talk: not tried |
| PF04 | general: Autosave | Kate | APP `schema/general.ts` | talk: not tried |
| PF05 | general: Format Markdown on save | Kate | APP `schema/general.ts` | talk: not tried |
| PF06 | general: Default image folder | Kate | APP `schema/general.ts` | talk: not tried |
| PF07 | general: Behavior | Kate | APP `schema/general.ts` | talk: not tried |
| PF08 | general: Always load remote changes to the current file | Kate | APP `schema/general.ts` | talk: not tried |
| PF09 | general: Avoid opening files in new tabs if possible | Kate | APP `schema/general.ts` | talk: not tried |
| PF10 | general: Command launcher | Kate | APP `schema/general.ts` | talk: not tried |
| PF11 | general: Files kept in the "Recently opened files" and "Recently edited files" lists | Kate | APP `schema/general.ts` | talk: not tried |
| PF12 | appearance: Dark mode | Kate | APP `schema/appearance.ts` | talk: not tried |
| PF13 | appearance: Schedule dark mode automatically | Kate | APP `schema/appearance.ts` | talk: not tried |
| PF14 | appearance: Start dark mode at | Kate | APP `schema/appearance.ts` | talk: not tried |
| PF15 | appearance: End dark mode at | Kate | APP `schema/appearance.ts` | talk: not tried |
| PF16 | appearance: Editor Theme | Kate | APP `schema/appearance.ts` | talk: not tried |
| PF17 | appearance: Custom CSS | Kate | APP `schema/appearance.ts` | talk: not tried |
| PF18 | appearance: Open CSS editor | Kate | APP `schema/appearance.ts` | talk: not tried |
| PF19 | editor: Input mode | Kate | APP `schema/editor.ts` | talk: not tried |
| PF20 | editor: Writing direction | Kate | APP `schema/editor.ts` | talk: not tried |
| PF21 | editor: Markdown rendering | Kate | APP `schema/editor.ts` | talk: not tried |
| PF22 | editor: Choose between preview mode ("WYSIWYG) or raw mode ("WYSIWYM"). | Kate | APP `schema/editor.ts` | talk: not tried |
| PF23 | editor: Render citations | Kate | APP `schema/editor.ts` | talk: not tried |
| PF24 | editor: Render iframes | Kate | APP `schema/editor.ts` | talk: not tried |
| PF25 | editor: Render images | Kate | APP `schema/editor.ts` | talk: not tried |
| PF26 | editor: Render links | Kate | APP `schema/editor.ts` | talk: not tried |
| PF27 | editor: Render formulae | Kate | APP `schema/editor.ts` | talk: not tried |
| PF28 | editor: Render tasks | Kate | APP `schema/editor.ts` | talk: not tried |
| PF29 | editor: Hide heading characters | Kate | APP `schema/editor.ts` | talk: not tried |
| PF30 | editor: Render emphasis | Kate | APP `schema/editor.ts` | talk: not tried |
| PF31 | editor: Render pandoc divs and spans | Kate | APP `schema/editor.ts` | talk: not tried |
| PF32 | editor: Render horizontal rules | Kate | APP `schema/editor.ts` | talk: not tried |
| PF33 | editor: Show Markdown syntax when the cursor is adjacent or inside an element | Kate | APP `schema/editor.ts` | talk: not tried |
| PF34 | editor: Default Formatting Characters | Kate | APP `schema/editor.ts` | talk: not tried |
| PF35 | editor: Table Editor | Kate | APP `schema/editor.ts` | talk: not tried |
| PF36 | editor: Distraction-free mode | Kate | APP `schema/editor.ts` | talk: not tried |
| PF37 | editor: Mute non-focused lines in distraction-free mode | Kate | APP `schema/editor.ts` | talk: not tried |
| PF38 | editor: Word counter | Kate | APP `schema/editor.ts` | talk: not tried |
| PF39 | editor: Show character count instead of word count | Kate | APP `schema/editor.ts` | talk: not tried |
| PF40 | editor: Readability mode | Kate | APP `schema/editor.ts` | talk: not tried |
| PF41 | editor: Readability Algorithm | Kate | APP `schema/editor.ts` | talk: not tried |
| PF42 | editor: Image size | Kate | APP `schema/editor.ts` | talk: not tried |
| PF43 | editor: Restrict width to % | Kate | APP `schema/editor.ts` | talk: not tried |
| PF44 | editor: Restrict height to % | Kate | APP `schema/editor.ts` | talk: not tried |
| PF45 | editor: Font size | Kate | APP `schema/editor.ts` | talk: not tried |
| PF46 | editor: Font size in pixels | Kate | APP `schema/editor.ts` | talk: not tried |
| PF47 | editor: Indentation | Kate | APP `schema/editor.ts` | talk: not tried |
| PF48 | editor: Tab size (in number of spaces) | Kate | APP `schema/editor.ts` | talk: not tried |
| PF49 | editor: Indent using tabs instead of spaces | Kate | APP `schema/editor.ts` | talk: not tried |
| PF50 | editor: Always indent the current line when pressing Tab | Kate | APP `schema/editor.ts` | talk: not tried |
| PF51 | editor: Snippets | Kate | APP `schema/editor.ts` | talk: not tried |
| PF52 | editor: Suggest emojis during autocompletion | Kate | APP `schema/editor.ts` | talk: not tried |
| PF53 | editor: Other settings | Kate | APP `schema/editor.ts` | talk: not tried |
| PF54 | editor: Show line numbers for Markdown files | Kate | APP `schema/editor.ts` | talk: not tried |
| PF55 | editor: Highlight whitespace | Kate | APP `schema/editor.ts` | talk: not tried |
| PF56 | editor: Show link previews | Kate | APP `schema/editor.ts` | talk: not tried |
| PF57 | editor: Accept autocomplete suggestion with Enter | Kate | APP `schema/editor.ts` | talk: not tried |
| PF58 | editor: Accept autocomplete suggestion with Tab | Kate | APP `schema/editor.ts` | talk: not tried |
| PF59 | editor: Automatically close matching character pairs | Kate | APP `schema/editor.ts` | talk: not tried |
| PF60 | file-manager: Display mode | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF61 | file-manager: Show file information | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF62 | file-manager: Show folders above files | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF63 | file-manager: Markdown document name display | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF64 | file-manager: Title if applicable | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF65 | file-manager: Display Markdown file extensions | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF66 | file-manager: File filters | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF67 | file-manager: Edit file filters… | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF68 | file-manager: Time display and sorting | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF69 | file-manager: Filename sorting | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF70 | file-manager: When sorting documents… | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF71 | file-manager: Workspace sorting | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF72 | file-manager: Sort workspaces manually | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF73 | file-manager: Collapse Workspaces Behavior | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF74 | file-manager: Require two steps to collapse workspaces | Kate | APP `schema/file-manager.ts` | talk: not tried |
| PF75 | citations: Citations | Kate | APP `schema/citations.ts` | talk: not tried |
| PF76 | citations: How would you like autocomplete to insert your citations? | Kate | APP `schema/citations.ts` | talk: not tried |
| PF77 | citations: Citation database (CSL JSON or BibTex) | Kate | APP `schema/citations.ts` | talk: not tried |
| PF78 | citations: CSL style of the editor and of the Pandoc exports (optional; not the PDF recipe) | Kate | APP `schema/citations.ts` | talk: not tried |
| PF79 | import-export: Import and export profiles | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF80 | import-export: Open import profiles editor | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF81 | import-export: Open export profiles editor | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF82 | import-export: Export settings | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF83 | import-export: Automatically open successfully exported files | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF84 | import-export: Preserve highlighted text on export | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF85 | import-export: Remove tags from files when exporting | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF86 | import-export: Internal links | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF87 | import-export: Destination folder for exported files | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF88 | import-export: Export items | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF89 | import-export: Export templates | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF90 | import-export: HTML template (HTML, reveal.js) | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF91 | import-export: LaTeX template (LaTeX, PDF, Beamer) | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF92 | import-export: Export filters | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF93 | import-export: Enabled export filters | Kate | APP `schema/import-export.ts` | talk: not tried |
| PF94 | snippets: Snippets | Kate | APP `schema/snippets.ts` | talk: not tried |
| PF95 | snippets: Snippets file | Kate | APP `schema/snippets.ts` | talk: not tried |
| PF96 | snippets: QuickTeX configuration | Kate | APP `schema/snippets.ts` | talk: not tried |
| PF97 | snippets: QuickTeX plugin directory | Kate | APP `schema/snippets.ts` | talk: not tried |
| PF98 | snippets: Open snippets editor | Kate | APP `schema/snippets.ts` | talk: not tried |
| PF99 | snippets: Open phrase completion dictionary | Kate | APP `schema/snippets.ts` | talk: not tried |
| PF100 | spellchecking: Spellchecking | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF101 | spellchecking: Select the languages for which you want to enable automatic spell checking. | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF102 | spellchecking: Install Dictionaries | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF103 | spellchecking: Open dictionary folder | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF104 | spellchecking: User Dictionary | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF105 | spellchecking: Prose completion dictionaries | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF106 | spellchecking: Primary completion file | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF107 | spellchecking: Additional completion files | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF108 | spellchecking: Open primary completion file | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF109 | spellchecking: LanguageTool | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF110 | spellchecking: Strictness | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF111 | spellchecking: Interpret English as | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF112 | spellchecking: Interpret German as | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF113 | spellchecking: Interpret Portuguese as | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF114 | spellchecking: Interpret Catalan as | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF115 | spellchecking: LanguageTool Provider | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF116 | spellchecking: Custom server address | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF117 | spellchecking: LanguageTool Username | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF118 | spellchecking: LanguageTool API key | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF119 | spellchecking: LanguageTool: Disabled rules | Kate | APP `schema/spellchecking.ts` | talk: not tried |
| PF120 | zettelkasten: Zettelkasten IDs | Kate | APP `schema/zettelkasten.ts` | talk: not tried |
| PF121 | zettelkasten: Pattern for generating new IDs | Kate | APP `schema/zettelkasten.ts` | talk: not tried |
| PF122 | zettelkasten: Pattern to detect Zettelkasten IDs | Kate | APP `schema/zettelkasten.ts` | talk: not tried |
| PF123 | zettelkasten: Internal links | Kate | APP `schema/zettelkasten.ts` | talk: not tried |
| PF124 | zettelkasten: Always use the file title as label for internal links | Kate | APP `schema/zettelkasten.ts` | talk: not tried |
| PF125 | zettelkasten: Use the file ID as link target if possible | Kate | APP `schema/zettelkasten.ts` | talk: not tried |
| PF126 | zettelkasten: Start a full-text search when following internal links | Kate | APP `schema/zettelkasten.ts` | talk: not tried |
| PF127 | zettelkasten: Zettelkasten folder | Kate | APP `schema/zettelkasten.ts` | talk: not tried |
| PF128 | autocorrect: Autocorrect | Kate | APP `schema/autocorrect.ts` | talk: not tried |
| PF129 | autocorrect: Autocorrect: Replacement Table | Kate | APP `schema/autocorrect.ts` | talk: not tried |
| PF130 | autocorrect: Match whole words | Kate | APP `schema/autocorrect.ts` | talk: not tried |
| PF131 | autocorrect: Magic Quotes | Kate | APP `schema/autocorrect.ts` | talk: not tried |
| PF132 | autocorrect: Double/Primary Quotes | Kate | APP `schema/autocorrect.ts` | talk: not tried |
| PF133 | autocorrect: Single/Secondary Quotes | Kate | APP `schema/autocorrect.ts` | talk: not tried |
| PF134 | advanced: Beta releases | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF135 | advanced: Notify me about beta releases | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF136 | advanced: Pattern for new file names | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF137 | advanced: Automatically create new files without asking for confirmation. | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF138 | advanced: Appearance | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF139 | advanced: Use native window appearance | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF140 | advanced: Enable window vibrancy | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF141 | advanced: Zoom behavior | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF142 | advanced: File Treatment | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF143 | advanced: Edit file filters… | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF144 | advanced: Iframe rendering whitelist | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF145 | advanced: Watchdog polling | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF146 | advanced: Activate watchdog polling | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF147 | advanced: Time to wait before writing a file is considered done (in ms) | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF148 | advanced: Deleting items | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF149 | advanced: Delete items irreversibly if moving them to trash fails | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF150 | advanced: Debug mode | Kate | APP `schema/advanced.ts` | talk: not tried |
| PF151 | advanced: Enable debug mode | Kate | APP `schema/advanced.ts` | talk: not tried |
