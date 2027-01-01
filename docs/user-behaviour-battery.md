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
of a defect that was found and the state the issue had at the end of the run.
"Own file" means a small file written for the run, which shows whether the act
works and not how it behaves in a large document. The values of a run, both
columns, the set-up and the exact acts are in the results file of that run
beside this one: [1 January 2027](user-behaviour-battery-results-2027-01-01.md).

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
| TY01 | Type a sentence at ordinary speed in the middle of a paragraph | gvim | BP, brief | talk, dissertation, notes, books: tried #270 (closed) |
| TY02 | Type a burst as fast as a fast typist (12 keys a second) in the middle of a paragraph | gvim | BP | talk, dissertation, notes, books: tried #270 (closed) |
| TY03 | Type at the very start of the document | gvim | DO | talk, dissertation, notes, books: tried #270 (closed) |
| TY04 | Jump to the end of the document and type at once | gvim | brief, VI `<C-End>` | talk, dissertation, notes, books: tried #270 (closed) |
| TY05 | Type on the last visible line until the text runs past the bottom of the view | gvim | VI | talk, dissertation, notes, books: tried |
| TY06 | Type in a paragraph until its line wraps onto a new screen line | gvim | VT, VI | talk, dissertation, notes, books: tried |
| TY07 | Hold one letter key down for three seconds | gvim | VI | talk, dissertation, notes, books: tried #270 (closed) |
| TY08 | Type in a source line of several thousand characters | gvim | BP long lines | own file: tried; talk, notes, books: not tried |
| TY09 | Type in a heading | gvim | APP render headings | own file: tried; talk, dissertation, notes, books: not tried |
| TY10 | Type in a list item | gvim | APP render lists | own file: tried; talk, dissertation, notes: not tried |
| TY11 | Type in a block quote | gvim | APP render blockquotes | own file: tried; talk, dissertation, notes: not tried |
| TY12 | Type inside a fenced div | gvim | APP render divs | own file: tried; talk, dissertation, notes: not tried |
| TY13 | Type inside a footnote definition | gvim | APP render footnotes | own file: tried; talk, dissertation, notes: not tried |
| TY14 | Type inside the YAML front matter | gvim | APP render YAML card | own file: tried #324 (closed); talk, dissertation, notes: not tried |
| TY15 | Type in an empty new document | gvim | DO empty buffer | own file: tried; talk: not tried |
| TY16 | Press Enter in the middle of a paragraph | gvim | VI `i_<CR>`, DO | own file: tried; talk, dissertation, notes, books: not tried |
| TY17 | Press Enter at the end of a list item, then again on the empty item | Overleaf has no counterpart; Kate | APP keymap Enter | own file: tried; talk, dissertation, notes: not tried |
| TY18 | Hold Enter for two seconds | gvim | VI | talk, dissertation, notes, books: tried #270 (closed) |
| TY19 | Insert a blank line below without moving to the line end (Ctrl+Enter) | VS Code list; no local reference | CM `insertBlankLine` | own file: tried; talk, dissertation, notes: not tried |
| TY20 | Split the line at the caret (Ctrl+O on macOS) | gvim | CM `splitLine` | talk: not tried: macOS key |
| TY21 | Tab and Shift+Tab in a list item | Kate | APP keymap Tab, OL | own file: tried; talk, dissertation, notes: not tried |
| TY22 | Tab in plain text | gvim | APP keymap Tab, DO | own file: tried; talk, dissertation, notes: not tried |
| TY23 | Indent and unindent with Ctrl+] and Ctrl+[ | gvim | CM `indentMore`, VB | own file: tried; talk, dissertation, notes: not tried |
| TY24 | Reindent a selection | gvim | `selection-indent` | own file: tried; talk, dissertation, notes: not tried |
| TY25 | Type a bracket, a quote and a dollar sign: the closing character appears; type over it | Kate | APP prefs closing pairs, DO | own file: tried; talk, dissertation, notes: not tried |
| TY26 | Backspace between an empty bracket pair removes both | Kate | CM `deleteBracketPair` | own file: tried; talk, dissertation, notes: not tried |
| TY27 | Type a bracket or a star with text selected: the selection is wrapped | Kate | APP keymap | own file: tried; talk, dissertation, notes: not tried |
| TY28 | Type accented letters, CJK and emoji | gvim | DO UTF-8, IME | own file: tried; talk, notes: not tried |
| TY29 | Compose text with an input method and commit it | mousepad | IME | talk: not tried: no input method is installed on the machine |
| TY30 | Transpose two characters (Ctrl+T on macOS keymap) | gvim | CM `transposeChars` | talk: not tried: macOS key |
| TY31 | Toggle overtype with Insert and type | gvim | VB, VI `i_<Insert>` | own file: tried; talk: not tried |
| TY32 | Type with Caps Lock on, then press shortcuts | gvim | VT keyboard | own file: tried #313 (launcher, closed); talk: not tried |
| TY33 | Type while the previous save is still running | gvim | brief | own file: tried #309 (closed); talk, dissertation, notes, books: not tried |
| TY34 | Pause for ten seconds, then type: the first letters after the pause | gvim | BP | talk, dissertation, notes, books: tried |
| TY35 | Type for several minutes without a stop in one document | gvim | BP | talk, dissertation, notes, books: tried |

## DE. Deleting

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| DE01 | Press Backspace once in a paragraph | gvim | VI `i_<BS>` | talk, dissertation, notes, books: tried |
| DE02 | Hold Backspace for three seconds inside a paragraph | gvim | brief | talk, dissertation, notes, books: tried #270 (closed) |
| DE03 | Hold Backspace across the start of a paragraph into the one above | gvim | DO merge lines | own file: tried; talk, dissertation, notes, books: not tried |
| DE04 | Hold Backspace backwards through inline formulas | gvim | brief, APP render math | talk, dissertation, notes, books: tried #270 (closed) |
| DE05 | Hold Backspace backwards through a displayed formula | gvim | brief, APP render math | own file: tried; talk, dissertation, notes: not tried |
| DE06 | Press Delete once; hold Delete for three seconds | gvim | VI `i_<Del>` | talk, dissertation, notes, books: tried #270 (closed) |
| DE07 | Hold Delete forwards through formulas and into the next paragraph | gvim | DO merge lines | talk, dissertation, notes: tried #270 (closed) |
| DE08 | Delete the word before the caret (Ctrl+Backspace), once and held | gvim | brief, VI `i_CTRL-W` | talk, dissertation, notes, books: tried #270 (closed) |
| DE09 | Delete the word after the caret (Ctrl+Delete), once and held | gvim | CM `deleteGroupForward` | talk, dissertation, notes, books: tried #270 (closed) |
| DE10 | Delete to the line end (Ctrl+K on macOS) | gvim | CM `deleteToLineEnd` | talk: not tried: macOS key |
| DE11 | Delete the whole line (Ctrl+Shift+K), once and held | gvim | CM `deleteLine`, OL | talk, dissertation, notes, books: tried #270 (closed) |
| DE12 | Delete a selection of a few words | gvim | DO | talk, notes: not tried; dissertation, books: tried |
| DE13 | Delete a selection of several hundred lines | gvim | DO | dissertation, books: tried; notes: not tried |
| DE14 | Select all and delete, then undo | gvim | DO, UG | talk, notes: not tried; dissertation, books: tried |
| DE15 | Backspace at the start and Delete at the end of the document: nothing happens | gvim | DO no-op | own file: tried; talk, dissertation, notes, books: not tried |
| DE16 | Backspace at the start of a list item and of a heading | gvim | APP keymap Backspace | own file: tried; talk, dissertation, notes: not tried |
| DE17 | Delete a fence line of a fenced div and type it again | gvim | APP render divs | own file: tried; talk, dissertation, notes: not tried |
| DE18 | Delete one dollar sign of a formula and type it again | gvim | APP render math | own file: tried; talk, dissertation, notes: not tried |

## MV. Moving the caret by keyboard

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| MV01 | Press Left or Right once; hold each for three seconds | gvim | brief, VI | talk, dissertation, notes, books: tried #270 (closed) |
| MV02 | Press Up or Down once; hold each for three seconds | gvim | brief, VI | talk, dissertation, notes, books: tried #270 (closed) |
| MV03 | Hold Down across formulas, figures and tables | gvim | brief, APP render | own file: tried; talk, dissertation, notes: not tried |
| MV04 | Hold Up from the end of the document | gvim | VI | talk, dissertation, notes, books: tried |
| MV05 | Up and Down inside a wrapped paragraph move by screen line and keep the column | gvim | VI `gj`, DO | own file: tried; talk, dissertation, notes, books: not tried |
| MV06 | Move by word (Ctrl+Left, Ctrl+Right), once and held | gvim | VI, DO | talk, dissertation, notes, books: tried #270 (closed) |
| MV07 | Move by syntax node (Ctrl+Alt+Left, Ctrl+Alt+Right) | none | APP keymap | own file: tried; talk, notes: not tried |
| MV08 | Home and End on a wrapped line, pressed once and twice | gvim | VI, VT | talk, dissertation, notes, books: tried |
| MV09 | Page Down and Page Up, pressed once | gvim | VI, MS | talk, dissertation, notes, books: tried #270 (closed) |
| MV10 | Hold Page Down for three seconds; hold Page Up | gvim | brief, MS | talk, dissertation, notes, books: tried #270, #290, #304 (closed) |
| MV11 | Ctrl+Home and Ctrl+End | gvim | VI, OL | talk, dissertation, notes, books: tried |
| MV12 | Ctrl+Home and Ctrl+End pressed in quick turn, five times | gvim | VI | talk, dissertation, notes, books: tried |
| MV13 | Go to a line by number | gvim | `search-go-to-line`, VS, OL | own file: tried #292 (closed); talk, dissertation, notes, books: not tried |
| MV14 | Jump to the matching bracket (Ctrl+Shift+\) | gvim | CM, VI `%` | own file: tried; talk, notes: not tried |
| MV15 | Go back and forward in the history of the pane | gvim | `nav-history-back`, `nav-history-forward`, VI `CTRL-O` | own file: tried #312 (closed); talk, dissertation, notes: not tried |
| MV16 | Go to the next and the previous problem (F8, Shift+F8) | VS Code list; none local | `nav-next-problem`, `nav-previous-problem` | own file: tried; talk, notes: not tried |
| MV17 | Go to a heading from the table of contents | Kate | APP sidebar ToC | own file: tried; talk, dissertation, notes, books: not tried |
| MV18 | Move into a rendered inline formula with Right and out at the other side | none | APP render math | own file: tried; talk, dissertation, notes: not tried |
| MV19 | Move into a rendered block formula with Down and out below | none | APP render math | own file: tried #276 (closed); talk, dissertation, notes: not tried |
| MV20 | Move over a rendered link, citation, cross reference and wikilink | none | APP render | own file: tried #298 (closed); talk, dissertation, notes: not tried |
| MV21 | Arrow keys with a selection: the caret goes to its start or end | gvim (mswin keys) | MK | own file: tried; talk, dissertation, notes, books: not tried |
| MV22 | Move the caret out of view by scrolling, then press an arrow key | gvim | VI, VT | talk, dissertation, notes, books: tried |
| MV23 | Move the caret out of view by scrolling, then type a letter | mousepad | VT | own file: tried; talk, dissertation, notes, books: not tried |

## SE. Selecting

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| SE01 | Shift+Left/Right, once and held for three seconds | gvim | MK, DO | talk, dissertation, notes, books: tried |
| SE02 | Shift+Up/Down, held for three seconds | gvim | MK | talk, dissertation, notes, books: tried |
| SE03 | Shift+Ctrl+Left/Right by word | gvim | MK, DO | talk, dissertation, notes, books: tried |
| SE04 | Shift+Home, Shift+End | gvim | CM | talk, dissertation, notes, books: tried |
| SE05 | Shift+Page Down held | gvim | CM | talk, dissertation, notes, books: tried #270 (closed) |
| SE06 | Shift+Ctrl+Home, Shift+Ctrl+End | gvim | CM | talk, dissertation, notes, books: tried #270 (closed) |
| SE07 | Select all (Ctrl+A) | gvim | `select-all`, UG | talk, dissertation, notes, books: tried |
| SE08 | Double click a word | gvim | brief, MK | talk, dissertation, notes, books: tried |
| SE09 | Triple click a line or paragraph | gvim | brief, MK | talk, dissertation, notes, books: tried |
| SE10 | Double click and drag: extends by whole words | gvim | MK | own file: tried #294 (closed); talk, dissertation, notes, books: not tried |
| SE11 | Click, then Shift+click further down, further up, and beyond a screen | gvim | MK | own file: tried; talk, dissertation, notes, books: not tried |
| SE12 | Drag a selection inside the view | gvim | MK | talk, dissertation, notes, books: tried |
| SE13 | Drag a selection past the bottom edge and hold: the view scrolls | gvim | brief, DO | talk, dissertation, notes, books: tried |
| SE14 | Drag a selection past the top edge and hold | gvim | brief, DO | talk, dissertation, notes, books: tried |
| SE15 | Drag a selection with the pointer outside the window | gvim | brief | own file: tried; talk, dissertation, notes, books: not tried |
| SE16 | Drag a selection across formulas, a figure and a table | gvim | APP render | own file: tried #289 (closed); talk, dissertation, notes: not tried |
| SE17 | Scroll with the wheel while the mouse button is held in a selection | gvim | DO | talk, dissertation, notes, books: tried |
| SE18 | Select line (Alt+L), pressed several times | gvim `V` | `selection-line`, VT | own file: tried; talk, dissertation, notes, books: not tried |
| SE19 | Select the parent syntax (Ctrl+Shift+Space), several times | none | `selection-parent-syntax` | own file: tried; talk, notes: not tried |
| SE20 | Undo and redo a selection (Ctrl+U, Alt+U) | none | `selection-undo`, `selection-redo` | own file: tried; talk: not tried |
| SE21 | Select the next occurrence (Ctrl+D), several times, and type | Kate | `search-select-next`, VB | own file: tried; talk, dissertation, notes, books: not tried |
| SE22 | Select all matches of the search and type | Kate | `search-select-matches`, VB | own file: tried #362 (closed); talk, dissertation, notes, books: not tried |
| SE23 | Add a caret above or below (Ctrl+Alt+Up/Down) and type | gvim block insert | CM `addCursorAbove`, VB | own file: tried; talk, dissertation, notes: not tried |
| SE24 | Add a caret with Ctrl+click and type | Kate | VB | own file: tried; talk, dissertation, notes: not tried |
| SE25 | Rectangular selection with Alt+drag | gvim `CTRL-V` | VB, VI | own file: tried; talk, notes: not tried |
| SE26 | Escape with several carets returns to one | Kate | CM `simplifySelection` | own file: tried; talk: not tried |
| SE27 | Move a line up or down with Alt+Up/Down, once and held | Kate | CM `moveLineUp`, VB | own file: tried; talk, dissertation, notes, books: not tried |
| SE28 | Copy a line up or down with Alt+Shift+Up/Down | Kate | CM `copyLineUp`, VB | own file: tried; talk, dissertation, notes: not tried |
| SE29 | Click elsewhere removes a selection | gvim | MK | talk, dissertation, notes, books: tried |
| SE30 | Click on a selection without a drag | mousepad | MK | own file: tried; talk, dissertation, notes, books: not tried |
| SE31 | The word and character counts follow a selection | mousepad | APP status bar | own file: tried; talk, dissertation, notes, books: not tried |

## SC. Scrolling

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| SC01 | Turn the wheel one notch | gvim | VI, MS | talk, dissertation, notes, books: tried |
| SC02 | Turn the wheel at an ordinary reading pace for ten seconds | gvim | BP scrolling framerate | talk, dissertation, notes, books: tried #290 (closed) |
| SC03 | Flick the wheel hard down, several flicks in a row | gvim | brief, a report of the author | talk, dissertation, notes, books: tried #290 (closed) |
| SC04 | Flick the wheel hard down, then up at once | gvim | brief, a report of the author | talk, dissertation, notes, books: tried #290 (closed) |
| SC05 | Scroll from the top to the end of the document in one go | gvim | BP | talk, dissertation, notes, books: tried #290 (closed) |
| SC06 | Scroll quickly through a part that is all formulas | gvim | a report of the author, BP | talk, dissertation, notes: tried #290 (closed) |
| SC07 | Scroll quickly through a part with TikZ figures and images | gvim | BR inline editor | talk: not tried; dissertation, notes: tried #290, #321 (closed) |
| SC08 | Scroll quickly through a part with tables | gvim | BP | own file: tried; talk, dissertation, notes: not tried |
| SC09 | The same quick scrolls in the raw view | gvim | a report of the author | talk, dissertation, notes, books: tried |
| SC10 | Scroll again through a part that was shown before | gvim | BP | talk, dissertation, notes, books: tried #290 (closed) |
| SC11 | Scroll by touch pad in small steps (smooth events) | mousepad | MS | talk, dissertation, notes, books: not tried: the test's pointer sends whole notches, no touch pad events |
| SC12 | Drag the scroll bar thumb slowly | gvim | EC, KA | talk, dissertation, notes, books: tried #290 (closed) |
| SC13 | Drag the scroll bar thumb quickly to the end and back | gvim | brief, KA | talk, dissertation, notes, books: tried #290 (closed) |
| SC14 | Click in the trough of the scroll bar | gvim | EC | talk, dissertation, notes, books: tried |
| SC15 | Middle click in the trough of the scroll bar | gvim | EC | talk, dissertation, notes, books: tried #290 (closed) |
| SC16 | Press the scroll bar, then type | gvim | EC, trial | talk, dissertation, notes, books: tried #274 (closed) |
| SC17 | Scroll by line without moving the caret (Ctrl+Up/Down) | gvim `CTRL-E` | VT line scrolling, TX | talk, dissertation, notes, books: tried |
| SC18 | Shift+wheel: scroll sideways over a wide formula or table | gvim | VI | own file: tried #352 (closed); talk, dissertation, notes: not tried |
| SC19 | Scroll inside a wide code block, table or formula | none | APP render | own file: tried #352 (closed); talk, dissertation, notes: not tried |
| SC20 | The wheel over a popup, tooltip or side panel scrolls that, not the text | Kate | MS | own file: tried #295 (closed); talk, dissertation, notes: not tried |
| SC21 | Scroll, stop, and read: the text under the eye stays where it is while drawings appear | gvim | trial | talk, dissertation, notes, books: tried #289 (closed) |
| SC22 | Scroll while a key is held down | gvim | brief | talk, dissertation, notes, books: tried |
| SC23 | Scroll straight after opening a document | gvim | brief | talk, dissertation, notes, books: tried |
| SC24 | Scroll with the caret inside a formula that shows its source | gvim | APP render math | talk, dissertation, notes: tried |
| SC25 | Scroll in the PDF, the image and the comparison view | Gummi | APP viewers | own file: tried #350 (closed); talk: not tried |
| SC26 | Zoom in and out with Ctrl+wheel | mousepad | VB, APP menu View | own file: tried; talk, dissertation, notes, books: not tried |

## CK. Clicking in the text

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| CK01 | Click in a paragraph: the caret lands at the letter under the pointer | gvim | MK | talk, dissertation, notes, books: tried #276 (closed) |
| CK02 | Click in five different paragraphs quickly one after another | gvim | a report of the author | talk, dissertation, notes, books: tried |
| CK03 | Click right of the end of a line and below the last line | gvim | MK | own file: tried; talk, dissertation, notes, books: not tried |
| CK04 | Click in the left margin or gutter | gvim | VB | own file: tried; talk, dissertation, notes, books: not tried |
| CK05 | Click on a rendered inline formula | none (Overleaf's visual editor is not available here) | APP render math | own file: tried #276 (closed); talk, dissertation, notes: not tried |
| CK06 | Click on a rendered displayed formula | none | APP render math | own file: tried #276 (closed); talk, dissertation, notes: not tried |
| CK07 | Click beside, above and under a displayed formula | none | APP render math | own file: tried; talk, dissertation, notes: not tried |
| CK08 | Click on a rendered figure | none | APP render TikZ | own file: tried #276 (closed); talk, dissertation, notes: not tried |
| CK09 | Click on a rendered image | none | APP render images | own file: tried; talk, dissertation, notes: not tried |
| CK10 | Click into a table cell | LibreOffice Writer | APP table editor | own file: tried; talk, dissertation, notes: not tried |
| CK11 | Click on a link, citation, cross reference, wikilink and URL, with and without Ctrl | Kate for URLs | APP render links | own file: tried #306 (closed); talk, dissertation, notes: not tried |
| CK12 | Click on a footnote mark | none | APP render footnotes | own file: tried; talk, dissertation, notes: not tried |
| CK13 | Click on a task check box | none | APP render tasks | own file: tried; talk, dissertation, notes: not tried |
| CK14 | Click on a fenced div title and on its fold mark | none | APP render divs | own file: tried; talk, dissertation, notes: not tried |
| CK15 | Click on a heading mark | none | APP render headings | own file: tried; talk, dissertation, notes: not tried |
| CK16 | Click on the front matter card and on its fields | none | APP render YAML | own file: tried #324 (closed); talk, dissertation, notes: not tried |
| CK17 | Shift+click on a rendered formula, figure or citation | none | APP e2e shift-click-widgets | own file: tried; talk, dissertation, notes: not tried |
| CK18 | Right click in text, on a formula, a link, an image, a citation, a table, a marked word | Kate | APP context menus | own file: tried #299, #326 (closed); talk, dissertation, notes: not tried |
| CK19 | Press Escape or click elsewhere to close a context menu, then type | Kate | MS | own file: tried #299 (closed); talk, dissertation, notes: not tried |
| CK20 | Hover a citation, reference, footnote, link, wikilink and formula | none | APP tooltips | own file: tried; talk, dissertation, notes: not tried |
| CK21 | Move the pointer over many links quickly | none | APP tooltips | own file: tried; talk, dissertation, notes: not tried |
| CK22 | Middle click in the text pastes the primary selection on Linux | gvim | ME | own file: tried; talk, dissertation, notes: not tried |

## VW. Raw and rendered view

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| VW01 | Switch from the rendered view to the raw view | none | APP status bar Raw/Preview | talk, dissertation, notes, books: tried |
| VW02 | Switch back | none | APP status bar Raw/Preview | talk, dissertation, notes, books: tried #282 (closed) |
| VW03 | Switch five times quickly | none | brief | talk, notes, books: not tried; dissertation: tried |
| VW04 | The place in the text stays on the same line after a switch | none | APP | talk, notes, books: not tried; dissertation: tried |
| VW05 | Type at once after a switch | gvim | brief | talk, notes, books: not tried; dissertation: tried |
| VW06 | Scroll at once after a switch | gvim | brief | talk, notes, books: not tried; dissertation: tried |
| VW07 | Switch with a selection, with an open search, with folded sections | none | APP | own file: tried; talk, dissertation, notes: not tried |
| VW08 | Undo across a switch | none | APP | own file: tried; talk, dissertation, notes: not tried |
| VW09 | The source under the caret shows when it enters an element and hides when it leaves | none | APP prefs show syntax | own file: tried; talk, dissertation, notes: not tried |
| VW10 | Lines do not jump up or down when an element shows its source | none | trial | own file: tried #289 (closed); talk, dissertation, notes: not tried |

## RE. Editing in and beside rendered elements

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| RE01 | Type a new inline formula from an empty line to the closing dollar | gvim | APP render math | own file: tried; talk, dissertation, notes: not tried |
| RE02 | Type a new displayed formula, `$$` and `\[` | gvim | APP render math | own file: tried #293 (closed); talk, dissertation, notes: not tried |
| RE03 | Edit one letter inside an inline formula | gvim | brief | own file: tried; talk, dissertation, notes: not tried |
| RE04 | Edit one letter inside a displayed formula of many lines | gvim | brief | own file: tried; talk, dissertation, notes: not tried |
| RE05 | Type directly before and directly after an inline formula | gvim | brief | own file: tried; talk, dissertation, notes: not tried |
| RE06 | Type on the line directly above and directly under a displayed formula | gvim | brief | own file: tried; talk, dissertation, notes: not tried |
| RE07 | Break a formula (unclosed brace) and repair it | Gummi | APP render math | own file: tried; talk, dissertation, notes: not tried |
| RE08 | Use a macro of the author's macro files in a formula | latexmk | APP macros | own file: tried; talk, dissertation, notes: not tried |
| RE09 | Define a macro in the document and use it | latexmk | APP macros | own file: tried; talk, dissertation, notes: not tried |
| RE10 | The rendered formula against the typeset one | latexmk, Gummi | brief | own file, talk: tried; dissertation, notes: not tried |
| RE11 | From the last letter of a formula to its new drawing | Gummi preview | brief | talk, dissertation, notes: tried |
| RE12 | Edit one coordinate in a TikZ picture: until the new drawing | Gummi, latexmk | brief, APP TikZ | own file, dissertation: tried #320, #321, #322 (closed); talk, notes: not tried |
| RE13 | Type outside a TikZ picture: the picture is not drawn again | none | a report of the author | own file: tried; talk, dissertation, notes: not tried |
| RE14 | Type directly above and directly under a figure | gvim | brief | own file: tried; talk, dissertation, notes: not tried |
| RE15 | A TikZ picture with an error: message, and the text stays editable | Gummi | APP TikZ | own file: tried; talk, dissertation, notes: not tried |
| RE16 | An `\input` figure and its file changed outside | latexmk | APP TikZ | own file: tried #344 (closed); talk, dissertation: not tried |
| RE17 | Open the visual TikZ editor on a figure, change it, return | none | APP TikZ | talk: not tried: the external TikZ editor is not installed |
| RE18 | Render a picture for the first time and again after a restart | latexmk | APP TikZ | own file: tried; talk, dissertation, notes: not tried |
| RE19 | Copy an equation as code | none | APP context equation | own file: tried; talk, dissertation, notes: not tried |
| RE20 | Type inside a code block, change its language | Kate | APP render code | own file: tried; talk, notes: not tried |
| RE21 | Type inside a theorem div; change its title | gvim | APP render divs | own file: tried; talk, dissertation, notes: not tried |
| RE22 | Edit a field of the front matter card | gvim | APP render YAML | own file: tried #324 (closed); talk, dissertation, notes: not tried |
| RE23 | Type a footnote and its text | gvim | `md-insert-footnote` | own file: tried; talk, dissertation, notes: not tried |
| RE24 | Rename a heading by typing in it: the table of contents follows | Kate | APP sidebar ToC | own file: tried; talk, dissertation, notes: not tried |
| RE25 | Make and tick a task list | none | `md-task-list` | own file: tried; talk, notes: not tried |
| RE26 | Add an image by typing its path | none | APP render images | own file: tried; talk, notes: not tried |
| RE27 | Resize or restrict images (width and height settings) | none | APP prefs image size | own file: tried; talk: not tried |
| RE28 | Horizontal rules, emphasis, strong, strike, highlight, super- and subscript as typed | pandoc HTML output | APP render | own file: tried #365 (open); talk, dissertation, notes: not tried |
| RE29 | Raw HTML, raw LaTeX blocks and comments as typed | pandoc, latexmk | APP render | own file: tried #319 (closed); talk, dissertation, notes: not tried |

## CB. Clipboard, drag and drop

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| CB01 | Copy, cut and paste a word | gvim | `copy`, `cut`, `paste`, ME, UG | own file: tried; talk, dissertation, notes, books: not tried |
| CB02 | Copy, cut and paste by menu and by context menu | mousepad | ME, EC | own file: tried; talk: not tried |
| CB03 | Cut and copy with nothing selected (whole line) | Kate | DO | own file: tried; talk, dissertation, notes: not tried |
| CB04 | Paste ten lines | gvim | ME | talk, dissertation, notes, books: tried |
| CB05 | Paste a block of 500 lines | gvim | brief | own file: tried; talk, dissertation, notes, books: not tried |
| CB06 | Paste a block of 5,000 lines with formulas | gvim | brief | own file: tried; talk, dissertation, notes, books: not tried |
| CB07 | Paste the same text ten times quickly | gvim | ME | own file: tried; talk, dissertation, notes, books: not tried |
| CB08 | Paste over a selection | gvim | ME, DO | own file: tried; talk, dissertation, notes, books: not tried |
| CB09 | Paste rich text from a web page | LibreOffice Writer | APP paste handler | own file: tried; talk, notes: not tried |
| CB10 | Paste as plain text (Ctrl+Shift+V) | LibreOffice Writer | `edit-paste-as-plain` | own file: tried; talk, notes: not tried |
| CB11 | Paste text copied from a PDF | gvim | ME | own file: tried; talk, notes: not tried |
| CB12 | Paste a table from a spreadsheet | LibreOffice Writer | APP paste handler | own file: tried #364 (open); talk, notes: not tried |
| CB13 | Paste an image: the dialog, name and folder | LibreOffice Writer | APP paste image | own file: tried; talk: not tried |
| CB14 | Paste a URL over a selected word | none | APP paste handler | own file: tried; talk, notes: not tried |
| CB15 | Copy as HTML: a phrase, a list, a cell, a theorem, the whole document | pandoc | `edit-copy-as-html` | own file: tried #335, #354 (closed); talk, notes: not tried |
| CB16 | Copy across a formula, a figure and a table, paste in another program | gvim | ME | own file: tried; talk, dissertation, notes: not tried |
| CB17 | Copy in the app, close the app, paste elsewhere | gvim | ME | own file: tried; talk: not tried |
| CB18 | Drag a selection to another place in the text | mousepad | ME | own file: tried; talk, dissertation, notes: not tried |
| CB19 | Drag a file from the file manager into the text | Kate | BR | own file: tried; talk: not tried |
| CB20 | Drag an image into the text | LibreOffice Writer | BR, APP drop handler | own file: tried; talk: not tried |
| CB21 | Drag a document of the workspace into the text: a wikilink | none | APP e2e | own file: tried; talk, notes: not tried |
| CB22 | Drag a file from the desktop into the workspace tree | Kate | VS, BR | own file: tried; talk: not tried |

## UN. Undo and redo

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| UN01 | Type a sentence, undo step by step, redo step by step | gvim | `undo`, `redo`, ME, UG | own file: tried #279 (closed); talk, dissertation, notes, books: not tried |
| UN02 | Hold Ctrl+Z for three seconds, then hold Ctrl+Shift+Z | gvim | brief | own file: tried; talk, dissertation, notes, books: not tried |
| UN03 | What one undo takes back after a sentence, a paste, a deletion | gvim, mousepad | ME | own file: tried #279 (closed); talk, dissertation, notes, books: not tried |
| UN04 | Undo a change that is out of view: where the view goes | gvim | trial | own file: tried; talk, dissertation, notes, books: not tried |
| UN05 | Undo a large paste and a large deletion | gvim | ME | own file: tried; talk, dissertation, notes, books: not tried |
| UN06 | Undo a replace all | gvim | ME, MF | talk, dissertation, notes, books: tried #363 (closed) |
| UN07 | Undo after a save, after a format, after a rename of a reference | gvim | ME | own file: tried; talk, dissertation, notes: not tried |
| UN08 | Type after an undo: the redo steps are gone | gvim | DO | own file: tried; talk: not tried |
| UN09 | Undo back to the saved text: the change mark goes | gvim | EC, UG | own file: tried; talk, dissertation, notes, books: not tried |
| UN10 | Undo after switching to another tab and back | gvim | APP | own file: tried; talk, dissertation, notes: not tried |
| UN11 | Undo after closing and reopening a document | gvim (undofile) | APP | own file: tried; talk, dissertation, notes: not tried |

## FR. Find and replace in the document

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| FR01 | Open the search, type a word, press Enter | gvim | `search-find`, MF | own file: tried #284 (closed); talk, dissertation, notes, books: not tried |
| FR02 | Matches appear while the word is typed | gvim incsearch | MF | own file: tried; talk, dissertation, notes, books: not tried |
| FR03 | Next and previous match, once and held | gvim | `search-find-next`, `search-find-previous`, MF | own file: tried #284 (closed); talk, dissertation, notes, books: not tried |
| FR04 | A word with hundreds of matches | gvim | MF | own file: tried; dissertation, notes, books: not tried |
| FR05 | A word with no match | gvim | MF | own file: tried #284 (closed); talk, dissertation, notes, books: not tried |
| FR06 | The search wraps at the end and at the start | gvim | MF | own file: tried; talk, dissertation, notes, books: not tried |
| FR07 | Case, whole word and regular expression options | Kate | MF, VT | own file: tried; talk, dissertation, notes: not tried |
| FR08 | Search for a formula source, a tab, a line break | gvim | MF | own file: tried; talk, dissertation, notes: not tried |
| FR09 | A match inside a rendered formula, a fold or a figure | none | APP render | own file: tried; talk, dissertation, notes: not tried |
| FR10 | Search for the selected text | Kate | VB | own file: tried; talk, dissertation, notes, books: not tried |
| FR11 | Replace one match, then the next | gvim | `search-replace`, MF | own file: tried; talk, dissertation, notes, books: not tried |
| FR12 | Replace all, few matches | gvim | MF, brief | own file: tried; talk, dissertation, notes, books: not tried |
| FR13 | Replace all, hundreds of matches | gvim | MF, brief | dissertation, notes, books: tried #363 (closed) |
| FR14 | Replace with nothing and with the same word | gvim | MF | own file: tried; talk: not tried |
| FR15 | Replace with groups of a regular expression | gvim | UG | own file: tried; talk: not tried |
| FR16 | Type in the document while the search panel is open | Kate | MF | own file: tried #362 (closed); talk, dissertation, notes, books: not tried |
| FR17 | Close the search with Escape: where the caret is | gvim | MF | own file: tried; talk, dissertation, notes, books: not tried |
| FR18 | Go to line: a number past the end, a letter, a relative number | gvim | DO | own file: tried; talk: not tried |

## FM. Formatting and transformations

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| FM01 | Bold and italic on a selection, on a word under the caret, with nothing selected; again to remove | LibreOffice Writer | `md-bold`, `md-italic`, OL | own file: tried #305 (closed); talk, dissertation, notes: not tried |
| FM02 | Code, strikethrough, bullet list, numbered list, block quote from the Format menu | LibreOffice Writer | APP menu Format | own file: tried; talk, dissertation, notes: not tried |
| FM03 | Highlight a selection | LibreOffice Writer | `md-highlight` | own file: tried #365 (open); talk, notes: not tried |
| FM04 | Insert a link on a selection and with a URL in the clipboard | LibreOffice Writer | `md-insert-link` | own file: tried; talk, notes: not tried |
| FM05 | Insert an image | LibreOffice Writer | `md-insert-image` | own file: tried; talk: not tried |
| FM06 | Insert a comment | none | `md-comment` | own file: tried; talk: not tried |
| FM07 | Toggle line comment and block comment | Kate | `edit-toggle-comment`, `edit-toggle-block-comment`, OL | own file: tried; talk: not tried |
| FM08 | Format the document by command | none | `md-format-document`, VS format | own file, dissertation: tried #338 (closed); talk, notes, books: not tried |
| FM09 | Format the document, then undo | none | `md-format-document` | own file: tried; talk, dissertation, notes: not tried |
| FM10 | Format on save | none | APP prefs General | own file: tried #338 (closed); talk, dissertation, notes, books: not tried |
| FM11 | Zap gremlins | none | `tr-zap-gremlins` | own file: tried; talk: not tried |
| FM12 | Strip duplicate spaces | gvim `:s` | `tr-strip-duplicate-spaces` | own file: tried; talk, notes: not tried |
| FM13 | Sentence case and title case | Kate | `tr-sentence-case`, `tr-title-case`, OL case | own file: tried #300 (closed); talk: not tried |
| FM14 | Italics to quotes and quotes to italics | none | `tr-italics-to-quotes`, `tr-quotes-to-italics` | own file: tried; talk: not tried |
| FM15 | Remove excess line breaks | gvim `J` | `tr-remove-line-breaks` | own file: tried; talk, notes: not tried |
| FM16 | Straighten quotes and convert to Magic Quotes | none | `tr-straighten-quotes`, `tr-quotes-to-magic` | own file: tried; talk: not tried |
| FM17 | Ensure double quotes; double to single; single to double | none | `tr-ensure-double-quotes`, `tr-double-quotes-to-single`, `tr-single-quotes-to-double` | own file: tried; talk: not tried |
| FM18 | Em dash: add and remove spaces | none | `tr-emdash-add-spaces`, `tr-emdash-remove-spaces` | own file: tried; talk: not tried |
| FM19 | A transformation on the whole of a long document | gvim | APP context Transform | dissertation, books: tried; notes: not tried |
| FM20 | Toggle the Tab key focus mode | VS Code list | `misc-toggle-tab-focus`, VS accessibility | own file: tried; talk: not tried |
| FM21 | Insert the current file's ID; copy the ID | none | `generate-id`, `copy-id` | own file: tried; talk: not tried |

## CO. Completion, snippets, QuickTeX

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| CO01 | A completion list opens while typing: how often, and what Enter, Tab and Escape do | Kate, Gummi | `autocomplete-accept`, trial | own file: tried #296 (closed); talk, dissertation, notes: not tried |
| CO02 | Ask for completion with Ctrl+Space | Kate | `autocomplete-invoke`, OL | own file: tried; talk, dissertation, notes: not tried |
| CO03 | Move in the list with arrows and Page Down; scroll it; click an entry | Kate | CM | own file: tried; talk, dissertation, notes: not tried |
| CO04 | Keep typing through an open list without accepting | Kate | VS intellisense | own file: tried; talk, dissertation, notes, books: not tried |
| CO05 | Complete a citation key after `@` and inside brackets | Gummi, Kate | APP autocomplete citations, OL | own file: tried #323 (closed); talk, dissertation, notes: not tried |
| CO06 | Complete a cross reference label | none | APP autocomplete references | own file: tried; talk, dissertation, notes: not tried |
| CO07 | Complete a file after `[[` | none | APP autocomplete files | own file: tried; talk, dissertation, notes: not tried |
| CO08 | Complete a heading, a tag, an emoji, a code language, a phrase | none | APP autocomplete | own file: tried #327 (closed); talk, notes: not tried |
| CO09 | Complete a TeX command inside a formula | Gummi | APP autocomplete tex | own file: tried #329 (closed); talk, dissertation, notes: not tried |
| CO10 | Expand a snippet and go through its fields with Tab | none | APP snippets, CM | own file: tried #328 (closed); talk, dissertation, notes: not tried |
| CO11 | Expand a QuickTeX keyword in text and inside a formula, then Space | gvim with QuickTeX | APP QuickTeX | talk, dissertation, notes: not tried: the QuickTeX plugin of the author's Neovim is not on the machine |
| CO12 | Type a whole paragraph of mathematics with QuickTeX at full speed | gvim with QuickTeX | APP QuickTeX | talk, dissertation, notes: not tried: the QuickTeX plugin of the author's Neovim is not on the machine |
| CO13 | Autocorrect replacement while typing; undo it with Backspace | LibreOffice Writer | APP prefs autocorrect | own file: tried #318 (closed); talk: not tried |
| CO14 | Magic Quotes while typing, in text and in a formula | LibreOffice Writer | APP prefs Magic Quotes, status bar | own file: tried; talk: not tried |
| CO15 | Add a word to the prose completion dictionary | none | APP context default | own file: tried; talk: not tried |

## TB. Tables

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| TB01 | Click into a cell and type | LibreOffice Writer | APP table editor | own file: tried #291, #292 (closed); talk, dissertation, notes: not tried |
| TB02 | Type in a cell that holds a formula | LibreOffice Writer | APP table editor | own file: tried #330 (closed); talk, dissertation, notes: not tried |
| TB03 | Tab and Shift+Tab through cells; Tab in the last cell | LibreOffice Writer | APP keymap table | own file: tried #278 (closed); talk, dissertation, notes: not tried |
| TB04 | Enter, arrows, Home and End in a cell and across its border | LibreOffice Writer | APP keymap table | own file: tried #292 (closed); talk, dissertation, notes: not tried |
| TB05 | Insert a table from the menu | LibreOffice Writer | APP menu Insert Table | own file: tried; talk: not tried |
| TB06 | Insert a row above or below, a column left or right | LibreOffice Writer | `table-add-row-before`, `table-add-row-after`, `table-add-col-before`, `table-add-col-after` | own file: tried #331 (closed); talk: not tried |
| TB07 | Move a row or a column | LibreOffice Writer | `table-swap-prev-row`, `table-swap-next-row`, `table-swap-prev-col`, `table-swap-next-col` | own file: tried #331 (closed); talk: not tried |
| TB08 | Align a column left, center, right | LibreOffice Writer | `table-align-col-left`, `table-align-col-center`, `table-align-col-right` | own file: tried #331 (closed); talk: not tried |
| TB09 | Align the source of the table | none | `table-align` | own file: tried; talk: not tried |
| TB10 | Clear and delete a row, a column, the table | LibreOffice Writer | APP context table | own file: tried #331 (closed); talk: not tried |
| TB11 | Sort by a column | LibreOffice Writer | APP context table | own file: tried; talk: not tried |
| TB12 | Select several cells by dragging and by Shift+arrows; copy; paste | LibreOffice Writer | APP table editor | own file: tried; talk: not tried |
| TB13 | Type a pipe table by hand in the rendered view | gvim | APP table editor | own file: tried #291 (closed); talk, notes: not tried |
| TB14 | Edit a wide table and one of a hundred rows | LibreOffice Writer | APP table editor | own file: tried; talk, notes: not tried |
| TB15 | Undo inside a table | LibreOffice Writer | APP table editor | own file: tried #307 (closed); talk: not tried |
| TB16 | Grid tables and tables with captions | pandoc | APP render tables | own file: tried; talk, dissertation, notes: not tried |

## RF. Citations, references, links

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| RF01 | Follow the link at the caret (F12) and by Ctrl+click | none | `nav-follow-link` | own file: tried; talk, dissertation, notes: not tried |
| RF02 | Follow a link, then go back to the place left | gvim tags | `nav-history-back` | own file: tried #312 (closed); talk, dissertation, notes: not tried |
| RF03 | Hover a citation with a known and with an unknown key | none | APP tooltips | own file: tried; talk, dissertation, notes: not tried |
| RF04 | Open the PDF of a citation | none | APP context citation | own file: tried #367 (open); talk: not tried |
| RF05 | A document without a bibliography; a bibliography changed outside | none | APP citations | own file: tried; talk, dissertation, notes: not tried |
| RF06 | Create a reference label | none | APP context reference | own file: tried #342 (closed); talk, notes: not tried |
| RF07 | Rename a label: preview, apply, undo | none | APP references | own file: tried #339, #340 (closed); talk, notes: not tried |
| RF08 | Follow a wikilink to an existing and to a missing document | none | APP wikilinks | own file: tried; talk, notes: not tried |
| RF09 | Rename a document that others link to | none | APP link update | own file: tried; talk: not tried |
| RF10 | Find a reference (reference search in the launcher) | none | APP launcher | own file: tried #317, #323 (closed); talk, dissertation, notes: not tried |
| RF11 | Equation, theorem, figure, table, section and list reference as shown and as exported | latexmk | APP references | own file, talk: tried #302, #333 (closed); dissertation, notes: not tried |
| RF12 | Remove a link; copy a link; copy an image; open an image | LibreOffice Writer | APP context link and image | own file: tried; talk: not tried |

## FO. Folding

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| FO01 | Fold and unfold at the caret and by the gutter | Kate | `folding-fold-at-cursor`, `folding-unfold-at-cursor`, VS | own file: tried; talk, dissertation, notes, books: not tried |
| FO02 | Fold all and unfold all | Kate | `folding-fold-all`, `folding-unfold-all` | own file: tried #301 (launcher, closed); talk, dissertation, notes, books: not tried |
| FO03 | Move, type, scroll and search with folds closed | Kate | VB | own file: tried; talk, dissertation, notes, books: not tried |
| FO04 | Folds after a tab switch and after a reopen | Kate | APP | own file: tried; talk, dissertation, notes: not tried |

## TP. Tabs and panes

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| TP01 | Open five documents, one after another | gvim tabs | BP opening files | own file: tried; talk, dissertation, notes, books: not tried |
| TP02 | Switch to the next and previous tab, once | gvim tabs | `next-tab`, `previous-tab`, MS | own file: tried; talk, dissertation, notes, books: not tried |
| TP03 | Hold Ctrl+Tab for three seconds | gvim tabs | brief | own file: tried; talk, dissertation, notes, books: not tried |
| TP04 | Click ten tabs quickly | Kate | brief | own file: tried #297 (closed); talk, dissertation, notes, books: not tried |
| TP05 | Type at once after a tab switch | gvim tabs | MS focus | own file: tried #297 (closed); talk, dissertation, notes, books: not tried |
| TP06 | Place, selection and folds are kept across a tab switch | gvim tabs | APP e2e tab-return-state | own file: tried #282 (closed); talk, dissertation, notes, books: not tried |
| TP07 | Close a tab, with and without unsaved text | Kate | `close-tab`, VS data loss | own file: tried #285 (closed); talk, dissertation, notes: not tried |
| TP08 | Close with the middle button and the cross | Kate | APP tabs | own file: tried; talk: not tried |
| TP09 | Close all, close others | Kate | APP tabs, BR | own file: tried; talk: not tried |
| TP10 | Reopen the closed tab: text and place | Kate | `reopen-closed-tab` | own file: tried #282 (closed); talk, dissertation, notes: not tried |
| TP11 | Move a tab by dragging; pin a tab | Kate | APP tabs, BR | own file: tried; talk: not tried |
| TP12 | More tabs than the bar can hold | Kate | APP tabs | own file: tried; talk: not tried |
| TP13 | Split the view to the right and below; close a pane | gvim splits | APP tabs, BR | own file: tried #282 (closed); talk, dissertation, notes: not tried |
| TP14 | Drag the border between panes, slowly and quickly | gvim splits | brief, BR | talk: tried; dissertation, notes, books: not tried |
| TP15 | Drag a tab to another pane | Kate | BR | own file: tried; talk: not tried |
| TP16 | The same document in two panes: type in one, watch the other | gvim splits | BR | own file: tried; talk, dissertation, notes, books: not tried |
| TP17 | Scroll one pane while the other stays | gvim splits | BR | own file: tried; talk, dissertation, notes, books: not tried |
| TP18 | Tab context menu: copy path, copy ID, reveal, move | Kate | APP tabs | own file: tried; talk: not tried |
| TP19 | Focus after closing a tab, a pane, a dialog, a menu | Kate | MS | own file: tried #274, #337, #342 (closed); talk, dissertation, notes: not tried |

## WI. Window, zoom, display

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| WI01 | Resize the window by dragging its corner, slowly and quickly | gvim | brief, BR | own file: tried; talk, dissertation, notes, books: not tried |
| WI02 | Maximize and restore | gvim | VB | own file: tried; talk, dissertation, notes, books: not tried |
| WI03 | A narrow window and a very wide window | gvim | BR | own file: tried; talk, dissertation, notes: not tried |
| WI04 | Full screen and back | gvim | `toggle-fullscreen` | own file: tried; talk, dissertation, notes: not tried |
| WI05 | Minimize and bring back | gvim | `minimize-window` | own file: tried; talk: not tried |
| WI06 | Zoom in, zoom out, reset, once and held | gvim font size | `zoom-in`, `zoom-out`, `reset-zoom`, BR font size | own file: tried #359 (closed); talk, dissertation, notes, books: not tried |
| WI07 | Switch to another program and back, then type | gvim | MS | own file: tried; talk, dissertation, notes, books: not tried |
| WI08 | Another window covers the app and goes away | gvim | a report of the author | own file: tried; talk, dissertation, notes, books: not tried |
| WI09 | Show and hide the sidebar | Kate | `toggle-navigation-sidebar` | own file: tried; talk, dissertation, notes, books: not tried |
| WI10 | Drag the border of the sidebar | Kate | BR | own file: tried; talk, dissertation, notes, books: not tried |
| WI11 | Distraction-free mode: in, type, scroll, out | FocusWriter | `toggle-distraction-free` | own file: tried; talk, dissertation, notes: not tried |
| WI12 | Typewriter mode: type, move, scroll | gvim scrolloff=999 | `toggle-typewriter-mode` | own file: tried; talk, dissertation, notes, books: not tried |
| WI13 | Dark mode and back, with a long document open | Kate | `toggle-theme` | own file: tried; talk, dissertation, notes, books: not tried |
| WI14 | File information panel | none | `toggle-file-meta` | own file: tried; talk: not tried |
| WI15 | A new window; the same document in both; type in one | gvim | `new-window` | own file: tried; talk, dissertation, notes: not tried |
| WI16 | Close the window with unsaved text | gvim | `close-window`, VS data loss | own file: tried; talk: not tried |
| WI17 | Reload the window | none | `reload-window` | own file: tried; talk: not tried |
| WI18 | Developer tools and logs open and close | none | `toggle-devtools`, `open-logs` | own file: tried; talk: not tried |
| WI19 | A second screen with another scale factor | gvim | VB | talk: not tried: one screen only |
| WI20 | Hide the app (macOS) | none | `hide`, `hide-others` | talk: not tried: macOS only |

## FI. Files

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| FI01 | New Markdown, TeX, YAML and JSON file | gvim | `new-file`, APP menu File | own file: tried #358 (closed); talk: not tried |
| FI02 | New folder | Kate | APP menu File | own file: tried #366 (open); talk: not tried |
| FI03 | Open a file by dialog, from the command line and from a file manager | gvim | `open-file`, UG | own file: tried; talk, dissertation, notes, books: not tried |
| FI04 | From the open command to readable text; to text that takes a letter; to finished drawings | gvim, Gummi | BP opening files | own file, books: tried; talk, dissertation, notes: not tried |
| FI05 | Type before the document has finished loading | gvim | brief | talk, dissertation, notes: not tried; books: tried |
| FI06 | Open a recent file; clear the recent files | Kate | APP menu File | own file: tried; talk: not tried |
| FI07 | Open a file by the launcher (Go to file) | Kate quick open | `open-file-launcher`, VS quick open | own file, talk: tried #310, #316, #332 (closed) |
| FI08 | Previous and next file | gvim | APP menu File | own file: tried #312 (closed); talk: not tried |
| FI09 | Open a workspace, close a workspace, two workspaces at once | Kate | `open-workspace`, VS multi root | own file: tried; talk: not tried |
| FI10 | Save | gvim | `save-file` | own file: tried #308 (closed); talk, dissertation, notes, books: not tried |
| FI11 | Hold Ctrl+S, or press it after every word | gvim | brief | own file: tried; talk, dissertation, notes, books: not tried |
| FI12 | Save all; save all and close | Kate | APP menu Window | own file: tried; talk: not tried |
| FI13 | Type during and straight after a save | gvim | APP e2e save-after-typing | talk, dissertation, notes, books: tried |
| FI14 | The saved bytes equal the text shown: line ends, last line, encoding | gvim | BR encoding, DO | own file: tried #308 (closed); talk, dissertation, notes, books: not tried |
| FI15 | A file with CRLF line ends, a byte order mark, tabs, no final newline | gvim | BR encoding | own file: tried; talk: not tried |
| FI16 | Autosave | Kate | APP prefs autosave, VB | own file: tried; talk, dissertation, notes: not tried |
| FI17 | Rename a file in the app: tree, title bar and menu | Kate | `rename-file`, BR | own file: tried #283 (closed); talk, notes: not tried |
| FI18 | Duplicate a file | Kate | APP context file | own file: tried; talk: not tried |
| FI19 | Delete a file: question, trash | Kate | `delete-file`, VS, BR | own file: tried; talk: not tried |
| FI20 | Move a file to another folder by dragging | Kate | VS, BR | own file: tried #334 (closed); talk: not tried |
| FI21 | Copy path, copy filename, reveal in the file browser | Kate | APP context file | own file: tried; talk: not tried |
| FI22 | Properties of a file and a folder | Kate | APP context | own file: tried; talk: not tried |
| FI23 | Hide and unhide a file or folder; edit the file filters | Kate | APP context ignore | own file: tried; talk: not tried |
| FI24 | Import files | pandoc | APP menu File | own file: tried #351 (closed); talk: not tried |
| FI25 | Add a file to a Quarto book | none | APP context file | own file: tried; talk: not tried |
| FI26 | A read-only file; a full disk; a file without permission | gvim | UG, APP | own file: tried; talk: not tried |
| FI27 | Open a 2 MB file twice in turn | gvim | BP | books: tried |
| FI28 | Open an image, a PDF, a file of an unknown kind | Kate | APP viewers, UG | own file: tried; talk: not tried |
| FI29 | Close and reopen a document: the place in the text | gvim viminfo | brief | own file: tried #282 (closed); talk, dissertation, notes, books: not tried |

## EX. Changes from outside

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| EX01 | Another program changes the open file, no unsaved text here | gvim | BR, trial | own file: tried #311 (closed); talk, dissertation, notes, books: not tried |
| EX02 | Another program changes the open file, unsaved text here | gvim | BR, trial | own file: tried #273, #345 (closed); talk, dissertation, notes: not tried |
| EX03 | Another program appends to the file every second while one types here | gvim | BR | own file: tried #309 (closed); talk, dissertation, notes: not tried |
| EX04 | Another program renames or deletes the open file | gvim | BR | own file: tried; talk, dissertation, notes: not tried |
| EX05 | Git switches a branch under the workspace | Kate | BR | own file: tried; talk: not tried |
| EX06 | Many files appear in the workspace at once | Kate | BR | own file: tried #316 (closed); talk: not tried |

## XP. Export and print

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| XP01 | Export to PDF, first time and again | latexmk, Gummi | `export-file`, UG | own file, talk: tried #303, #336, #355 (closed); dissertation, notes, books: not tried |
| XP02 | Type, scroll and switch tabs while the export runs | gvim | brief | own file: tried; talk, dissertation, notes, books: not tried |
| XP03 | Export to HTML, Word and LaTeX | pandoc | `export-file` | own file: tried #302, #357 (closed); talk, dissertation, notes: not tried |
| XP04 | Export with an error in the text | Gummi | APP export | own file: tried #337, #355 (closed); talk, dissertation, notes: not tried |
| XP05 | Export with an undefined citation or reference | latexmk | APP export | own file: tried #336 (closed); talk, dissertation, notes: not tried |
| XP06 | Cancel an export and its save dialog | none | APP export | own file: tried; talk: not tried |
| XP07 | The PDF opens; export again while it is open | Gummi | APP export | own file: tried; talk: not tried |
| XP08 | Export a project; export a Quarto book | none | APP export | own file: tried; talk: not tried |
| XP09 | Print | mousepad | APP menu File, UG | own file: tried; talk, dissertation, notes: not tried |

## SB. Sidebar and file tree

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| SB01 | Scroll the file tree of a large workspace | Kate | BR | talk: tried |
| SB02 | Expand and collapse folders, quickly | Kate | BR | own file: tried; talk: not tried |
| SB03 | Move in the tree with arrows, Enter, typing a name | Kate | VS explorer | own file: tried #274 (closed); talk: not tried |
| SB04 | Sort, group and display options of the explorer | Kate | APP explorer view | own file: tried; talk: not tried |
| SB05 | Filter files by name | Kate | `filter-files` | own file: tried; talk: not tried |
| SB06 | The tree follows the active document | Kate | APP e2e | own file: tried; talk: not tried |
| SB07 | Table of contents: long list, scroll, click, follows the caret | Kate | APP sidebar ToC | own file: tried #289, #348 (closed); talk, dissertation, notes, books: not tried |
| SB08 | References view, related files view | none | APP sidebar | own file: tried #349 (closed); talk, dissertation, notes: not tried |
| SB09 | Switch between the sidebar views quickly | Kate | APP sidebar | own file: tried; talk, dissertation, notes, books: not tried |

## WS. Search in the workspace and launcher

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| WS01 | Search all files for a word, a phrase, a regular expression | grep, Kate | `find-in-workspace`, VS search | talk: tried |
| WS02 | Type more letters while the search runs; stop it | Kate | VS search | own file: tried #306 (closed); talk: not tried |
| WS03 | Open a result; go through results | Kate | VS search | own file: tried #306 (closed); talk: not tried |
| WS04 | Filter by folder and file; dismiss a result; replace in files | Kate | VS search | own file: tried; talk: not tried |
| WS05 | The command launcher: open, type, run, cancel | Kate | `open-command-launcher`, VS | own file: tried #301, #313 (closed); talk: not tried |
| WS06 | Run a recipe of the justfile from the launcher | none | APP launcher | own file: tried; talk: not tried |
| WS07 | Open the launcher and type at once | Kate | brief | own file: tried #301, #313 (closed); talk: not tried |

## PR. Problems, lint, spelling

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| PR01 | Problems appear and go while typing | Gummi | APP Problems | own file: tried; talk, dissertation, notes, books: not tried |
| PR02 | Open the Problems view, scroll, click a problem | Kate | `show-problems`, VS | own file: tried; talk, dissertation, notes, books: not tried |
| PR03 | Hover a mark; use its fix | Kate | APP lint tooltip | own file: tried; talk, dissertation, notes: not tried |
| PR04 | Fix All: preview, apply, undo | none | APP Fix All | own file: tried; talk, dissertation, notes: not tried |
| PR05 | Ignore a rule | none | APP ignore rules | talk: not tried: exists for LanguageTool messages only, whose server was refused to this machine |
| PR06 | A wrong word is marked; right click; take a suggestion; add it to the dictionary | LibreOffice Writer | APP context default, UG | own file: tried #325, #326 (closed); talk, dissertation, notes: not tried |
| PR07 | Type while a long document is checked | gvim | brief | talk, notes, books: not tried; dissertation: tried #270 (closed) |
| PR08 | LanguageTool: check, suggestion, ignore | none | APP LanguageTool | talk, notes: not tried: the LanguageTool server was refused to this machine |

## AN. Annotations, review, comparison

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| AN01 | Annotate a selection; answer; resolve; delete | LibreOffice Writer comments | `annotate-selection` | own file: tried; talk: not tried |
| AN02 | Show and hide the annotations panel | LibreOffice Writer | `toggle-annotation-panel` | own file: tried; talk, dissertation, notes: not tried |
| AN03 | Type before and inside an annotated passage | LibreOffice Writer | APP annotations | own file: tried; talk, dissertation, notes: not tried |
| AN04 | An outside edit under review: accept, reject, accept all, next and previous | LibreOffice Writer changes | APP review bar | own file, dissertation: tried #346, #347 (closed); talk, notes: not tried |
| AN05 | Type, scroll and save while a review is open | LibreOffice Writer | APP review | talk, notes: not tried; dissertation: tried |
| AN06 | Compare two versions or files | gvim diff | APP comparison, VB compare | talk: tried |

## ST. Status bar and other windows

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| ST01 | Each item of the status bar, clicked quickly in turn | Kate | APP status bar, VS status bar | own file: tried; talk, dissertation, notes: not tried |
| ST02 | Word and character count while typing | LibreOffice Writer | APP status bar | own file: tried; talk, dissertation, notes, books: not tried |
| ST03 | Readability mode | none | APP status bar | own file: tried #353 (closed); talk, notes: not tried |
| ST04 | Pomodoro timer: start, end, sound | none | APP status bar | own file: tried; talk: not tried |
| ST05 | Notification centre | none | APP | own file: tried; talk: not tried |
| ST06 | Pandoc quick reference: open, search, insert | none | APP quick help | own file: tried; talk: not tried |
| ST07 | Assets manager | none | `open-assets-manager` | own file: tried; talk: not tried |
| ST08 | Tags manager | none | APP menu File | own file: tried; talk: not tried |
| ST09 | Statistics window | none | APP windows | own file: tried; talk: not tried |
| ST10 | Project properties | none | APP windows | own file: tried; talk: not tried |
| ST11 | Log viewer | none | `open-logs` | own file: tried; talk: not tried |
| ST12 | Update window | none | APP windows | own file: tried; talk: not tried |
| ST13 | About; documentation; tutorial; support and website links | none | `open-docs`, APP menu Help | own file: tried; talk: not tried |
| ST14 | First start with no settings (onboarding) | none | VS first user, APP onboarding | own file: tried; talk: not tried |
| ST15 | Import a translation and a dictionary; clear the FSAL cache | none | APP menu | own file: tried; talk: not tried |
| ST16 | Open the preferences, search, change, close | Kate | `open-preferences`, UG | own file: tried; talk: not tried |
| ST17 | Change a shortcut and use it | Kate | VS shortcuts, APP prefs | own file: tried; talk: not tried |

## BG. Typing and scrolling while something else runs

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| BG01 | Type while a TikZ picture is being drawn | gvim | brief | talk: tried; dissertation, notes: not tried |
| BG02 | Type while the workspace is being read after a start | gvim | brief | talk, dissertation: tried; notes, books: not tried |
| BG03 | Type while the lint of a long document runs | gvim | brief | talk, notes, books: not tried; dissertation: tried |
| BG04 | Type while Flowmark formats | gvim | brief | talk, notes, books: not tried; dissertation: tried |
| BG05 | Type while a workspace search runs | gvim | brief | talk: tried; dissertation, notes: not tried |
| BG06 | Type while another document loads in the other pane | gvim | brief | own file: tried; talk, dissertation, notes, books: not tried |
| BG07 | Type while the citation library loads | gvim | brief | talk, notes: not tried; dissertation: tried |
| BG08 | Type while the machine is busy with a LaTeX build outside the app | gvim | brief | talk, notes, books: not tried; dissertation: tried |
| BG09 | Scroll while each of these runs | gvim | brief | talk, dissertation: tried; notes, books: not tried |
| BG10 | Click and select while each of these runs | gvim | brief | talk, notes, books: not tried; dissertation: tried |

## LS. Start, quit, long use

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| LS01 | Start the app: until a window, until text, until a letter is taken | gvim, Gummi | BP | own file: tried; talk: not tried |
| LS02 | Start with ten tabs restored | Kate | VS data migration | own file, talk: tried; dissertation, notes, books: not tried |
| LS03 | Quit with unsaved text and with a new unnamed file | Kate | `quit`, VS data loss | own file, talk: tried; dissertation, notes: not tried |
| LS04 | Start again: tabs, place in the text, window size | Kate | VS data migration, BR | own file, talk: tried; dissertation, notes, books: not tried |
| LS05 | The app is killed; start again: unsaved text | gvim swap file | VS hot exit | own file: tried; talk, dissertation, notes: not tried |
| LS06 | Edit for an hour: does typing get slower, does memory grow | gvim | BP | talk, dissertation, notes, books: not tried: an hour of editing was not run; the longest run is TY35, two minutes |
| LS07 | Leave the app idle: processor use | gvim | BP | talk: tried; dissertation, notes, books: not tried |
| LS08 | Start the app a second time while it runs | Kate | UG | own file: tried; talk: not tried |
| LS09 | Suspend and wake the machine | gvim | VB | talk: not tried: a container cannot be suspended |

## MO. Vim and Emacs input modes

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| MO01 | Vim mode: insert, normal, visual; `dd`, `ciw`, `.`, `/`, `u`, `:w` | gvim | APP prefs input mode, VI | own file: tried #314 (closed); talk, dissertation, notes, books: not tried |
| MO02 | Vim mode: hold `j` and `k`; Ctrl+D, Ctrl+F, `gg`, `G`, `zz` | gvim | APP prefs input mode, VI | talk, notes, books: not tried; dissertation: tried #315 (closed) |
| MO03 | Vim mode with rendered formulas: move into, change, leave | gvim | APP prefs input mode | talk, notes: not tried; dissertation: tried #315 (closed) |
| MO04 | Vim mode: marks, registers, macros, counts, block mode | gvim | VI | own file: tried #314 (closed); talk: not tried |
| MO05 | Emacs mode: the usual moves and kills | none | APP prefs input mode | own file: tried; talk: not tried |
| MO06 | Right-to-left writing direction | gvim | APP prefs direction | talk: not tried: the preferences page has no field for it |

## PF. Preferences: change each setting while a long document is open, look at the effect, type, change it back

| Id | Action | Reference | Source | Status |
| --- | --- | --- | --- | --- |
| PF01 | general: Updates | Kate | APP `schema/general.ts` | talk: not tried: a heading of the page, nothing to set |
| PF02 | general: Automatically check for updates | Kate | APP `schema/general.ts` | talk: not tried: would ask an address that was refused to this machine |
| PF03 | general: Application language | Kate | APP `schema/general.ts` | own file: tried; talk: not tried |
| PF04 | general: Autosave | Kate | APP `schema/general.ts` | own file: tried; talk: not tried |
| PF05 | general: Format Markdown on save | Kate | APP `schema/general.ts` | own file: tried #338 (closed); talk: not tried |
| PF06 | general: Default image folder | Kate | APP `schema/general.ts` | own file: tried; talk: not tried |
| PF07 | general: Behavior | Kate | APP `schema/general.ts` | talk: not tried: a heading of the page, nothing to set |
| PF08 | general: Always load remote changes to the current file | Kate | APP `schema/general.ts` | own file: tried; talk: not tried |
| PF09 | general: Avoid opening files in new tabs if possible | Kate | APP `schema/general.ts` | own file: tried; talk: not tried |
| PF10 | general: Command launcher | Kate | APP `schema/general.ts` | talk: not tried: looked at only |
| PF11 | general: Files kept in the "Recently opened files" and "Recently edited files" lists | Kate | APP `schema/general.ts` | own file: tried; talk: not tried |
| PF12 | appearance: Dark mode | Kate | APP `schema/appearance.ts` | own file: tried; talk: not tried |
| PF13 | appearance: Schedule dark mode automatically | Kate | APP `schema/appearance.ts` | own file: tried; talk: not tried |
| PF14 | appearance: Start dark mode at | Kate | APP `schema/appearance.ts` | own file: tried; talk: not tried |
| PF15 | appearance: End dark mode at | Kate | APP `schema/appearance.ts` | own file: tried; talk: not tried |
| PF16 | appearance: Editor Theme | Kate | APP `schema/appearance.ts` | own file: tried; talk: not tried |
| PF17 | appearance: Custom CSS | Kate | APP `schema/appearance.ts` | own file: tried; talk: not tried |
| PF18 | appearance: Open CSS editor | Kate | APP `schema/appearance.ts` | own file: tried; talk: not tried |
| PF19 | editor: Input mode | Kate | APP `schema/editor.ts` | own file: tried #314, #315 (closed); talk: not tried |
| PF20 | editor: Writing direction | Kate | APP `schema/editor.ts` | talk: not tried: the preferences page has no field for it |
| PF21 | editor: Markdown rendering | Kate | APP `schema/editor.ts` | talk: not tried: a heading of the page, nothing to set |
| PF22 | editor: Choose between preview mode ("WYSIWYG) or raw mode ("WYSIWYM"). | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF23 | editor: Render citations | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF24 | editor: Render iframes | Kate | APP `schema/editor.ts` | talk: not tried: the address of the frame was refused to this machine |
| PF25 | editor: Render images | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF26 | editor: Render links | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF27 | editor: Render formulae | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF28 | editor: Render tasks | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF29 | editor: Hide heading characters | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF30 | editor: Render emphasis | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF31 | editor: Render pandoc divs and spans | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF32 | editor: Render horizontal rules | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF33 | editor: Show Markdown syntax when the cursor is adjacent or inside an element | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF34 | editor: Default Formatting Characters | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF35 | editor: Table Editor | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF36 | editor: Distraction-free mode | Kate | APP `schema/editor.ts` | talk: not tried: a heading of the page, nothing to set |
| PF37 | editor: Mute non-focused lines in distraction-free mode | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF38 | editor: Word counter | Kate | APP `schema/editor.ts` | talk: not tried: a heading of the page, nothing to set |
| PF39 | editor: Show character count instead of word count | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF40 | editor: Readability mode | Kate | APP `schema/editor.ts` | talk: not tried: a heading of the page, nothing to set |
| PF41 | editor: Readability Algorithm | Kate | APP `schema/editor.ts` | own file: tried #353 (closed); talk: not tried |
| PF42 | editor: Image size | Kate | APP `schema/editor.ts` | talk: not tried: a heading of the page, nothing to set |
| PF43 | editor: Restrict width to % | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF44 | editor: Restrict height to % | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF45 | editor: Font size | Kate | APP `schema/editor.ts` | talk: not tried: a heading of the page, nothing to set |
| PF46 | editor: Font size in pixels | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF47 | editor: Indentation | Kate | APP `schema/editor.ts` | talk: not tried: a heading of the page, nothing to set |
| PF48 | editor: Tab size (in number of spaces) | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF49 | editor: Indent using tabs instead of spaces | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF50 | editor: Always indent the current line when pressing Tab | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF51 | editor: Snippets | Kate | APP `schema/editor.ts` | talk: not tried: a heading of the page, nothing to set |
| PF52 | editor: Suggest emojis during autocompletion | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF53 | editor: Other settings | Kate | APP `schema/editor.ts` | talk: not tried: a heading of the page, nothing to set |
| PF54 | editor: Show line numbers for Markdown files | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF55 | editor: Highlight whitespace | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF56 | editor: Show link previews | Kate | APP `schema/editor.ts` | talk: not tried: the address of the preview was refused to this machine |
| PF57 | editor: Accept autocomplete suggestion with Enter | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF58 | editor: Accept autocomplete suggestion with Tab | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF59 | editor: Automatically close matching character pairs | Kate | APP `schema/editor.ts` | own file: tried; talk: not tried |
| PF60 | file-manager: Display mode | Kate | APP `schema/file-manager.ts` | talk: not tried: a heading of the page, nothing to set |
| PF61 | file-manager: Show file information | Kate | APP `schema/file-manager.ts` | own file: tried; talk: not tried |
| PF62 | file-manager: Show folders above files | Kate | APP `schema/file-manager.ts` | own file: tried; talk: not tried |
| PF63 | file-manager: Markdown document name display | Kate | APP `schema/file-manager.ts` | talk: not tried: a heading of the page, nothing to set |
| PF64 | file-manager: Title if applicable | Kate | APP `schema/file-manager.ts` | own file: tried; talk: not tried |
| PF65 | file-manager: Display Markdown file extensions | Kate | APP `schema/file-manager.ts` | own file: tried; talk: not tried |
| PF66 | file-manager: File filters | Kate | APP `schema/file-manager.ts` | talk: not tried: a heading of the page, nothing to set |
| PF67 | file-manager: Edit file filters… | Kate | APP `schema/file-manager.ts` | talk: not tried: looked at only |
| PF68 | file-manager: Time display and sorting | Kate | APP `schema/file-manager.ts` | talk: not tried: a heading of the page, nothing to set |
| PF69 | file-manager: Filename sorting | Kate | APP `schema/file-manager.ts` | own file: tried; talk: not tried |
| PF70 | file-manager: When sorting documents… | Kate | APP `schema/file-manager.ts` | own file: tried; talk: not tried |
| PF71 | file-manager: Workspace sorting | Kate | APP `schema/file-manager.ts` | talk: not tried: a heading of the page, nothing to set |
| PF72 | file-manager: Sort workspaces manually | Kate | APP `schema/file-manager.ts` | own file: tried; talk: not tried |
| PF73 | file-manager: Collapse Workspaces Behavior | Kate | APP `schema/file-manager.ts` | talk: not tried: a heading of the page, nothing to set |
| PF74 | file-manager: Require two steps to collapse workspaces | Kate | APP `schema/file-manager.ts` | own file: tried; talk: not tried |
| PF75 | citations: Citations | Kate | APP `schema/citations.ts` | talk: not tried: a heading of the page, nothing to set |
| PF76 | citations: How would you like autocomplete to insert your citations? | Kate | APP `schema/citations.ts` | own file: tried; talk: not tried |
| PF77 | citations: Citation database (CSL JSON or BibTex) | Kate | APP `schema/citations.ts` | own file: tried; talk: not tried |
| PF78 | citations: CSL style of the editor and of the Pandoc exports (optional; not the PDF recipe) | Kate | APP `schema/citations.ts` | own file: tried; talk: not tried |
| PF79 | import-export: Import and export profiles | Kate | APP `schema/import-export.ts` | talk: not tried: a heading of the page, nothing to set |
| PF80 | import-export: Open import profiles editor | Kate | APP `schema/import-export.ts` | talk: not tried: looked at only |
| PF81 | import-export: Open export profiles editor | Kate | APP `schema/import-export.ts` | talk: not tried: looked at only |
| PF82 | import-export: Export settings | Kate | APP `schema/import-export.ts` | talk: not tried: a heading of the page, nothing to set |
| PF83 | import-export: Automatically open successfully exported files | Kate | APP `schema/import-export.ts` | own file: tried; talk: not tried |
| PF84 | import-export: Preserve highlighted text on export | Kate | APP `schema/import-export.ts` | own file: tried #365 (open); talk: not tried |
| PF85 | import-export: Remove tags from files when exporting | Kate | APP `schema/import-export.ts` | own file: tried #356 (closed); talk: not tried |
| PF86 | import-export: Internal links | Kate | APP `schema/import-export.ts` | talk: not tried: a heading of the page, nothing to set |
| PF87 | import-export: Destination folder for exported files | Kate | APP `schema/import-export.ts` | own file: tried #356 (closed); talk: not tried |
| PF88 | import-export: Export items | Kate | APP `schema/import-export.ts` | talk: not tried: a heading of the page, nothing to set |
| PF89 | import-export: Export templates | Kate | APP `schema/import-export.ts` | talk: not tried: a heading of the page, nothing to set |
| PF90 | import-export: HTML template (HTML, reveal.js) | Kate | APP `schema/import-export.ts` | own file: tried; talk: not tried |
| PF91 | import-export: LaTeX template (LaTeX, PDF, Beamer) | Kate | APP `schema/import-export.ts` | own file: tried; talk: not tried |
| PF92 | import-export: Export filters | Kate | APP `schema/import-export.ts` | talk: not tried: a heading of the page, nothing to set |
| PF93 | import-export: Enabled export filters | Kate | APP `schema/import-export.ts` | own file: tried; talk: not tried |
| PF94 | snippets: Snippets | Kate | APP `schema/snippets.ts` | talk: not tried: a heading of the page, nothing to set |
| PF95 | snippets: Snippets file | Kate | APP `schema/snippets.ts` | own file: tried; talk: not tried |
| PF96 | snippets: QuickTeX configuration | Kate | APP `schema/snippets.ts` | talk: not tried: a heading of the page, nothing to set |
| PF97 | snippets: QuickTeX plugin directory | Kate | APP `schema/snippets.ts` | talk: not tried: looked at only |
| PF98 | snippets: Open snippets editor | Kate | APP `schema/snippets.ts` | talk: not tried: looked at only |
| PF99 | snippets: Open phrase completion dictionary | Kate | APP `schema/snippets.ts` | talk: not tried: looked at only |
| PF100 | spellchecking: Spellchecking | Kate | APP `schema/spellchecking.ts` | talk: not tried: a heading of the page, nothing to set |
| PF101 | spellchecking: Select the languages for which you want to enable automatic spell checking. | Kate | APP `schema/spellchecking.ts` | own file: tried; talk: not tried |
| PF102 | spellchecking: Install Dictionaries | Kate | APP `schema/spellchecking.ts` | talk: not tried: looked at only |
| PF103 | spellchecking: Open dictionary folder | Kate | APP `schema/spellchecking.ts` | talk: not tried: looked at only |
| PF104 | spellchecking: User Dictionary | Kate | APP `schema/spellchecking.ts` | talk: not tried: a heading of the page, nothing to set |
| PF105 | spellchecking: Prose completion dictionaries | Kate | APP `schema/spellchecking.ts` | talk: not tried: a heading of the page, nothing to set |
| PF106 | spellchecking: Primary completion file | Kate | APP `schema/spellchecking.ts` | own file: tried; talk: not tried |
| PF107 | spellchecking: Additional completion files | Kate | APP `schema/spellchecking.ts` | own file: tried; talk: not tried |
| PF108 | spellchecking: Open primary completion file | Kate | APP `schema/spellchecking.ts` | own file: tried; talk: not tried |
| PF109 | spellchecking: LanguageTool | Kate | APP `schema/spellchecking.ts` | talk: not tried: a heading of the page, nothing to set |
| PF110 | spellchecking: Strictness | Kate | APP `schema/spellchecking.ts` | talk: not tried: needs LanguageTool, whose server was refused to this machine |
| PF111 | spellchecking: Interpret English as | Kate | APP `schema/spellchecking.ts` | talk: not tried: needs LanguageTool, whose server was refused to this machine |
| PF112 | spellchecking: Interpret German as | Kate | APP `schema/spellchecking.ts` | talk: not tried: needs LanguageTool, whose server was refused to this machine |
| PF113 | spellchecking: Interpret Portuguese as | Kate | APP `schema/spellchecking.ts` | talk: not tried: needs LanguageTool, whose server was refused to this machine |
| PF114 | spellchecking: Interpret Catalan as | Kate | APP `schema/spellchecking.ts` | talk: not tried: needs LanguageTool, whose server was refused to this machine |
| PF115 | spellchecking: LanguageTool Provider | Kate | APP `schema/spellchecking.ts` | talk: not tried: needs LanguageTool, whose server was refused to this machine |
| PF116 | spellchecking: Custom server address | Kate | APP `schema/spellchecking.ts` | talk: not tried: needs LanguageTool, whose server was refused to this machine |
| PF117 | spellchecking: LanguageTool Username | Kate | APP `schema/spellchecking.ts` | talk: not tried: needs LanguageTool, whose server was refused to this machine |
| PF118 | spellchecking: LanguageTool API key | Kate | APP `schema/spellchecking.ts` | talk: not tried: needs LanguageTool, whose server was refused to this machine |
| PF119 | spellchecking: LanguageTool: Disabled rules | Kate | APP `schema/spellchecking.ts` | talk: not tried: needs LanguageTool, whose server was refused to this machine |
| PF120 | zettelkasten: Zettelkasten IDs | Kate | APP `schema/zettelkasten.ts` | talk: not tried: a heading of the page, nothing to set |
| PF121 | zettelkasten: Pattern for generating new IDs | Kate | APP `schema/zettelkasten.ts` | own file: tried; talk: not tried |
| PF122 | zettelkasten: Pattern to detect Zettelkasten IDs | Kate | APP `schema/zettelkasten.ts` | own file: tried; talk: not tried |
| PF123 | zettelkasten: Internal links | Kate | APP `schema/zettelkasten.ts` | talk: not tried: a heading of the page, nothing to set |
| PF124 | zettelkasten: Always use the file title as label for internal links | Kate | APP `schema/zettelkasten.ts` | own file: tried; talk: not tried |
| PF125 | zettelkasten: Use the file ID as link target if possible | Kate | APP `schema/zettelkasten.ts` | own file: tried; talk: not tried |
| PF126 | zettelkasten: Start a full-text search when following internal links | Kate | APP `schema/zettelkasten.ts` | own file: tried; talk: not tried |
| PF127 | zettelkasten: Zettelkasten folder | Kate | APP `schema/zettelkasten.ts` | talk: not tried: a heading of the page, nothing to set |
| PF128 | autocorrect: Autocorrect | Kate | APP `schema/autocorrect.ts` | talk: not tried: a heading of the page, nothing to set |
| PF129 | autocorrect: Autocorrect: Replacement Table | Kate | APP `schema/autocorrect.ts` | own file: tried; talk: not tried |
| PF130 | autocorrect: Replace parts of words | Kate | APP `schema/autocorrect.ts` | own file: tried; talk: not tried |
| PF131 | autocorrect: Magic Quotes | Kate | APP `schema/autocorrect.ts` | own file: tried; talk: not tried |
| PF132 | autocorrect: Double/Primary Quotes | Kate | APP `schema/autocorrect.ts` | own file: tried; talk: not tried |
| PF133 | autocorrect: Single/Secondary Quotes | Kate | APP `schema/autocorrect.ts` | own file: tried; talk: not tried |
| PF134 | advanced: Beta releases | Kate | APP `schema/advanced.ts` | talk: not tried: a heading of the page, nothing to set |
| PF135 | advanced: Notify me about beta releases | Kate | APP `schema/advanced.ts` | talk: not tried: looked at only |
| PF136 | advanced: Pattern for new file names | Kate | APP `schema/advanced.ts` | own file: tried #358 (closed); talk: not tried |
| PF137 | advanced: Automatically create new files without asking for confirmation. | Kate | APP `schema/advanced.ts` | own file: tried; talk: not tried |
| PF138 | advanced: Appearance | Kate | APP `schema/advanced.ts` | talk: not tried: a heading of the page, nothing to set |
| PF139 | advanced: Use native window appearance | Kate | APP `schema/advanced.ts` | own file: tried; talk: not tried |
| PF140 | advanced: Enable window vibrancy | Kate | APP `schema/advanced.ts` | talk: not tried: macOS only |
| PF141 | advanced: Zoom behavior | Kate | APP `schema/advanced.ts` | own file: tried #359 (closed); talk: not tried |
| PF142 | advanced: File Treatment | Kate | APP `schema/advanced.ts` | talk: not tried: a heading of the page, nothing to set |
| PF143 | advanced: Edit file filters… | Kate | APP `schema/advanced.ts` | talk: not tried: looked at only |
| PF144 | advanced: Iframe rendering whitelist | Kate | APP `schema/advanced.ts` | talk: not tried: the address of the frame was refused to this machine |
| PF145 | advanced: Watchdog polling | Kate | APP `schema/advanced.ts` | talk: not tried: a heading of the page, nothing to set |
| PF146 | advanced: Activate watchdog polling | Kate | APP `schema/advanced.ts` | own file: tried; talk: not tried |
| PF147 | advanced: Time to wait before writing a file is considered done (in ms) | Kate | APP `schema/advanced.ts` | own file: tried; talk: not tried |
| PF148 | advanced: Deleting items | Kate | APP `schema/advanced.ts` | talk: not tried: a heading of the page, nothing to set |
| PF149 | advanced: Delete items irreversibly if moving them to trash fails | Kate | APP `schema/advanced.ts` | talk: not tried: looked at only |
| PF150 | advanced: Debug mode | Kate | APP `schema/advanced.ts` | talk: not tried: a heading of the page, nothing to set |
| PF151 | advanced: Enable debug mode | Kate | APP `schema/advanced.ts` | own file: tried; talk: not tried |
