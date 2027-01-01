# Results of the user-behaviour battery, 31 December 2026 and 1 January 2027

Every row of [the battery](user-behaviour-battery.md), run by a session that
worked the packaged application with keyboard, mouse and screen and changed
none of its code. Each value stands beside that of the reference program, got
by the same action on the same file and the same screen. There is no verdict
in the tables: a row without a reference says "no reference", and a reference
program that was named in the battery but not run says "not run".

To repeat the run: set up the machine and the programs as below, go through
the tables in their order, and write the new values into a new file of this
form.

## What was not run

The reasons stand in the table "Rows not run" at the end. In short: the keys
of macOS, LanguageTool (its server was refused to the machine), QuickTeX (the
author's plugin was not on the machine), an input method, a touch pad, a
second screen, suspending, an hour of editing, and the Quarto half of XP08.
Most functional rows ran on small files written for the purpose and not on
the four large documents; the column "Where" says so for each.

## Builds

The repairs of the defects found landed on `develop` during the run, so the
rows did not all run on one build. Each row names its own.

| Build | What ran on it |
| --- | --- |
| 9b231d2 | first times in all four documents; 57 editing acts against gvim; clicks, selection, search, folds, tabs |
| 1006e46, 0cd04d3 | files and outside changes; times again after the first repairs |
| 7600805, 9c2228f | window, split view, launch, Vim and Emacs keys, problems |
| f72ef42, 497c5fc | formulas and TikZ against Gummi and Overleaf; typing during work in the background; first settings |
| bea9597, 9092f98, a609885 | completion, tables, exports, sidebar, launcher |
| 48f9354, 78c9c9b, 4147a82 | viewers, menus, dragging, labels, large deletions |
| fa5c11c, 2ef76d6, bea2862 | scrolling after opening and with the caret in a formula; review; comparison; settings |
| daeb57b | typing, deleting, moving and scrolling timed again in all four documents; every switch of files |
| 71ba8b4 | acts left out before, all four documents |
| 39b627c | last rows without a record; exports of tags, links and labels; holding Up from the end |
| 753a63f | search bar and "replace all" after their repair |

## Setting up

**Machine.** A Linux container with 4 cores and 15 GB and no graphics card.
The screen is drawn by the processor; a value that depends on drawing (the
number of screens, the longest standstill, the blur behind a dialog) can
differ on a machine with a graphics card, in both programs.

```sh
Xvfb :7 -screen 0 1600x1000x24 -fbdir /dev/shm/fb7 -nolisten tcp -noreset &
export DISPLAY=:7 LANG=C.UTF-8 LIBGL_ALWAYS_SOFTWARE=1 GTK_THEME=Adwaita NO_AT_BRIDGE=1
export XDG_RUNTIME_DIR=/tmp/run-root        # an own directory, mode 700
openbox &
xset r rate 400 30                          # a held key: 400 ms, then 30 a second
```

Keys, wheel and pointer are sent with the XTest extension. Every window is
maximized.

**The application.** The package that
`npm_config_nodedir=/opt/node22 python3 scripts/verify-build.py` makes from a
clean checkout after `bun install --frozen-lockfile`. Without the install step
a build takes the packages of the former one, and its times are void: that
happened here once. Look into `app.asar` to see that it holds the commit.

```sh
dbus-run-session zettlr-pandoc --no-sandbox --data-dir=PROFILE
```

The profile is new for each run. `documents.yaml` opens the one document;
`config.json` holds: the root of the research repository as workspace,
`checkForUpdates` false, `autoDarkMode` off, the editor's snippets file, the
completion file `completions/prose.txt`, the library `bib/references.bib`, the
label style of the AMS, the HTML template, the LaTeX template
`templates/research_draft.tex` and the filter `convert_amsthm_envs.lua`, all
from a clone of the author's pandoc configuration in `~/.pandoc` (bd4e547; for
39b627c f3d9c3a, for 753a63f 74b2663). Autosave is off for the functional rows. Beside it:
the Flowmark server, TeX Live, pandoc 3.9.0.2, pandoc-crossref. Wait 20 to 25
seconds after the start before timing, except in the rows about starting.

**gvim 9.1**, with a new undo directory for each start and this file:

```vim
source $VIMRUNTIME/defaults.vim
set wrap linebreak hidden undofile noswapfile guicursor+=a:blinkon0
set guifont=DejaVu\ Sans\ Mono\ 13 lines=60 columns=190 guioptions=mgrT
set mouse=a clipboard=unnamedplus incsearch hlsearch
```

**Other references:** Gummi 0.8.3 with its timer at 1 s, latexmk, Mousepad,
Kate, LibreOffice Writer and Calc 24.2, FocusWriter, PCManFM, GNU Emacs, and
the compile command of Overleaf's free edition run without its server.

## The documents

Always copies. P is a line of plain text, M a line with formulas in it.

| Name | File | P | M |
| --- | --- | --- | --- |
| talk | `source-comparison.md` of the talk, research repository 4035c51 | 301 | 402 |
| talk, `main.md` | `main.md` beside it | 60 | 17 |
| dissertation | `Dissertation.md`, notes repository cb098c12 | 4536 | 5108 |
| notes | `HomologicalAlgebra.md`, same | 2892 | 5617 |
| books | `conway1999sphere.md`, research repository | 10128 | 10112 |
| books, Peters and Sterk | `peters-sterk_symmetric-quadratic-forms.md`, same | 6284 | 6356 |

"Own file" is a small workspace written for the run: four files of 79 short
paragraphs; one page with each kind of element (front matter, inline and
display formula with a label, lists, quotation, theorem, table, code,
footnote, picture, links, citations with a known and an unknown key); one with
tables (aligned, with caption, grid, 14 columns, 100 rows); one with a right
and a broken TikZ picture; one with errors; files with CRLF line ends, byte
order mark, tabs, Latin-1 and no last line end; a TeX, YAML, JSON and unknown
file; a folder of 400 files and one of 30 folders. For these rows the file
was saved after the action and compared with the file that gvim saved after
the same action.

## How the times are read

All times are milliseconds. The picture of the screen is read from the memory
of the X server every 2 to 4 ms, in the rectangle of the text: 1206×896 from
(332, 72) in the application, 1582×832 from (0, 88) in gvim. The time of a key
runs from its XTest event to the first changed pixel in that rectangle.

| Form of a value | Meaning |
| --- | --- |
| `a/b` for letters and single keys | median and longest time from key to screen |
| `n, a` for a held key or a drag | number of different screens drawn meanwhile, and the longest time without a new one |
| `n, a, g, w` for the wheel and the scroll bar | the same two; how long the picture goes on changing after the last input; for how long all text was missing |
| `a, b` for one act | first change, last change. For a double or triple click the time runs from the first press |
| several values with `;` | runs one after another; above three runs the lowest and highest of each number |

Two things in these numbers come from the caret of the application, which
fades out and in: a longest time near 450 to 540 ms in a row of single moves,
and a picture that "goes on" after a held key when the end of the document was
reached. The talk document is so short that held Page Down reaches its end
within the three seconds, in both programs.

"First build" is 9b231d2, before the repairs of these two days; where it has
no value the row was added later. "Newest" is the newest build on which the
row was timed, named in the last column.

## Timed rows

| Id | Act | Document | gvim | First build | Newest | Build |
| --- | --- | --- | --- | --- | --- | --- |
| TY01 | P, End, a space and "and the resulting comparison morphism is then an equivalence of stacks ", 0.11 s a key | talk | 22/32 | 48/76 | 22/33 | daeb57b |
|  |  | dissertation | 21/32 | 92/174 | 29/57 | daeb57b |
|  |  | notes | 22/29 | 25/285 | 26/45 | daeb57b |
|  |  | books | 21/31 | 83/226 | 30/49 | daeb57b |
| TY02 | the same sentence again, 12 keys a second | talk | 26/28 | 46/77 | 20/34 | daeb57b |
|  |  | dissertation | 18/21 | 71/241 | 31/64 | daeb57b |
|  |  | notes | 27/30 | 115/453 | 22/44 | daeb57b |
|  |  | books | 20/23 | 81/712 | 24/43 | daeb57b |
| TY03 | Ctrl+Home, 1 s, "abc def " 0.11 s a key | talk | 3/5 | 36/61 | 23/28 | daeb57b |
|  |  | dissertation | 5/6 | – | 31/37 | daeb57b |
|  |  | notes | 4/6 | – | 28/54 | daeb57b |
|  |  | books | 3/9 | 68/123 | 25/35 | daeb57b |
| TY04 | Ctrl+End and at once a space and 30 letters, 0.09 s a key | talk | 20/111 | 36/302 | 22/87 | daeb57b |
|  |  | dissertation | 17/118 | 594/1641 | 25/78 | daeb57b |
|  |  | notes | 23/118 | 193/1362 | 23/96 | daeb57b |
|  |  | books | 21/117 | 450/872 | 57/98 | daeb57b |
| TY05 | P, click on the last visible line, End, 210 letters, 0.05 s a key, over the lower edge of the screen | talk | 15/18 | – | 35/45 | 71ba8b4 |
|  |  | dissertation | 16/19 | – | 37/52 | 71ba8b4 |
|  |  | notes | 13/16 | – | 31/46 | 71ba8b4 |
|  |  | books | 22/25 | – | 28/35 | 71ba8b4 |
| TY06 | P, End, 180 letters, 0.05 s a key, so that the line wraps | talk | 19/21 | – | 35/49 | 71ba8b4 |
|  |  | dissertation | 15/17 | – | 36/104 | 71ba8b4 |
|  |  | notes | 13/32 | – | 33/45 | 71ba8b4 |
|  |  | books | 29/31 | – | 27/39 | 71ba8b4 |
| TY07 | after TY02 hold `x` 3 s | talk | 80, 52 | 90, 118 | 97, 51 | daeb57b |
|  |  | dissertation | 82, 52 | 3, 1572 | 96, 47 | daeb57b |
|  |  | notes | 80, 52 | 3, 1286 | 91, 39 | daeb57b |
|  |  | books | 79, 53 | 4, 1073 | 91, 41 | daeb57b |
| TY18 | Enter once, then hold Enter 2 s | talk | 38, 599 | 35, 263 | 50, 132 | daeb57b |
|  |  | dissertation | 36, 602 | 0, 1582 | 56, 76 | daeb57b |
|  |  | notes | 33, 600 | 0, 1581 | 51, 133 | daeb57b |
|  |  | books | 67, 40 | 1, 1191 | 43, 226 | daeb57b |
| DE02 | after TY18 hold Backspace 2 s over the empty lines | talk | 88, 43 | 55, 100 | 55, 43 | daeb57b |
|  |  | dissertation | 89, 35 | 0, 1581 | 60, 44 | daeb57b |
|  |  | notes | 61, 459 | 0, 1581 | 66, 38 | daeb57b |
|  |  | books | 65, 58 | 1, 1581 | 61, 49 | daeb57b |
| TY34 | P, End, 10 s without a key, " abc def ghi" 0.11 s a key | talk | 22/28 | – | 32/36 | 71ba8b4 |
|  |  | dissertation | 21/30 | – | 37/42 | 71ba8b4 |
|  |  | notes | 21/30 | – | 34/43 | 71ba8b4 |
|  |  | books | 22/28 | – | 32/42 | 71ba8b4 |
| TY35 | P, End, 1,151 letters, 0.1 s a key (two minutes) | talk | 17/21 | – | 31/48 | 71ba8b4 |
|  |  | dissertation | 16/32 | – | 40/125 | 71ba8b4 |
|  |  | notes | 23/28 | – | 31/71 | 71ba8b4 |
|  |  | books | 14/31 | – | 31/44 | 71ba8b4 |
| DE01 | P, End, Backspace five times | talk | 16/519 | 49/92; 43/51 | 28/69 | daeb57b |
|  |  | dissertation | 23/27 | 91/122 | 27/33 | daeb57b |
|  |  | notes | 26/28 | 125/170 | 21/25 | daeb57b |
|  |  | books | 23/26 | 83/121 | 28/33 | daeb57b |
| DE02 | P, End, hold Backspace 3 s | talk | 69, 70 | 75, 73; 97, 57 | 93, 46 | daeb57b |
|  |  | dissertation | 77, 69 | 3, 1740 | 98, 44 | daeb57b |
|  |  | notes | 84, 53 | 12, 1721 | 101, 39 | daeb57b |
|  |  | books | 74, 70 | 4, 1047 | 91, 41 | daeb57b |
| DE04 | M, End, hold Backspace 4 s | talk | 99, 70 | 111, 344; 116, 108 | 129, 43 | daeb57b |
|  |  | dissertation | 103, 70 | 7, 2116 | 129, 51 | daeb57b |
|  |  | notes | 99, 70 | 8, 1500 | 133, 72 | daeb57b |
|  |  | books | 90, 70 | 5, 1400 | 124, 94 | daeb57b |
| DE06 | P, Home, Delete five times | talk | 2/5 | 49/73; 34/39 | 25/26 | daeb57b |
|  |  | dissertation | 2/5 | 203/874 | 27/41 | daeb57b |
|  |  | notes | 4/27 | 24/82 | 18/22 | daeb57b |
|  |  | books | 3/20 | 99/143 | 31/40 | daeb57b |
| DE06 | P, Home, hold Delete 3 s | talk | 147, 35 | 84, 95; 97, 43 | 86, 38 | daeb57b |
|  |  | dissertation | 128, 52 | 10, 777 | 89, 43 | daeb57b |
|  |  | notes | 125, 30 | 176, 25 | 90, 40 | daeb57b |
|  |  | books | 137, 51 | 3, 1799 | 90, 50 | daeb57b |
| DE07 | M, Home, hold Delete 4 s | talk | 185, 52 | 131, 63; 133, 62 | 122, 43 | daeb57b |
|  |  | dissertation | 169, 52 | 6, 1544 | 124, 46 | daeb57b |
|  |  | notes | 182, 52 | 6, 1970 | 121, 74 | daeb57b |
|  |  | books | 181, 113 | 1, 2941 | 123, 49 | daeb57b |
| DE08 | P, End, Ctrl+Backspace five times (gvim Ctrl+W) | talk | 21/24 | 48/53; 39/51 | 25/29 | daeb57b |
|  |  | dissertation | 21/27 | 84/163 | 32/36 | daeb57b |
|  |  | notes | 8/15 | 24/103 | 32/533 | daeb57b |
|  |  | books | 21/25 | – | 27/30 | daeb57b |
| DE08 | hold it 2 s | talk | 50, 69 | 53, 53; 58, 43 | 58, 39 | daeb57b |
|  |  | dissertation | 50, 53 | 3, 1118 | 57, 43 | daeb57b |
|  |  | notes | 52, 35 | 7, 600 | 54, 43 | daeb57b |
|  |  | books | 55, 53 | 1, 1083 | 65, 44 | daeb57b |
| DE09 | M, Home, Ctrl+Delete five times (gvim `x`) | talk | 4/23 | 44/55; 44/56 | 21/30 | daeb57b |
|  |  | dissertation | – | 106/162 | 36/46 | daeb57b |
|  |  | notes | 4/32 | 107/178 | 34/36 | daeb57b |
|  |  | books | 5/28 | 96/598 | 28/39 | daeb57b |
| DE09 | hold Ctrl+Delete 2 s (not run in gvim) | talk | – | 56, 60; 54, 86 | 58, 39 | daeb57b |
|  |  | dissertation | – | 4, 683 | 55, 41 | daeb57b |
|  |  | notes | – | 3, 1082 | 59, 69 | daeb57b |
|  |  | books | – | 3, 978 | 56, 68 | daeb57b |
| DE11 | P, Ctrl+Shift+K five times (gvim `dd`) | talk | 1/3 | 47/59 | 25/34 | daeb57b |
|  |  | dissertation | 2/33 | 94/99 | 34/45 | daeb57b |
|  |  | notes | 3/4 | 87/100 | 32/33 | daeb57b |
|  |  | books | 2/4 | 107/134 | 33/43 | daeb57b |
| DE11 | hold Ctrl+Shift+K 2 s (not run in gvim) | talk | – | 61, 57 | 55, 100 | daeb57b |
|  |  | dissertation | – | 2, 1352 | 53, 72 | daeb57b |
|  |  | notes | – | 4, 809 | 45, 115 | daeb57b |
|  |  | books | – | 3, 1021 | 57, 45 | daeb57b |
| DE12 | P, Ctrl+Shift+Right three times, Delete (gvim `v3w`, `d`) | dissertation | – | – | 47, 1487 | 78c9c9b |
|  |  | books | 27, 27 | – | 39, 39 | 78c9c9b |
| DE12 | Ctrl+Z (gvim `u`) | dissertation | – | – | 59, 449 | 78c9c9b |
|  |  | books | 5, 13 | – | 32, 32 | 78c9c9b |
| DE13 | P, Shift+Page Down 14 times, 1 s, Delete (gvim `V400j`, `d`) | dissertation | 18, 18 | – | 81, 187 | 78c9c9b |
|  |  | books | 26, 26 | – | 61, 83 | 78c9c9b |
| DE13 | Ctrl+Z (gvim `u`) | dissertation | 17, 17 | – | 96, 175 | 78c9c9b |
|  |  | books | 5, 31 | – | 71, 75 | 78c9c9b |
| DE14 | Ctrl+A, 0.8 s, Delete (gvim `ggVG`, `d`) | dissertation | 18, 18 | – | 26, 35 | 78c9c9b |
|  |  | books | 22, 22 | – | 41, 58 | 78c9c9b |
| DE14 | Ctrl+Z (gvim `u`) | dissertation | 4, 21 | – | 66, 325 | 78c9c9b |
|  |  | books | 5, 31 | – | 67, 67 | 78c9c9b |
| DE14 | "after the undo " 0.11 s a key | dissertation | 4/24 | – | 19/35 | 78c9c9b |
|  |  | books | 3/18 | – | 22/58 | 78c9c9b |
| MV01 | P, Right five times | talk | 4/6 | 18/18 | 265/515 | daeb57b |
|  |  | dissertation | 5/6 | 27/27 | – | daeb57b |
|  |  | notes | 5/6 | 1317/2319 | 798/1550 | daeb57b |
|  |  | books | 6/6 | 54/54 | – | daeb57b |
| MV01 | hold Right 3 s | talk | 79, 35 | 80, 54 | 82, 48 | daeb57b |
|  |  | dissertation | 0, 2581 | 84, 45 | 80, 47 | daeb57b |
|  |  | notes | 14, 2196 | 76, 121; 81, 50 | 80, 52 | daeb57b |
|  |  | books | 79, 35 | 77, 49 | 81, 51 | daeb57b |
| MV02 | Down five times | talk | 5/6 | 46/46 | 36/39 | daeb57b |
|  |  | dissertation | 6/18 | 1027/2029 | 32/32 | daeb57b |
|  |  | notes | 5/6 | 163/1164; 52/523 | 12/12 | daeb57b |
|  |  | books | – | 124/647 | 31/529 | daeb57b |
| MV02 | hold Down 3 s | talk | 115, 48 | 84, 171 | 95, 43 | daeb57b |
|  |  | dissertation | 129, 106 | 99, 92 | 115, 42 | daeb57b |
|  |  | notes | 141, 69 | 72, 111; 109, 69 | 97, 69 | daeb57b |
|  |  | books | 0, 2582 | 82, 156 | 96, 84 | daeb57b |
| MV02 | Up five times | talk | 6/7 | 31/31 | – | daeb57b |
|  |  | dissertation | 6/1007 | 568/1570 | 28/526 | daeb57b |
|  |  | notes | 6/1008 | 58/560; 57/558 | – | daeb57b |
|  |  | books | 5/10 | 621/1623 | – | daeb57b |
| MV02 | hold Up 3 s | talk | 121, 48 | 83, 106 | 95, 51 | daeb57b |
|  |  | dissertation | 102, 83 | 96, 125 | 115, 65 | daeb57b |
|  |  | notes | 123, 112 | 71, 93; 93, 74 | 93, 130 | daeb57b |
|  |  | books | 155, 35 | 75, 208 | 97, 51 | daeb57b |
| MV04 | Ctrl+End, 1.5 s, hold Up 3 s; twice | talk | 120, 39; 110, 39 | – | 88, 73; 84, 65 | 39b627c |
|  |  | dissertation | 96, 150; 100, 77 | – | 97, 99; 99, 84 | 39b627c |
|  |  | notes | 106, 159; 79, 267 | – | 100, 90; 95, 103 | 39b627c |
|  |  | books | 136, 35; 115, 65 | – | 86, 47; 91, 48 | 39b627c |
| MV06 | Ctrl+Right five times | talk | 6/7 | 48/1051 | 36/537 | daeb57b |
|  |  | dissertation | 4/23 | 36/36 | 1362/2364 | daeb57b |
|  |  | notes | 6/7 | 37/47; 32/33 | 270/1019 | daeb57b |
|  |  | books | 5/7 | 44/49 | 270/1021 | daeb57b |
| MV06 | hold Ctrl+Right 3 s | talk | 80, 35 | 82, 50 | 84, 60 | daeb57b |
|  |  | dissertation | 106, 35 | 86, 43 | 84, 43 | daeb57b |
|  |  | notes | 99, 36 | 75, 96; 84, 129 | 84, 51 | daeb57b |
|  |  | books | 81, 36 | 73, 205 | 80, 138 | daeb57b |
| MV08 | P, Home twice | dissertation | – | – | 501/752 | daeb57b |
| MV08 | End twice | talk | 6/6 | – | – | daeb57b |
|  |  | dissertation | 5/5 | – | 1124/1374 | daeb57b |
|  |  | notes | 5/5 | – | – | daeb57b |
|  |  | books | 6/6 | – | – | daeb57b |
| MV09 | Page Down four times, 0.7 s apart | talk | 7/30 | 36/79 | 41/45 | daeb57b |
|  |  | dissertation | 19/32 | 59/243 | 47/69 | daeb57b |
|  |  | notes | 5/21 | 80/168; 68/136 | 55/63 | daeb57b |
|  |  | books | 5/21 | 53/186 | 48/62 | daeb57b |
| MV09 | Page Up four times, 0.7 s apart | talk | 8/33 | 32/36 | 31/34 | daeb57b |
|  |  | dissertation | 2/19 | 63/68 | 44/48 | daeb57b |
|  |  | notes | 25/26 | 68/210; 68/101 | 36/43 | daeb57b |
|  |  | books | 31/32 | 46/150 | 44/52 | daeb57b |
| MV10 | hold Page Down 3 s | talk | 31, 2081 | 7, 1616 | 24, 2009 | daeb57b |
|  |  | dissertation | 137, 52 | 14, 1423 | 131, 65; 117, 49; 132, 47 | daeb57b |
|  |  | notes | 126, 52 | 4, 1475; 6, 1165 | 131, 59 | daeb57b |
|  |  | books | 137, 54 | 8, 1917 | 113, 82 | daeb57b |
| MV10 | hold Page Up 3 s | talk | 42, 1745 | 32, 1678 | 37, 1833 | daeb57b |
|  |  | dissertation | 144, 48 | 8, 1231 | 128, 51; 125, 58; 135, 51 | daeb57b |
|  |  | notes | 132, 36 | 105, 497; 14, 1862 | 146, 51 | daeb57b |
|  |  | books | 141, 48 | 4, 1513 | 139, 58 | daeb57b |
| MV11 | Ctrl+End, three times in turn with Ctrl+Home | talk | 19/19 | 94/94; 91/91; 123/123 | 68/68; 67/67; 63/63 | daeb57b |
|  |  | dissertation | 6/6; 6/6; 2/2 | 675/675; 79/79; 74/74 | 40/40; 39/39; 52/52 | 2ef76d6 |
|  |  | notes | 36/36; 6/6; 6/6 | 56–943 / 56–943 (6 runs) | 34/34; 42/42; 49/49 | daeb57b |
|  |  | books | 19/19; 5/5; 2/2 | 1710/1710; 60/60; 57/57 | 47/47; 41/41; 34/34 | daeb57b |
| MV11 | Ctrl+Home, three times in turn with Ctrl+End | talk | – | 66/66; 80/80; 45/45 | 34/34; 33/33; 42/42 | daeb57b |
|  |  | dissertation | 23/23; 19/19; 24/24 | 93/93; 62/62; 126/126 | 56/56; 46/46; 42/42 | 2ef76d6 |
|  |  | notes | 28/28; 27/27; 18/18 | 17–40 / 17–40 (6 runs) | 22/22; 16/16; 16/16 | daeb57b |
|  |  | books | 23/23; 32/32; 28/28 | 98/98; 58/58; 82/82 | 35/35; 35/35; 27/27 | daeb57b |
| MV12 | Ctrl+Home and Ctrl+End in turn, five times, 0.12 s apart: last change after the last key | talk | 18 | – | 803 | 71ba8b4 |
|  |  | dissertation | 31 | – | 106 | 71ba8b4 |
|  |  | notes | 17 | – | 81 | 71ba8b4 |
|  |  | books | 26 | – | 37 | 71ba8b4 |
| MV22 | P, wheel 40 notches 0.02 s apart, 1.2 s, Down | talk | 4, 4 | – | 37, 37 | 71ba8b4 |
|  |  | dissertation | 4, 4 | – | 25, 48 | 71ba8b4 |
|  |  | notes | 4, 4 | – | 3, 46 | 71ba8b4 |
|  |  | books | 4, 4 | – | 39, 52 | 71ba8b4 |
| SE01 | P, Shift+Right five times | talk | 4/7 | 25/525 | 15/517 | 0cd04d3 |
|  |  | dissertation | 6/6 | 25/29 | 24/32 | 0cd04d3 |
|  |  | notes | 5/6 | 21/23 | 15/36 | 0cd04d3 |
|  |  | books | 6/7 | 527/1037 | 23/35 | 0cd04d3 |
| SE01 | hold Shift+Right 3 s | talk | 80, 35 | 78, 99 | 81, 95 | 0cd04d3 |
|  |  | dissertation | 87, 36 | 77, 134 | 82, 134 | 0cd04d3 |
|  |  | notes | 93, 36 | 85, 72 | 79, 82 | 0cd04d3 |
|  |  | books | 96, 35 | 24, 601 | 78, 99 | 0cd04d3 |
| SE02 | P, hold Shift+Down 3 s | talk | 38, 2087 | 91, 99 | 95, 56 | 0cd04d3 |
|  |  | dissertation | 153, 50 | 83, 104 | 103, 61 | 0cd04d3 |
|  |  | notes | 151, 48 | 86, 73 | 98, 47 | 0cd04d3 |
|  |  | books | 154, 52 | 83, 163 | 88, 57 | 0cd04d3 |
| SE03 | P, Ctrl+Shift+Right five times | talk | 5/6 | 23/33 | 14/31 | 0cd04d3 |
|  |  | dissertation | 4/7 | 22/32 | 19/35 | 0cd04d3 |
|  |  | notes | 5/6 | 30/31 | 16/23 | 0cd04d3 |
|  |  | books | 6/7 | – | 19/27 | 0cd04d3 |
| SE04 | P, Shift+End | talk | 4/4 | – | 33/33 | 71ba8b4 |
|  |  | dissertation | 4/4 | – | 29/29 | 71ba8b4 |
|  |  | notes | 4/4 | – | 29/29 | 71ba8b4 |
|  |  | books | 4/4 | – | 33/33 | 71ba8b4 |
| SE05 | P, hold Shift+Page Down 3 s | talk | 32, 2082 | 6, 1624 | 20, 2100 | 0cd04d3 |
|  |  | dissertation | 158, 35 | 4, 1575 | 122, 93 | 0cd04d3 |
|  |  | notes | 139, 35 | 5, 2016 | 130, 90 | 0cd04d3 |
|  |  | books | 125, 52 | 6, 1089 | 143, 71 | 0cd04d3 |
| SE06 | P, Ctrl+Shift+End | talk | 6, 6 | 101, 101 | 75, 126 | 0cd04d3 |
|  |  | dissertation | 6, 6 | 63, 272 | 90, 272 | 0cd04d3 |
|  |  | notes | 2, 2 | 52, 421 | 88, 105 | 0cd04d3 |
|  |  | books | 6, 6 | 75, 79 | 109, 109 | 0cd04d3 |
| SE07 | Ctrl+A (gvim `ggVG`) | talk | 19, 54 | 70, 74 | 31, 31 | 0cd04d3 |
|  |  | dissertation | 36, 84 | 224, 224 | 145, 149 | 0cd04d3 |
|  |  | notes | 32, 84 | 176, 180 | 88, 92 | 0cd04d3 |
|  |  | books | 32, 114 | 266, 270 | 143, 143 | 0cd04d3 |
| SE08 | double click in the middle of the screen | talk | 2, 119 | 1, 122 | 1, 119 | 0cd04d3 |
|  |  | dissertation | 6, 112 | 2, 123 | 3, 119 | 0cd04d3 |
|  |  | notes | 5, 113 | 5, 125 | 1, 118 | 0cd04d3 |
|  |  | books | 2, 124 | 1, 118 | 0, 139 | 0cd04d3 |
| SE09 | triple click there | talk | 37, 175 | 58, 188 | 54, 180 | 0cd04d3 |
|  |  | dissertation | 37, 172 | 75, 188 | 66, 182 | 0cd04d3 |
|  |  | notes | 36, 175 | 60, 211 | 67, 196 | 0cd04d3 |
|  |  | books | 36, 167 | 58, 170 | 66, 182 | 0cd04d3 |
| SE12 | drag from (200, 80) to (700, height − 120) of the text in 1.5 s | talk | 145, 18 | 132, 18 | 135, 17 | 0cd04d3 |
|  |  | dissertation | 153, 22 | 92, 21 | 92, 24 | 0cd04d3 |
|  |  | notes | 154, 18 | 99, 22 | 108, 22 | 0cd04d3 |
|  |  | books | 158, 22 | 102, 22 | 101, 21 | 0cd04d3 |
| SE13 | drag past the lower edge and hold 4 s | talk | 0, 4001 | 91, 74 | 92, 74 | 0cd04d3 |
|  |  | dissertation | 0, 4001 | 96, 95 | 93, 87 | 0cd04d3 |
|  |  | notes | 1, 3998 | 95, 71 | 91, 82 | 0cd04d3 |
|  |  | books | 2, 3989 | 95, 69 | 90, 78 | 0cd04d3 |
| SE14 | drag past the upper edge and hold 4 s | talk | 68, 234 | 99, 82 | 105, 73 | 0cd04d3 |
|  |  | dissertation | 67, 229 | 109, 95 | 100, 69 | 0cd04d3 |
|  |  | notes | 71, 231 | 92, 101 | 105, 65 | 0cd04d3 |
|  |  | books | 68, 229 | 97, 78 | 99, 78 | 0cd04d3 |
| SE17 | press in the text, move 40 px, 40 notches 0.03 s apart with the button held | talk | 86, 101 | – | 97, 77 | 71ba8b4 |
|  |  | dissertation | 79, 111 | – | 106, 74 | 71ba8b4 |
|  |  | notes | 80, 110 | – | 98, 91 | 71ba8b4 |
|  |  | books | 80, 111 | – | 105, 98 | 71ba8b4 |
| SE29 | click elsewhere | talk | 2, 54 | 2, 331 | 2, 330 | 0cd04d3 |
|  |  | dissertation | 2, 45 | 2, 67 | 2, 62 | 0cd04d3 |
|  |  | notes | 3, 64 | 0, 91 | 1, 79 | 0cd04d3 |
|  |  | books | 1, 53 | 1, 251 | 1, 103 | 0cd04d3 |
| SC01 | P, one notch down | talk | 3, 11, 2, 0 | 15, 21, 201, 0 | 12, 13, 187, 0; 13, 20, 206, 0 | daeb57b |
|  |  | dissertation | 3, 9, 0, 0 | 15, 20, 184, 0 | 18, 18, 215, 0 | daeb57b |
|  |  | notes | 3, 9, 0, 0 | 14, 20, 190, 0; 21, 19, 283, 0 | 40, 16, 1199, 0 | daeb57b |
|  |  | books | 3, 11, 6, 0 | 17, 23, 491, 0; 16, 21, 194, 0 | 17, 17, 330, 0 | daeb57b |
| SC02 | 80 notches down, 0.12 s apart | talk | 184, 117, 0, 0 | 682, 29, 71, 0 | 683, 71, 790, 0; 693, 77, 383, 0 | daeb57b |
|  |  | dissertation | 181, 122, 0, 0 | 716, 30, 78, 0 | 696, 69, 386, 0 | daeb57b |
|  |  | notes | 174, 122, 0, 0 | 704, 34, 83, 0; 750, 34, 1104, 0 | 687, 65, 93, 0 | daeb57b |
|  |  | books | 188, 118, 0, 0 | 717, 31, 111, 0; 712, 32, 800, 0 | 717, 43, 524, 0 | daeb57b |
| SC03 | P, five flicks down: 14 notches 8 ms apart, 0.12 s between flicks | talk | 50, 130, 0, 0 | 82, 35, 11, 0 | 82, 34, 1, 0 | daeb57b |
|  |  | dissertation | 61, 132, 0, 0 | 83, 48, 0, 0 | 82, 47, 20, 0 | daeb57b |
|  |  | notes | 65, 132, 0, 0 | 80, 42, 9, 0; 90, 31, 7, 0 | 83, 46, 51, 0 | daeb57b |
|  |  | books | 61, 136, 0, 0 | 0, 1234, 0, 0; 0, 1220, 0, 0 | 80, 45, 0, 0 | daeb57b |
| SC04 | three flicks down, then three up | talk | 65, 130, 0, 0 | 99, 35, 9, 0 | 94, 34, 1, 0 | daeb57b |
|  |  | dissertation | 74, 134, 0, 0 | 98, 31, 0, 0 | 104, 38, 2, 0 | daeb57b |
|  |  | notes | 77, 126, 0, 0 | 101, 39, 445, 0 | 100, 43, 12, 0 | daeb57b |
|  |  | books | 71, 129, 0, 0 | 2, 1180, 0, 0; 0, 1471, 0, 0 | 95, 48, 55, 0 | daeb57b |
| SC10 | the flicks of SC03 over the same part again | talk | 60, 121, 0, 0 | 89, 34, 0, 4 | 81, 43, 13, 0 | daeb57b |
|  |  | dissertation | 61, 132, 0, 0 | 84, 48, 13, 0 | 79, 46, 18, 0 | daeb57b |
|  |  | notes | 59, 130, 0, 0 | 90, 31, 271, 0 | 96, 37, 254, 0 | daeb57b |
|  |  | books | 63, 131, 0, 0 | 4, 1046, 578, 0; 0, 1218, 0, 0 | 90, 44, 19, 0 | daeb57b |
| SC05 | from the top 25 flicks of 20 notches | talk | 217, 226, 0, 0 | 188, 3010, 0, 0 | 197, 3004, 0, 0 | 0cd04d3 |
|  |  | dissertation | 444, 62, 0, 0 | 403, 148, 70, 26 | 436, 49, 79, 0 | 0cd04d3 |
|  |  | notes | 410, 66, 0, 0 | 461, 54, 770, 8 | 431, 36, 97, 0 | 0cd04d3 |
|  |  | books | 444, 61, 0, 0 | 425, 43, 107, 13 | 425, 51, 82, 0 | 0cd04d3 |
| SC06 | the flicks of SC03 from M | talk | 55, 130, 0, 0 | 86, 35, 386, 0 | 77, 62, 13, 0 | daeb57b |
|  |  | dissertation | 64, 122, 0, 0 | 83, 49, 0, 0 | 75, 49, 0, 0 | daeb57b |
|  |  | notes | 60, 130, 0, 0 | 89, 39, 143, 0 | 90, 39, 378, 0 | daeb57b |
|  |  | books | 21, 230, 0, 0 | 91, 34, 39, 0; 83, 35, 0, 0 | 80, 42, 18, 0 | daeb57b |
| SC07 | the flicks of SC03 from a line before TikZ figures (dissertation 2178, notes 1859) | dissertation | 62, 129, 0, 0; 53, 130, 0, 0 | – | 77, 43, 35, 0; 85, 44, 7, 0 | 71ba8b4 |
|  |  | notes | 54, 129, 0, 0; 61, 129, 0, 0 | – | 85, 34, 9, 0; 77, 34, 375, 0 | 71ba8b4 |
| SC09 | raw view (press "Preview" in the status bar), the flicks of SC03; twice | talk | – | – | 79, 39, 26, 0; 77, 46, 4, 0 | 71ba8b4 |
|  |  | dissertation | – | – | 88, 30, 2, 0; 78, 42, 15, 0 | 71ba8b4 |
|  |  | notes | – | – | 78, 34, 7, 0; 73, 38, 17, 0 | 71ba8b4 |
|  |  | books | – | – | 68, 102, 29, 0; 77, 34, 6, 0 | 71ba8b4 |
| SC12 | Ctrl+Home, drag the thumb 300 px down in 4 s, 160 steps | talk | 246, 94, 0, 0 | 186, 71, 10, 0 | 160, 65, 5, 0 | daeb57b |
|  |  | dissertation | 272, 63, 0, 0 | 194, 210, 73, 793 | 122, 102, 32, 0; 133, 92, 46, 0; 162, 77, 19, 0 | daeb57b |
|  |  | notes | 262, 76, 6, 13 | 230, 185, 209, 23 | 188, 78, 83, 0 | daeb57b |
|  |  | books | 227, 76, 9, 0 | 231, 169, 71, 375; 219, 226, 65, 249 | 126, 91, 49, 0 | daeb57b |
| SC13 | drag the thumb to the end in 0.5 s, 0.25 s, back in 0.5 s | talk | 64, 277, 18, 0 | 51, 218, 34, 710 | 69, 218, 0, 0 | daeb57b |
|  |  | dissertation | 63, 267, 15, 0 | 81, 168, 57, 9 | 38, 261, 121, 0; 41, 265, 26, 0; 39, 157, 79, 0 | daeb57b |
|  |  | notes | 68, 269, 32, 0 | 80, 164, 0, 0 | 47, 158, 0, 0 | daeb57b |
|  |  | books | 52, 269, 33, 0 | 89, 164, 100, 0; 84, 164, 116, 0 | 50, 254, 94, 0 | daeb57b |
| SC14 | click in the trough 150 px above its lower end | talk | 2, 32, 26, 0 | 7, 32, 99, 0 | 6, 31, 113, 0 | daeb57b |
|  |  | dissertation | 2, 32, 27, 0 | 6, 32, 105, 0 | 6, 32, 111, 0 | daeb57b |
|  |  | notes | 2, 32, 26, 0 | 7, 31, 110, 0 | 6, 31, 113, 0 | daeb57b |
|  |  | books | 2, 31, 75, 0 | 8, 32, 113, 0; 7, 31, 100, 0 | 7, 31, 116, 0 | daeb57b |
| SC15 | middle click in the middle of the trough | talk | 1, 32, 26, 0 | 3, 32, 124, 99 | 2, 31, 66, 0 | daeb57b |
|  |  | dissertation | 1, 32, 27, 0 | 4, 32, 139, 117 | 2, 31, 66, 0 | daeb57b |
|  |  | notes | 1, 32, 27, 0 | 5, 31, 326, 167 | 2, 31, 71, 0 | daeb57b |
|  |  | books | 2, 32, 27, 0 | 2, 32, 395, 378; 2, 32, 343, 326 | 3, 31, 84, 0 | daeb57b |
| SC16 | click the bar 60 px above its end, 0.6 s, type "zz": until the letters show | talk | 25 | 86 | 34 | daeb57b |
|  |  | dissertation | 6 | 148 | 58 | daeb57b |
|  |  | notes | 23 | 231 | 91 | daeb57b |
|  |  | books | 6 | 82; 74 | 35 | daeb57b |
| SC17 | Ctrl+Down five times (gvim Ctrl+E) | talk | 9/10 | 547/1548 | 538/1540 | 0cd04d3 |
|  |  | dissertation | 11/33 | 532/1034 | 1041/2043 | 0cd04d3 |
|  |  | notes | 10/12 | 126/126 | 61/61 | 0cd04d3 |
|  |  | books | 11/12 | 101/1104 | 539/1040 | 0cd04d3 |
| SC17 | hold it 3 s | talk | 113, 52 | 82, 72 | 95, 53 | 0cd04d3 |
|  |  | dissertation | 18, 2349 | 88, 70 | 90, 52 | 0cd04d3 |
|  |  | notes | 25, 2214 | 78, 101 | 91, 117 | 0cd04d3 |
|  |  | books | 19, 2215 | 88, 96 | 95, 61 | 0cd04d3 |
| SC22 | hold Down and turn three flicks meanwhile | talk | 38, 118, 0, 0 | 53, 32, 13, 0 | 53, 34, 19, 0 | 0cd04d3 |
|  |  | dissertation | 40, 113, 0, 0 | 56, 31, 33, 0 | 50, 35, 19, 0 | 0cd04d3 |
|  |  | notes | 36, 131, 0, 0 | 67, 30, 317, 0 | 49, 104, 26, 0 | 0cd04d3 |
|  |  | books | 38, 118, 0, 0 | 55, 36, 38, 0 | 51, 43, 12, 0 | 0cd04d3 |
| SC24 | M, caret in the formula, 30 notches down 0.03 s apart | talk | 14, 651, 0, 0 | – | 65, 45, 143, 0 | fa5c11c |
|  |  | dissertation | 9, 785, 0, 0 | – | 64, 54, 138, 0 | fa5c11c |
|  |  | notes | 54, 30, 0, 0 | – | 71, 45, 134, 0 | fa5c11c |
| SC24 | and up | talk | 55, 30, 0, 0 | – | 66, 45, 145, 0 | fa5c11c |
|  |  | dissertation | 57, 30, 0, 0 | – | 74, 44, 485, 0 | fa5c11c |
|  |  | notes | 58, 30, 0, 0 | – | 70, 48, 145, 0 | fa5c11c |
| SC24 | 14 notches down 8 ms apart | talk | 9, 17, 7, 0 | – | 15, 40, 131, 0 | fa5c11c |
|  |  | dissertation | 10, 17, 4, 0 | – | 15, 42, 131, 0 | fa5c11c |
|  |  | notes | 10, 17, 4, 0 | – | 16, 39, 142, 0 | fa5c11c |
| SC24 | and up | talk | 11, 21, 5, 0 | – | 15, 45, 124, 0 | fa5c11c |
|  |  | dissertation | 14, 17, 6, 0 | – | 13, 61, 122, 0 | fa5c11c |
|  |  | notes | 10, 17, 9, 0 | – | 15, 35, 144, 0 | fa5c11c |
| CK01 | eight clicks in different paragraphs, 0.5 s apart | talk | 6/11 | 29/44 | 23/31 | 0cd04d3 |
|  |  | dissertation | 5/9 | 52/72 | 36/44 | 0cd04d3 |
|  |  | notes | 6/10 | 91/289 | 55/320 | 0cd04d3 |
|  |  | books | 7/10 | 62/138 | 33/61 | 0cd04d3 |
| CK02 | five clicks 0.12 s apart: last change after the last click | talk | 4 | 313 | 295 | 0cd04d3 |
|  |  | dissertation | 27 | 336 | 310 | 0cd04d3 |
|  |  | notes | 25 | 325 | 319 | 0cd04d3 |
|  |  | books | 7 | 346 | 327 | 0cd04d3 |
| VW01 | press "Preview" in the status bar: rendered to raw | talk | – | 1, 135; 121, 121; 123, 123 | 1, 84; 78, 78; 75, 75 | 0cd04d3 |
|  |  | dissertation | – | 1, 248; 183, 183; 210, 214 | 1, 122; 110, 110; 99, 99 | 0cd04d3 |
|  |  | notes | – | 1, 214; 174, 178; 175, 175 | 5, 155; 127, 132; 89, 89 | 0cd04d3 |
|  |  | books | – | 1, 217; 194, 194; 236, 236 | 2, 119; 110, 110; 107, 107 | 0cd04d3 |
| VW02 | press it again: raw to rendered | talk | – | 162, 162; 183, 183; 213, 213 | 113, 113; 106, 106; 123, 123 | 0cd04d3 |
|  |  | dissertation | – | 620, 624; 573, 573; 560, 560 | 518, 518; 497, 497; 401, 401 | 0cd04d3 |
|  |  | notes | – | 419, 419; 370, 370; 352, 352 | 316, 316; 326, 326; 290, 290 | 0cd04d3 |
|  |  | books | – | – | 439, 439; 418, 418; 492, 492 | 0cd04d3 |
| VW03 | press it five times 0.15 s apart | dissertation | – | – | 3, 0 | 78c9c9b |
| VW05 | press it, 0.1 s, "quick words" 0.11 s a key: to raw | dissertation | – | – | 23/34 | 78c9c9b |
| VW05 | the same back to rendered | dissertation | – | – | 31/89 | 78c9c9b |
| VW06 | press it, 0.1 s, 30 notches 0.03 s apart: to raw | dissertation | – | – | 73, 33 | 78c9c9b |
| VW06 | the same back to rendered | dissertation | – | – | 65, 40 | 78c9c9b |
| CB04 | ten lines in the clipboard, P, End, Ctrl+V (gvim `p`) | talk | 12, 12 | – | 37, 37 | 71ba8b4 |
|  |  | dissertation | 30, 30 | – | 68, 68 | 71ba8b4 |
|  |  | notes | 29, 29 | – | 55, 55 | 71ba8b4 |
|  |  | books | 16, 16 | – | 53, 53 | 71ba8b4 |
| FR13 | P, Ctrl+H, "the " and "THEX ", press "replace all" (gvim `:%s/\cthe /THEX /g`) | talk | 80, 101 | – | 157, 157; 166, 2270; 133, 1883 | 753a63f |
|  |  | dissertation | 33, 33 | – | 498, 703; 264, 477; 261, 372 | 753a63f |
|  |  | notes | 29, 37 | – | 318, 323; 268, 272 | 71ba8b4 |
|  |  | books | 63, 63 | – | 801, 1575; 758, 4522; 799, 3335 | 753a63f |
|  |  | books, Peters and Sterk | – | – | 3555, 4146; 21, 6121; 5929, 6572 | 71ba8b4 |
| UN06 | click in the text, Ctrl+Z (gvim `u`) | talk | 29, 29 | – | 110, 110; 154, 247; 131, 2084 | 753a63f |
|  |  | dissertation | 3, 25 | – | 216, 351; 191, 1547; 192, 2673 | 753a63f |
|  |  | notes | 25, 25 | – | 226, 226; 204, 369 | 71ba8b4 |
|  |  | books | 8, 21 | – | 777, 4664; 685, 1444; 450, 1084 | 753a63f |
|  |  | books, Peters and Sterk | – | – | 3298, 3930; 5020, 7158; 4805, 5411 | 71ba8b4 |
| FI13 | P, End, the sentence of TY01 twice 0.1 s a key, Ctrl+S after letters 20, 60 and 100 (gvim Ctrl+O `:w`) | talk | 21/31 | – | – |  |
|  |  | dissertation | 21/31 | – | 36/78 | 71ba8b4 |
|  |  | notes | 22/30 | – | 33/48 | 71ba8b4 |
|  |  | books | 21/40 | – | 28/39 | 71ba8b4 |
| SC23 | "Go to file", name, Enter (gvim `:e`), then 30 notches 0.03 s apart; three times | talk | 41, 58, 35; 50, 56, 31 | – | 203, 65, 42; 33, 6, 582; 72, 63, 45 | fa5c11c |
|  |  | dissertation | 66, 61, 34; 53, 55, 30 | – | 190, 65, 36; 94, 64, 47; 85, 69, 43 | fa5c11c |
|  |  | notes | 67, 54, 30; 66, 57, 30 | – | 160, 58, 36; 105, 55, 74; 98, 64, 56 | fa5c11c |
|  |  | books | 45, 59, 30; 45, 54, 30 | – | 187, 57, 80; 126, 57, 73; 119, 65, 39 | fa5c11c |
| SC21 | P, flicks of 14 notches, each then left alone for 2.2 s; seven times | talk | 7, 7, 7 of 7 | – | 0, 7, 7 of 7 | fa5c11c |
|  |  | talk, `main.md` | – | – | 0, 6, 6 of 7 | fa5c11c |
|  |  | dissertation | 7, 7, 7 of 7 | – | 0, 7, 7 of 7 | 2ef76d6 |
|  |  | notes | 7, 7, 7 of 7 | – | 0, 7, 7 of 7 | fa5c11c |
|  |  | books | 7, 7, 7 of 7 | – | 0, 7, 7 of 7 | fa5c11c |
| RE11 | M, change one letter in a formula, eight times | talk | – | – | 34 159 138 27 20 22 21 28 | 2ef76d6 |
|  |  | dissertation | – | – | 98 59 79 52 67 73 68 56 | 2ef76d6 |
|  |  | notes | – | – | 117 160 132 179 58 57 56 57 | 2ef76d6 |
|  |  | books | – | – | 244 138 125 52 50 53 49 51 | 2ef76d6 |

Issues of these rows:

- #270 (closed): DE02, DE04, DE06, DE07, DE08, DE09, DE11, MV01, MV02, MV06, MV09, SE05, SE06, TY01, TY02, TY03, TY04, TY07, TY18
- #270, #290, #304 (closed): MV10
- #274 (closed): SC16
- #276 (closed): CK01
- #282 (closed): VW02
- #289 (closed): SC21
- #290 (closed): SC02, SC03, SC04, SC05, SC06, SC10, SC12, SC13, SC15
- #290, #321 (closed): SC07
- #363 (closed): FR13, UN06

### Rows with a table of their own

**RE11, RE12: from the last key of an edit to the changed drawing**, build
f72ef42. Gummi and Overleaf compile the whole document. For that the
documents needed small changes (paragraphs that LaTeX refuses were taken out:
dissertation 3, notes 78, talk 6, book 534).

| Edit | App | Gummi | Overleaf's compile command alone |
| --- | --- | --- | --- |
| formula, talk | 84 64 63 59 60 184 46 68 | 3864 3654 3811 | 2670 3240 2490 |
| formula, books | 51 42 27 38 37 42 39 38 | 4128 3696 3902 | 3560 3850 |
| formula, dissertation | 94 89 68 65 76 62 88 60 | 10286 10984 10094 | 9980 9880 10340 |
| formula, notes | 72 84 76 75 81 80 68 63 | 29852 29293 32653 34802 | 29390 27460 29260 |
| TikZ, talk `main.md` | 2948 2647 2733 2717 2701 | 5030 4529 4902 | not run |
| TikZ, notes | 3682 3858 3823 4006 2765 | 35037 37344 32681 | 29960 27890 |
| TikZ, dissertation | not drawn on this build (#322, closed) | 10920 10004 10230 | 10180 10130 |

Overleaf's command: `latexmk -cd -jobname=output -synctex=1
-interaction=batchmode -time -f -pdf main.tex`.

**RE12, the same TikZ picture alone in a small file:**

| Program | Times |
| --- | --- |
| App 7600805 | 2739 2871 2640 2573 2792 |
| App 48f9354 | 2520 2476 2489 2608 2589 |
| App daeb57b | 2717 to 2842 |
| App, picture drawn before | 23 to 53 |
| Gummi, the app's template | 2254 2136 2011 1881 2851 |
| Gummi, the app's preamble | 3083 3518 2827 3185 2651 |
| Gummi, plain article | 1664 1568 1469 1377 1280 |
| latexmk, plain article | 518 512 480 |

**MO02: Vim keys in the dissertation, from P**, build bea9597. Held keys 3 s:
screens, longest time without a new one.

| Keys | App | gvim |
| --- | --- | --- |
| `j` held | 104, 52 | 100, 52 |
| `k` held | 110, 60 | 113, 52 |
| `w` held | 95, 39 | 79, 52 |
| Ctrl+D pressed, median/longest | 52/58 | 8/24 |
| Ctrl+F held | opens the search | 126, 52 |
| Ctrl+B held | 141, 78 | 127, 44 |
| `G` | 27 | 6 |
| letters, median/longest | 29/36 | 14/17 |
| `x` held | 102, 35 | 146, 30 |
| `dd` repeated | 56, 74 | 51, 52 |
| `u` held | 31, 116; 72, 52; 55, 87 | 77, 48 |

**FR13, UN06 in Kate** (it has an own "Replace All" button and was closer to
the action than `:%s`): dissertation, 1,915 places: 285, 280, 297; undo 243,
238, 235. Book, 13,271 places: undo 834, 832, 829. The application needed 4312,
5043, 7406 ms in the book on 71ba8b4, its undo 4265 and 6293 (#363, closed).
On 753a63f a second program ran beside the first of the three runs.

**Scroll bar and held Page Down in the dissertation, one program at a time on
the machine.** Each value is one run: screens, longest time without a new one.

| Act | fa5c11c | 2ef76d6 | daeb57b | gvim |
| --- | --- | --- | --- | --- |
| MV10 Page Down held | 115, 94, 112 screens | 109, 106, 80 screens | 131, 65; 117, 49; 132, 47 | 137, 52 |
| SC12 thumb slowly | 215, 150; 203, 150; 237, 162 | not run | 122, 102; 133, 92; 162, 77 | 272, 63 |
| SC13 thumb to the end and back | 72, 148; 73, 169; 80, 162 | not run | 38, 261; 41, 265; 39, 157 | 63, 267 |

## All other rows

"Kate: not run" and the like mean that the battery names the program and the
action was not done in it.

| Id | Action | Where | Build | Reference | App | Issue |
| --- | --- | --- | --- | --- | --- | --- |
| TY08 | Type in a source line of several thousand characters | own file | 9b231d2 | gvim: End and Home go to the ends of the source line | a line of 4,500 characters takes letters at both ends; End and Home go to the ends of the screen line |  |
| TY09 | Type in a heading | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| TY10 | Type in a list item | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| TY11 | Type in a block quote | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| TY12 | Type inside a fenced div | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| TY13 | Type inside a footnote definition | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| TY14 | Type inside the YAML front matter | own file | daeb57b | gvim: each letter lands | after a click on a line of the card each letter lands; before the fix they were lost | #324 (closed) |
| TY15 | Type in an empty new document | own file | 71ba8b4 | not taken in an empty file | 48 letters, 24 / 37 ms (median / longest), text right |  |
| TY16 | Press Enter in the middle of a paragraph | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| TY17 | Press Enter at the end of a list item, then again on the empty item | own file | 9b231d2 | gvim: does not continue a list | Enter continues the list and renumbers it; Enter on the empty item ends it |  |
| TY19 | Insert a blank line below without moving to the line end (Ctrl+Enter) | own file | 9b231d2 | gvim `o`: same text | same text as gvim |  |
| TY21 | Tab and Shift+Tab in a list item | own file | 9b231d2 | gvim Ctrl+T, Ctrl+D: same text. Kate: not run | same text as gvim |  |
| TY22 | Tab in plain text | own file | 9b231d2 | gvim: inserts a tab | inserts four spaces, as the preferences set |  |
| TY23 | Indent and unindent with Ctrl+] and Ctrl+[ | own file | 9b231d2 | gvim `>>`, `<<`: same text | same text as gvim |  |
| TY24 | Reindent a selection | own file | 71ba8b4 | Mousepad: a tab before each of the two selected lines | four spaces before each of the two selected list items |  |
| TY25 | Type a bracket, a quote and a dollar sign: the closing character appears; type over it | own file | 9b231d2 | gvim types the characters only. Kate: not run | the closing character appears and is typed over; the resulting text is the one typed |  |
| TY26 | Backspace between an empty bracket pair removes both | own file | 9b231d2 | Kate: not run | Backspace after `(`, `[`, `"`, `$` removes both |  |
| TY27 | Type a bracket or a star with text selected: the selection is wrapped | own file | 9b231d2 | gvim select mode replaces the word. Kate: not run | `(` wraps the selected word; `*` and `$` replace it |  |
| TY28 | Type accented letters, CJK and emoji | own file | 71ba8b4 | Mousepad: 40 of 40 lines right | 40 of 40 lines right (é ü ñ ç č 数 学 and an emoji) |  |
| TY31 | Toggle overtype with Insert and type | own file | 9b231d2 | gvim: Insert switches to overwriting | Insert does nothing; letters are inserted |  |
| TY32 | Type with Caps Lock on, then press shortcuts | own file | 9b231d2 | gvim: same text | capitals land; shortcuts work | #313 (launcher, closed) |
| TY33 | Type while the previous save is still running | own file | 7600805 | gvim: no letter lost | no letter lost; times under FI13 | #309 (closed) |
| DE03 | Hold Backspace across the start of a paragraph into the one above | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| DE05 | Hold Backspace backwards through a displayed formula | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| DE15 | Backspace at the start and Delete at the end of the document: nothing happens | own file | 78c9c9b | gvim: nothing happens | nothing happens |  |
| DE16 | Backspace at the start of a list item and of a heading | own file | 9b231d2, 78c9c9b | gvim: joins the line to the one above | list item: the first Backspace removes the mark, the line stays; heading: joined to the line above as `##Heading` |  |
| DE17 | Delete a fence line of a fenced div and type it again | own file | 78c9c9b | gvim: text changes back | the block loses its drawing and gets it back; text right |  |
| DE18 | Delete one dollar sign of a formula and type it again | own file | 9b231d2 | gvim: same text | same text as gvim; the formula shows as text and is drawn again |  |
| MV03 | Hold Down across formulas, figures and tables | own file | 9b231d2 | gvim: passes each line | passes formulas, figures and tables without stopping |  |
| MV05 | Up and Down inside a wrapped paragraph move by screen line and keep the column | own file | 9b231d2 | gvim `gj`, `gk` keep the column | moves by screen line and keeps the column |  |
| MV07 | Move by syntax node (Ctrl+Alt+Left, Ctrl+Alt+Right) | own file | 71ba8b4 | no reference | stops at parts of a word, such as the hyphen and the capital |  |
| MV13 | Go to a line by number | own file | 9b231d2 | gvim `:N`: the line comes into view, caret at its start | the line comes into view, caret at its start; from a table cell it landed below the table | #292 (closed) |
| MV14 | Jump to the matching bracket (Ctrl+Shift+\) | own file | 9b231d2 | gvim `%`: same place | same place as gvim |  |
| MV15 | Go back and forward in the history of the pane | own file | 497c5fc | gvim Ctrl+O returns to the place left | returned somewhere else before the fix; on bea9597 it returns to the place left | #312 (closed) |
| MV16 | Go to the next and the previous problem (F8, Shift+F8) | own file | 39b627c | no reference | F8 goes to the first, then the next problem and shows its message; once, 3 s after the start, it did nothing |  |
| MV17 | Go to a heading from the table of contents | own file | 9c2228f | Kate: not run | a click in the outline brings the heading to the top with the caret in front of its marks; the next letter typed breaks the heading |  |
| MV18 | Move into a rendered inline formula with Right and out at the other side | own file | 9b231d2 | no reference | Right enters the formula, which shows its source, and leaves it on the other side |  |
| MV19 | Move into a rendered block formula with Down and out below | own file | 9b231d2 | no reference | Down goes through the source lines of the formula and out below | #276 (closed) |
| MV20 | Move over a rendered link, citation, cross reference and wikilink | own file | 9b231d2 | no reference | Right shows the source of a link, citation, reference and wikilink and leaves it on the other side; the arrow beside a footnote selected its mark | #298 (closed) |
| MV21 | Arrow keys with a selection: the caret goes to its start or end | own file | 71ba8b4 | Mousepad: caret at the start (Left) or end (Right) of the selection | same as Mousepad |  |
| MV23 | Move the caret out of view by scrolling, then type a letter | own file | 71ba8b4 | Mousepad: not run | the view returns to the caret and the letter lands there |  |
| SE10 | Double click and drag: extends by whole words | own file | 9b231d2 | gvim: whole words | whole words; a quick drag on a selected word moved one letter of it | #294 (closed) |
| SE11 | Click, then Shift+click further down, further up, and beyond a screen | own file | 9b231d2 | gvim: extends from the first place | extends from the first place, also beyond a screen |  |
| SE15 | Drag a selection with the pointer outside the window | own file | 71ba8b4 | gvim: not run with the pointer outside | scrolls to the end while the button is held; the copied text equals the file's |  |
| SE16 | Drag a selection across formulas, a figure and a table | own file | 71ba8b4 | gvim: not run | the parts crossed turn into source while the mouse moves; the copied text equals the file's in one file, not settled in a second | #289 (closed) |
| SE18 | Select line (Alt+L), pressed several times | own file | 9b231d2 | gvim `V`, `j`: a line more each time | Alt+L selects the line; pressed again the selection does not grow |  |
| SE19 | Select the parent syntax (Ctrl+Shift+Space), several times | own file | 9b231d2 | no reference | grows from the word outward; on a whole-line selection it does not grow |  |
| SE20 | Undo and redo a selection (Ctrl+U, Alt+U) | own file | 9b231d2 | no reference | goes back and forward through the selections |  |
| SE21 | Select the next occurrence (Ctrl+D), several times, and type | own file | 9b231d2 | Kate: not run | each press adds the next place; letters land at all |  |
| SE22 | Select all matches of the search and type | own file | 71ba8b4, 753a63f | Kate: not run with typing | "all" selects each match and letters land at each; before the fix only after Escape had closed the bar | #362 (closed) |
| SE23 | Add a caret above or below (Ctrl+Alt+Up/Down) and type | own file | 9b231d2 | gvim block insert: the letter lands on each of the three lines | Ctrl+Alt+Down adds no caret; the letter lands on the first line only |  |
| SE24 | Add a caret with Ctrl+click and type | own file | 9b231d2 | Kate: not run | Ctrl+click adds a caret; letters land at both |  |
| SE25 | Rectangular selection with Alt+drag | own file | 9b231d2 | gvim Ctrl+V and Kate Shift+Alt+drag select a rectangle | Alt+drag leaves no selection |  |
| SE26 | Escape with several carets returns to one | own file | 9b231d2 | Kate: not run | Escape returns to one caret |  |
| SE27 | Move a line up or down with Alt+Up/Down, once and held | own file | 9b231d2 | gvim `:m`: same text | same text as gvim |  |
| SE28 | Copy a line up or down with Alt+Shift+Up/Down | own file | 9b231d2 | Kate: not run | the line is copied below |  |
| SE30 | Click on a selection without a drag | own file | 78c9c9b | Mousepad: caret at the place clicked | caret at the place clicked |  |
| SE31 | The word and character counts follow a selection | own file | 78c9c9b | Mousepad shows no count | the counts stay those of the document |  |
| SC08 | Scroll quickly through a part with tables | own file | 497c5fc | gvim: text in each frame | a table of 100 rows: text in each frame |  |
| SC18 | Shift+wheel: scroll sideways over a wide formula or table | own file | 2ef76d6 | gvim: `zl` moves the whole view | the wide formula or table moves sideways | #352 (closed) |
| SC19 | Scroll inside a wide code block, table or formula | own file | 2ef76d6 | no reference | the bar under a wide formula or table scrolls it; before the fix pressing it opened the source | #352 (closed) |
| SC20 | The wheel over a popup, tooltip or side panel scrolls that, not the text | own file | 4147a82 | Kate: not run | a list, tooltip or side panel under the pointer scrolls; a message over the text blocked the wheel | #295 (closed) |
| SC25 | Scroll in the PDF, the image and the comparison view | own file | 2ef76d6, 71ba8b4 | Gummi: page view scrolls | PDF: wheel, Page Down, Home and End work, Ctrl+F opens no search. Picture: one notch now zooms by 11 to 14 %, before the fix 15 times | #350 (closed) |
| SC26 | Zoom in and out with Ctrl+wheel | own file | 78c9c9b | Mousepad: not run. Kate: Ctrl+wheel zooms | Ctrl+wheel scrolls and does not zoom |  |
| CK03 | Click right of the end of a line and below the last line | own file | 9b231d2 | gvim: end of the line; end of the document | same as gvim |  |
| CK04 | Click in the left margin or gutter | own file | 9b231d2 | gvim has no margin | a click left of the text selects or folds according to the mark there; the strip 2 px beside the text took no click |  |
| CK05 | Click on a rendered inline formula | own file | 0cd04d3 | no reference | the source opens with the caret in it; before the fix it was selected whole | #276 (closed) |
| CK06 | Click on a rendered displayed formula | own file | 0cd04d3 | no reference | the source opens with the caret in it | #276 (closed) |
| CK07 | Click beside, above and under a displayed formula | own file | 9b231d2 | no reference | beside: the formula opens. Above and below: caret in the text line there |  |
| CK08 | Click on a rendered figure | own file | 0cd04d3 | no reference | the source opens with the caret in it | #276 (closed) |
| CK09 | Click on a rendered image | own file | 9b231d2 | no reference | the source opens |  |
| CK10 | Click into a table cell | own file | 0cd04d3 | Writer: caret in the cell | caret in the cell |  |
| CK11 | Click on a link, citation, cross reference, wikilink and URL, with and without Ctrl | own file | 9b231d2 | Kate: not run | a click opens the source, Ctrl+click follows | #306 (closed) |
| CK12 | Click on a footnote mark | own file | 9b231d2 | no reference | the source of the mark opens |  |
| CK13 | Click on a task check box | own file | 9b231d2 | no reference | the box is ticked in the file |  |
| CK14 | Click on a fenced div title and on its fold mark | own file | 9b231d2 | no reference | the title opens its source; the mark folds the block |  |
| CK15 | Click on a heading mark | own file | 9b231d2 | no reference | a menu with the heading levels opens |  |
| CK16 | Click on the front matter card and on its fields | own file | daeb57b | no reference | a click on the card opens its source and letters land; before the fix they were lost | #324 (closed) |
| CK17 | Shift+click on a rendered formula, figure or citation | own file | 9b231d2 | no reference | extends the selection over the element |  |
| CK18 | Right click in text, on a formula, a link, an image, a citation, a table, a marked word | own file | 78c9c9b | Kate: menu with cut, copy, paste, spelling | a menu that fits the element; nothing in the text changes | #299, #326 (closed) |
| CK19 | Press Escape or click elsewhere to close a context menu, then type | own file | 78c9c9b | Kate: not run | after Escape letters land at the old place, after a click at the place clicked | #299 (closed) |
| CK20 | Hover a citation, reference, footnote, link, wikilink and formula | own file | 9092f98 | no reference | each shows its text; a link shows two tooltips at once |  |
| CK21 | Move the pointer over many links quickly | own file | 2ef76d6 | no reference | no tooltip stays behind |  |
| CK22 | Middle click in the text pastes the primary selection on Linux | own file | 78c9c9b | gvim: pastes at the pointer | pastes at the pointer |  |
| VW04 | The place in the text stays on the same line after a switch | dissertation | 78c9c9b | no reference | the line stays in its place |  |
| VW07 | Switch with a selection, with an open search, with folded sections | own file | a609885 | no reference | selection, open search bar and folds stay |  |
| VW08 | Undo across a switch | own file | 7600805 | no reference | undo works across the switch |  |
| VW09 | The source under the caret shows when it enters an element and hides when it leaves | own file | 2ef76d6 | no reference | source shows on entering and hides on leaving |  |
| VW10 | Lines do not jump up or down when an element shows its source | own file | 9b231d2 | no reference | lines move by the difference in height between drawing and source | #289 (closed) |
| RE01 | Type a new inline formula from an empty line to the closing dollar | own file | 9b231d2 | gvim: same text | same text as gvim; drawn when closed |  |
| RE02 | Type a new displayed formula, `$$` and `\[` | own file | 0cd04d3 | gvim: same text | same text as gvim; `\[` left a stray bracket before the fix | #293 (closed) |
| RE03 | Edit one letter inside an inline formula | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| RE04 | Edit one letter inside a displayed formula of many lines | own file | 39b627c | no reference | display of 8 aligned lines, a letter a second: source after 19 to 59 ms, last change of the drawing 69 to 299 ms, twice 746 and 895 ms (the blinking caret may be those) |  |
| RE05 | Type directly before and directly after an inline formula | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| RE06 | Type on the line directly above and directly under a displayed formula | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| RE07 | Break a formula (unclosed brace) and repair it | own file | 39b627c | pandoc: the formula fails in LaTeX | deleting the last brace: yellow box "Missing close brace" and a red dot; text stays editable; undo repairs both |  |
| RE08 | Use a macro of the author's macro files in a formula | own file | 39b627c | latexmk draws them | macros of the author's files are drawn |  |
| RE09 | Define a macro in the document and use it | own file | 39b627c | pandoc: a raw `\newcommand` line above counts for later formulas, one inside a display does not | the same as pandoc |  |
| RE10 | The rendered formula against the typeset one | own file, talk | f72ef42 | latexmk: pages of the same formulas | same signs and macros; letter shapes are those of MathJax |  |
| RE12 | Edit one coordinate in a TikZ picture: until the new drawing | own file, dissertation | daeb57b | see the table of drawings | see the table of drawings | #320, #321, #322 (closed) |
| RE13 | Type outside a TikZ picture: the picture is not drawn again | own file | 7600805 | no reference | typing above and below the figure: the picture does not change |  |
| RE14 | Type directly above and directly under a figure | own file | 7600805 | no reference | the picture does not change |  |
| RE15 | A TikZ picture with an error: message, and the text stays editable | own file | 7600805 | Gummi keeps the last page and lists the error | message in the figure after 2.5 to 2.9 s; the text stays editable; an unclosed bracket leaves "Updating…" for 30 s |  |
| RE16 | An `\input` figure and its file changed outside | own file | 2ef76d6 | latexmk: not run | the picture follows its file; before the fix it kept the old content | #344 (closed) |
| RE18 | Render a picture for the first time and again after a restart | own file | 48f9354 | latexmk: 480 to 518 ms for the picture alone | first time 2.5 to 2.9 s; after a restart 23 to 53 ms |  |
| RE19 | Copy an equation as code | own file | a609885 | no reference | the LaTeX source is in the clipboard |  |
| RE20 | Type inside a code block, change its language | own file | 9b231d2 | gvim: same text. Kate: not run | same text as gvim |  |
| RE21 | Type inside a theorem div; change its title | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| RE22 | Edit a field of the front matter card | own file | daeb57b | gvim: same text | each line of the card takes letters | #324 (closed) |
| RE23 | Type a footnote and its text | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| RE24 | Rename a heading by typing in it: the table of contents follows | own file | 78c9c9b | Kate: not run | the outline follows |  |
| RE25 | Make and tick a task list | own file | 9b231d2 | no reference | Ctrl+T makes a task; the box ticks |  |
| RE26 | Add an image by typing its path | own file | 78c9c9b | no reference | the image shows when the path is complete; no list of files is offered |  |
| RE27 | Resize or restrict images (width and height settings) | own file | 71ba8b4 | no reference | the limits for width and height take effect at once |  |
| RE28 | Horizontal rules, emphasis, strong, strike, highlight, super- and subscript as typed | own file | 39b627c | pandoc writes `<sup>`, `<sub>` | all drawn but super- and subscript, which stay source; a horizontal rule typed straight under an image line stays text; highlight is drawn here and printed with its equals signs in the PDF | #365 (open) |
| RE29 | Raw HTML, raw LaTeX blocks and comments as typed | own file | 48f9354 | pandoc keeps them for the format they belong to | stay source | #319 (closed) |
| CB01 | Copy, cut and paste a word | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| CB02 | Copy, cut and paste by menu and by context menu | own file | 39b627c | gvim: same text | Copy, Cut and Paste of the Edit menu give the same text; the context menu lists them, its entries were not pressed |  |
| CB03 | Cut and copy with nothing selected (whole line) | own file | 9b231d2 | gvim `dd`, `yy`: same text | same text as gvim |  |
| CB05 | Paste a block of 500 lines | own file | 9b231d2 | gvim: all lines | all lines, in order |  |
| CB06 | Paste a block of 5,000 lines with formulas | own file | 9b231d2 | gvim: all lines | all 5,000 lines, in order |  |
| CB07 | Paste the same text ten times quickly | own file | 9b231d2 | gvim: ten times | ten times |  |
| CB08 | Paste over a selection | own file | 9b231d2 | gvim: same text | same text as gvim |  |
| CB09 | Paste rich text from a web page | own file | daeb57b | Writer: formatted text. Kate: nothing when the clipboard holds only HTML | Markdown with links, lists and emphasis; nothing when the clipboard holds only HTML |  |
| CB10 | Paste as plain text (Ctrl+Shift+V) | own file | 71ba8b4 | Mousepad: the plain text | the plain text |  |
| CB11 | Paste text copied from a PDF | own file | 71ba8b4 | Mousepad: the same lines | the same lines, with the line breaks of the PDF |  |
| CB12 | Paste a table from a spreadsheet | own file | 71ba8b4 | Writer: a table of four rows | a table of five rows, the first one empty | #364 (open) |
| CB13 | Paste an image: the dialog, name and folder | own file | 9092f98 | Writer: inserts without a question | a dialog asks for name and folder; the picture is shown |  |
| CB14 | Paste a URL over a selected word | own file | 9092f98 | no reference | the word becomes a link |  |
| CB15 | Copy as HTML: a phrase, a list, a cell, a theorem, the whole document | own file | 71ba8b4 | pandoc: the HTML of the same part | equal to pandoc's; in the clipboard after 0.16 to 0.46 s (dissertation 0.18 to 0.46 s; gvim's text copy 0.003 to 0.01 s) | #335, #354 (closed) |
| CB16 | Copy across a formula, a figure and a table, paste in another program | own file | 48f9354 | gvim: the source | the source, equal to the file |  |
| CB17 | Copy in the app, close the app, paste elsewhere | own file | 78c9c9b | gvim: text stays after quitting | text is gone after quitting |  |
| CB18 | Drag a selection to another place in the text | own file | 78c9c9b | Mousepad: moves, one undo | moves, one undo |  |
| CB19 | Drag a file from the file manager into the text | own file | 78c9c9b | Kate: opens the file | a link to the file is inserted |  |
| CB20 | Drag an image into the text | own file | 78c9c9b | Writer: inserts the picture | an image line is inserted at the pointer, also inside a word |  |
| CB21 | Drag a document of the workspace into the text: a wikilink | own file | 78c9c9b | no reference | a wikilink is inserted |  |
| CB22 | Drag a file from the desktop into the workspace tree | own file | 78c9c9b | PCManFM: copies or moves it into the folder | the file opens by itself outside the workspace; it is not put into the folder |  |
| UN01 | Type a sentence, undo step by step, redo step by step | own file | 0cd04d3 | gvim: an undo takes back one insertion | an undo takes back one word of typed text; in the first trial it took a whole paragraph | #279 (closed) |
| UN02 | Hold Ctrl+Z for three seconds, then hold Ctrl+Shift+Z | own file | 9b231d2 | gvim: back to the start and forward again | back to the start and forward again |  |
| UN03 | What one undo takes back after a sentence, a paste, a deletion | own file | 0cd04d3 | gvim: one insertion, one paste, one deletion | one word, one paste, one deletion | #279 (closed) |
| UN04 | Undo a change that is out of view: where the view goes | own file | 0cd04d3 | gvim: the view goes to the change | the view goes to the change |  |
| UN05 | Undo a large paste and a large deletion | own file | 9b231d2 | gvim: one step | one step |  |
| UN07 | Undo after a save, after a format, after a rename of a reference | own file | 39b627c | gvim: undo goes on across a save | undo goes on across a save, letter by letter when typed a second apart |  |
| UN08 | Type after an undo: the redo steps are gone | own file | 78c9c9b | gvim: redo does nothing | redo does nothing |  |
| UN09 | Undo back to the saved text: the change mark goes | own file | 78c9c9b | gvim: the mark goes | the mark goes |  |
| UN10 | Undo after switching to another tab and back | own file | 78c9c9b | gvim: kept | kept |  |
| UN11 | Undo after closing and reopening a document | own file | a609885 | gvim with undofile: kept | undo is empty after the tab was closed |  |
| FR01 | Open the search, type a word, press Enter | own file | 0cd04d3 | gvim: goes to the match | goes to the match and shows a count | #284 (closed) |
| FR02 | Matches appear while the word is typed | own file | 0cd04d3 | gvim incsearch: marks while typing | marks while typing |  |
| FR03 | Next and previous match, once and held | own file | 0cd04d3 | gvim: each match in turn | each match in turn | #284 (closed) |
| FR04 | A word with hundreds of matches | own file | 0cd04d3 | gvim: no count by default | "? of 158" before a match is chosen, "1 of 158" after Enter |  |
| FR05 | A word with no match | own file | 0cd04d3 | gvim: "Pattern not found" | "No results" in red | #284 (closed) |
| FR06 | The search wraps at the end and at the start | own file | 0cd04d3 | gvim: wraps with a message | wraps without a message |  |
| FR07 | Case, whole word and regular expression options | own file | 71ba8b4 | Kate: not counted | match case 2, by word 6, regular expression 7 matches, as the file has |  |
| FR08 | Search for a formula source, a tab, a line break | own file | 71ba8b4 | gvim: not counted | tab `\t` 1, line break `\n` 2, formula source 1 match, as the file has |  |
| FR09 | A match inside a rendered formula, a fold or a figure | own file | 71ba8b4 | no reference | the match inside a formula opens its source |  |
| FR10 | Search for the selected text | own file | 9b231d2 | Kate: takes the selection | takes the selection |  |
| FR11 | Replace one match, then the next | own file | 71ba8b4 | gvim `:s///c`: one after another | one after another |  |
| FR12 | Replace all, few matches | own file | 71ba8b4 | gvim: all | all; says how many |  |
| FR14 | Replace with nothing and with the same word | own file | 71ba8b4 | gvim: removes the word; same text | removes the word; with the same word it says "replaced 3 matches" and the text stays |  |
| FR15 | Replace with groups of a regular expression | own file | 78c9c9b | gvim `\1`: right | `$1` right |  |
| FR16 | Type in the document while the search panel is open | own file | 78c9c9b, 753a63f | Kate: after "next" and "match case" letters go to the search field | after a click into the text letters land there; after a click on a button or option of the bar they go to the search field, after "all" to the matches; before the fix they went nowhere | #362 (closed) |
| FR17 | Close the search with Escape: where the caret is | own file | 9b231d2 | gvim: caret at the match | caret at the match |  |
| FR18 | Go to line: a number past the end, a letter, a relative number | own file | 78c9c9b | gvim: last line; error; relative number works | last line; a letter is refused; `+5` and `-5` work |  |
| FM01 | Bold and italic on a selection, on a word under the caret, with nothing selected; again to remove | own file | 9b231d2, 0cd04d3 | Writer: bold on a selection and on the word under the caret, off again. gvim: no counterpart | on a selection, on the word under the caret and with nothing selected; again removes it. Inside a word it put four asterisks, before the fix | #305 (closed) |
| FM02 | Code, strikethrough, bullet list, numbered list, block quote from the Format menu | own file | 9092f98 | Writer: not run | all five from the Format menu give the Markdown marks, letters land afterwards |  |
| FM03 | Highlight a selection | own file | 9b231d2, 39b627c | `pandoc --from=markdown+mark -t latex`: `\hl{marked phrase}` | Ctrl+Shift+H puts `==` around the selection and draws it; the PDF prints the equals signs | #365 (open) |
| FM04 | Insert a link on a selection and with a URL in the clipboard | own file | 9b231d2 | Writer: not run | Ctrl+K puts the selection into `[…](…)` with the URL of the clipboard |  |
| FM05 | Insert an image | own file | 9092f98 | Writer: not run | by dialog; inside a formula the image line is inserted into the formula |  |
| FM06 | Insert a comment | own file | 9b231d2 | no reference | Ctrl+Shift+C puts an HTML comment around the selection |  |
| FM07 | Toggle line comment and block comment | own file | 9b231d2 | Kate: not run | Ctrl+/ comments and uncomments the line |  |
| FM08 | Format the document by command | own file, dissertation | 497c5fc, 2ef76d6 | no reference | changes table layout, list marks and long lines; letters typed straight on kept their order after the fix; before it a word was torn apart. Dissertation: 84 keys at 10 a second during the formatting, 29 / 39 ms | #338 (closed) |
| FM09 | Format the document, then undo | own file | 2ef76d6 | no reference | one undo gives the text before the formatting |  |
| FM10 | Format on save | own file | 2ef76d6 | no reference | as FM08, on Ctrl+S | #338 (closed) |
| FM11 | Zap gremlins | own file | 9b231d2 | no reference | removes control characters; U+200B, U+00A0 and U+2028 stay |  |
| FM12 | Strip duplicate spaces | own file | 9b231d2 | gvim `:s/  */ /g`: same text | same text |  |
| FM13 | Sentence case and title case | own file | 0cd04d3 | Kate: not run | changes the words and leaves formulas; before the fix it rewrote formulas | #300 (closed) |
| FM14 | Italics to quotes and quotes to italics | own file | 9b231d2 | no reference | both directions as named |  |
| FM15 | Remove excess line breaks | own file | 9b231d2 | gvim `J`: joins lines | removes the surplus empty lines |  |
| FM16 | Straighten quotes and convert to Magic Quotes | own file | 9b231d2 | no reference | Straighten works; Convert to Magic Quotes changes nothing when no Magic Quotes are set |  |
| FM17 | Ensure double quotes; double to single; single to double | own file | 9b231d2 | no reference | the two conversions work; Ensure double quotes leaves `'quoted'` as it is |  |
| FM18 | Em dash: add and remove spaces | own file | 9b231d2 | no reference | as named |  |
| FM19 | A transformation on the whole of a long document | dissertation, books | 78c9c9b (D), 2ef76d6 (B) | gvim `:%s/"/Q/g`: 82 ms (D), 129 ms (B); undo 24 ms (D), 22 ms (B) | "double quotes to single" on the whole text: first change 17 ms, done 122 ms (D); 27, 386 ms (B); undo 147 ms (D) |  |
| FM20 | Toggle the Tab key focus mode | own file | a609885 | VS Code shows the mode in its status bar (its documentation; not run) | Tab then moves the focus; nothing on the screen shows that the mode is on |  |
| FM21 | Insert the current file's ID; copy the ID | own file | a609885, 39b627c | no reference | inserts and copies the ID of the file |  |
| CO01 | A completion list opens while typing: how often, and what Enter, Tab and Escape do | own file | bea9597 | Kate, Gummi: not run | opens after `@`, `[[`, `:`, `\` in a formula and after three letters of a prose phrase; Escape closes it; Enter takes the entry only when one was chosen with the arrows, Tab always; before the fix a chosen entry was not taken | #296 (closed) |
| CO02 | Ask for completion with Ctrl+Space | own file | 71ba8b4 | Kate: not run | after `\al` in plain text no list opens |  |
| CO03 | Move in the list with arrows and Page Down; scroll it; click an entry | own file | 71ba8b4 | Kate: not run | arrows and Page Down move, the wheel over the list scrolls it, a click inserts the entry and letters land behind it |  |
| CO04 | Keep typing through an open list without accepting | own file | 9c2228f | gvim: same text | the list narrows and closes; the text is the one typed |  |
| CO05 | Complete a citation key after `@` and inside brackets | own file | bea9597, 9c2228f | no reference | a list with author and title; the key is inserted; right also inside brackets and straight after another reference after the fix | #323 (closed) |
| CO06 | Complete a cross reference label | own file | bea9597 | no reference | a list of labels with their numbers; the key is inserted |  |
| CO07 | Complete a file after `[[` | own file | bea9597 | no reference | a list of documents; the link is inserted |  |
| CO08 | Complete a heading, a tag, an emoji, a code language, a phrase | own file | bea9597 | no reference | heading, tag, language and phrase are inserted; the emoji list closes after some letters; an environment got one brace too many before the fix | #327 (closed) |
| CO09 | Complete a TeX command inside a formula | own file | bea9597 | Gummi: not run | the command is inserted; `\frac` comes without braces; macros of the author's files are listed twice; in an unclosed formula nothing opened before the fix | #329 (closed) |
| CO10 | Expand a snippet and go through its fields with Tab | own file | bea9597 | no reference | Tab goes through the fields; `$0` stayed in the text inside a formula before the fix | #328 (closed) |
| CO13 | Autocorrect replacement while typing; undo it with Backspace | own file | 9c2228f, 2ef76d6 | gvim: text as typed | replaces in text; Backspace takes it back; formulas, code, addresses and paths stay as typed after the fixes | #318 (closed) |
| CO14 | Magic Quotes while typing, in text and in a formula | own file | 9b231d2 | gvim: text as typed | same text (no Magic Quotes set) |  |
| CO15 | Add a word to the prose completion dictionary | own file | 78c9c9b | no reference | the word is offered afterwards |  |
| TB01 | Click into a cell and type | own file | daeb57b | Writer: caret in the cell, letters land | caret in the cell, letters land | #291, #292 (closed) |
| TB02 | Type in a cell that holds a formula | own file | daeb57b | gvim: same text | the formula keeps its bars; `\|` typed in text becomes `\|`; before the fix a bar broke the table | #330 (closed) |
| TB03 | Tab and Shift+Tab through cells; Tab in the last cell | own file | bea9597 | Writer: next and previous cell; behind the last cell a new row | the same; before the fix Tab took a completion | #278 (closed) |
| TB04 | Enter, arrows, Home and End in a cell and across its border | own file | 9b231d2, bea9597 | Writer: Enter makes a paragraph in the cell, arrows leave the table at its edge, End and Right go to the next cell | Enter goes to the cell below, arrows leave the table at its edge, Home and End stay in the cell | #292 (closed) |
| TB05 | Insert a table from the menu | own file | bea9597 | Writer: any size by dialog | sizes 2 to 4 by 2 to 4 |  |
| TB06 | Insert a row above or below, a column left or right | own file | bea9597, daeb57b | Writer: not run | as named, each undone by one Ctrl+Z; a moved column takes its alignment along after the fix | #331 (closed) |
| TB07 | Move a row or a column | own file | bea9597, daeb57b | Writer: not run | as named, each undone by one Ctrl+Z; a moved column takes its alignment along after the fix | #331 (closed) |
| TB08 | Align a column left, center, right | own file | bea9597, daeb57b | Writer: not run | as named, each undone by one Ctrl+Z; a moved column takes its alignment along after the fix | #331 (closed) |
| TB09 | Align the source of the table | own file | bea9597 | no reference | the bars of the source stand under each other |  |
| TB10 | Clear and delete a row, a column, the table | own file | bea9597, daeb57b | Writer: not run | as named, each undone by one Ctrl+Z; a moved column takes its alignment along after the fix | #331 (closed) |
| TB11 | Sort by a column | own file | bea9597 | Writer has it | no such command |  |
| TB12 | Select several cells by dragging and by Shift+arrows; copy; paste | own file | bea9597 | Writer: selects cells | no selection over several cells |  |
| TB13 | Type a pipe table by hand in the rendered view | own file | 0cd04d3 | gvim: same text | same text; before the fix the table was torn while it was typed | #291 (closed) |
| TB14 | Edit a wide table and one of a hundred rows | own file | bea9597 | gvim: same text | letters land in a table 14 columns wide and in one of 100 rows |  |
| TB15 | Undo inside a table | own file | 0cd04d3, bea9597 | gvim: text before the change | one Ctrl+Z each | #307 (closed) |
| TB16 | Grid tables and tables with captions | own file | 9b231d2 | pandoc draws both | tables with a caption are drawn, grid tables stay source |  |
| RF01 | Follow the link at the caret (F12) and by Ctrl+click | own file | 9b231d2 | no reference | F12 and Ctrl+click go to the target |  |
| RF02 | Follow a link, then go back to the place left | own file | bea9597 | gvim Ctrl+] and Ctrl+T: back at the place left | back at the place left; before the fix somewhere else | #312 (closed) |
| RF03 | Hover a citation with a known and with an unknown key | own file | 9092f98 | no reference | known key: a card with the entry; unknown key: a message |  |
| RF04 | Open the PDF of a citation | own file | 39b627c | no reference | the second of two equal entries in the menu opens the PDF; without the file a message says that Zotero did not answer | #367 (open) |
| RF05 | A document without a bibliography; a bibliography changed outside | own file | 39b627c | no reference | a changed bibliography shows within 2 s; a deleted or missing one gives a mark at `bibliography:` and red keys; with none named the keys are first blue, then red |  |
| RF06 | Create a reference label | own file | a609885, 4147a82 | no reference | a dialog makes the label and returns to the text; keys that pandoc cannot read were taken before the fix | #342 (closed) |
| RF07 | Rename a label: preview, apply, undo | own file | 4147a82 | no reference | other documents follow; each is undone for itself | #339, #340 (closed) |
| RF08 | Follow a wikilink to an existing and to a missing document | own file | bea9597 | no reference | existing: opens; missing: asks whether to make it, or makes it, by setting PF137 |  |
| RF09 | Rename a document that others link to | own file | 1006e46 | no reference | asks; "Update links" changes the links |  |
| RF10 | Find a reference (reference search in the launcher) | own file | 48f9354, 9c2228f | no reference | the reference search finds labels and keys; the launcher answers "No matching commands" to a citation key | #317, #323 (closed) |
| RF11 | Equation, theorem, figure, table, section and list reference as shown and as exported | own file, talk | 7600805, f72ef42 | latexmk: numbers of the PDF | the numbers of editor, PDF and HTML agree after the fix; an undefined `@eq:none` is `??` in the PDF, `@sec:` stays a key in some cases | #302, #333 (closed) |
| RF12 | Remove a link; copy a link; copy an image; open an image | own file | a609885 | Writer: not run | copy link, remove link, copy image, open image as named |  |
| FO01 | Fold and unfold at the caret and by the gutter | own file | 9b231d2 | Kate: not run | works at a heading; on a paragraph without a heading the key does nothing |  |
| FO02 | Fold all and unfold all | own file | 9b231d2 | Kate: not run | folds and unfolds all | #301 (launcher, closed) |
| FO03 | Move, type, scroll and search with folds closed | own file | 9b231d2 | Kate: not run | letters typed behind a fold land behind its mark; search opens the fold |  |
| FO04 | Folds after a tab switch and after a reopen | own file | a609885 | Kate: not run | folds are kept across a tab switch; not after a reopen |  |
| TP01 | Open five documents, one after another | own file | 9b231d2, daeb57b | gvim tabs: same file in front | all tabs open and come to the front in order |  |
| TP02 | Switch to the next and previous tab, once | own file | 9b231d2, daeb57b | gvim tabs: same file in front | all tabs open and come to the front in order |  |
| TP03 | Hold Ctrl+Tab for three seconds | own file | 9b231d2, daeb57b | gvim tabs: same file in front | all tabs open and come to the front in order |  |
| TP04 | Click ten tabs quickly | own file | 9b231d2, 0cd04d3 | gvim: letters land in the last buffer | ten clicks 0.09 s apart, letters land in the last one clicked; before the fix the first went to the old document | #297 (closed) |
| TP05 | Type at once after a tab switch | own file | daeb57b | gvim `:b`: letters typed 0 ms after the switch land in the new buffer | the same, letter for letter in both files | #297 (closed) |
| TP06 | Place, selection and folds are kept across a tab switch | own file | a609885 | gvim: place kept, selection not | place, selection and folds kept | #282 (closed) |
| TP07 | Close a tab, with and without unsaved text | own file | 0cd04d3 | gvim: refuses without `!` | asks once with unsaved text; before the fix three times | #285 (closed) |
| TP08 | Close with the middle button and the cross | own file | 9b231d2 | Kate: not run | both close the tab |  |
| TP09 | Close all, close others | own file | 39b627c | Kate: not run | asks for the unsaved one, Escape leaves it open; Close others keeps the pinned tab, Close all closes it too |  |
| TP10 | Reopen the closed tab: text and place | own file | 9b231d2 | Kate: not run | text and place come back | #282 (closed) |
| TP11 | Move a tab by dragging; pin a tab | own file | 39b627c | Kate: not run | dragging moves it; a pinned tab goes to the front and stays there |  |
| TP12 | More tabs than the bar can hold | own file | 9b231d2 | Kate: not run | the bar scrolls |  |
| TP13 | Split the view to the right and below; close a pane | own file | 7600805 | gvim: not compared | both directions; closing gives the space back; the place was lost before the fix | #282 (closed) |
| TP14 | Drag the border between panes, slowly and quickly | talk | bea9597 | gvim: not run | slow drag 127 and 133 screens, longest standstill 26 and 43 ms; quick drag 21 screens, 31 ms |  |
| TP15 | Drag a tab to another pane | own file | 7600805 | Kate: not run | the tab moves to the other pane |  |
| TP16 | The same document in two panes: type in one, watch the other | own file | 7600805, bea2862 | gvim: both windows change | both panes change |  |
| TP17 | Scroll one pane while the other stays | own file | 7600805 | gvim: the other window stays | the other pane stays |  |
| TP18 | Tab context menu: copy path, copy ID, reveal, move | own file | 78c9c9b | Kate: not run | all entries as named |  |
| TP19 | Focus after closing a tab, a pane, a dialog, a menu | own file | 78c9c9b | no reference | after each of them letters land in the document in front | #274, #337, #342 (closed) |
| WI01 | Resize the window by dragging its corner, slowly and quickly | own file | 7600805 | gvim: text redrawn | 60 steps; text follows, nothing left behind |  |
| WI02 | Maximize and restore | own file | 7600805 | gvim: text redrawn | text drawn, letters land |  |
| WI03 | A narrow window and a very wide window | own file | 7600805 | gvim: wraps | 500×500 and 1600×1000: wraps; the sidebar keeps its width in the narrow window |  |
| WI04 | Full screen and back | own file | 7600805 | gvim has no full screen here | F11 in and out |  |
| WI05 | Minimize and bring back | own file | 7600805 | gvim: text redrawn | text drawn, letters land |  |
| WI06 | Zoom in, zoom out, reset, once and held | own file | 7600805, 39b627c | Kate: Ctrl+plus, Ctrl+minus, Ctrl+0 | as Kate; Ctrl+= did nothing before the fix; held 2 s it goes on | #359 (closed) |
| WI07 | Switch to another program and back, then type | own file | 39b627c | gvim: text drawn, letters land | text drawn, letters land at the old place |  |
| WI08 | Another window covers the app and goes away | own file | 39b627c | gvim: text drawn, letters land | text drawn, letters land at the old place |  |
| WI09 | Show and hide the sidebar | own file | 7600805 | Kate: not run | Ctrl+Shift+1 hides and shows it |  |
| WI10 | Drag the border of the sidebar | own file | 7600805 | Kate: not run | follows the pointer; the drag moved the caret in the text |  |
| WI11 | Distraction-free mode: in, type, scroll, out | own file | 7600805 | FocusWriter: bars hidden. gvim `scrolloff=999`: line in the middle | bars hidden; line in the middle |  |
| WI12 | Typewriter mode: type, move, scroll | own file | 7600805 | FocusWriter: bars hidden. gvim `scrolloff=999`: line in the middle | bars hidden; line in the middle |  |
| WI13 | Dark mode and back, with a long document open | own file | 7600805 | no reference | colours change at once |  |
| WI14 | File information panel | own file | 7600805 | no reference | Ctrl+Alt+S: no visible change |  |
| WI15 | A new window; the same document in both; type in one | own file | 7600805 | gvim: two programs, a warning | both windows show the letters |  |
| WI16 | Close the window with unsaved text | own file | 9c2228f | gvim: refuses | asks |  |
| WI17 | Reload the window | own file | 7600805 | no reference | text and tabs come back |  |
| WI18 | Developer tools and logs open and close | own file | 39b627c, 48f9354 | no reference | developer tools open in a window of their own, closing by the menu not seen; the shortcut for the log opens nothing |  |
| FI01 | New Markdown, TeX, YAML and JSON file | own file | 1006e46, 39b627c | gvim `:e name` | a dialog with a time as name; it did not offer the folder of the open document before the fix | #358 (closed) |
| FI02 | New folder | own file | 39b627c | PCManFM: not run | nothing happens until a folder was clicked; the name typed lands in the document | #366 (open) |
| FI03 | Open a file by dialog, from the command line and from a file manager | own file | 1006e46, a609885 | gvim: opens | dialog, command line and second start open it |  |
| FI04 | From the open command to readable text; to text that takes a letter; to finished drawings | own file, books | 7600805 | gvim: text 156 / 129 ms, letter 184 / 154 ms after the command | start of the app: window 1.45 s, text 2.77 s, letter 2.88 s. Opening from the running app: see SC23 in the table of times |  |
| FI05 | Type before the document has finished loading | books | 39b627c | gvim keeps letters typed ahead | 15 letters typed straight after the Enter of "Go to file": all in the book, in order |  |
| FI06 | Open a recent file; clear the recent files | own file | 39b627c | no reference | newest first; a pick opens it; Clear empties the list |  |
| FI07 | Open a file by the launcher (Go to file) | own file, talk | 2ef76d6, 1006e46 | no reference | 0.05 s; in the large workspace the first opening took 14 to 15 s before the fix; pictures, .tex, .yaml and .json are not listed | #310, #316, #332 (closed) |
| FI08 | Previous and next file | own file | bea9597 | gvim Ctrl+O, Ctrl+I | the commands go back and forward through places, not files | #312 (closed) |
| FI09 | Open a workspace, close a workspace, two workspaces at once | own file | 39b627c | no reference | a second workspace stands beside the first; closing removes it |  |
| FI10 | Save | own file | 1006e46, 9c2228f | gvim: bytes equal the text | bytes equal the text; a file that was not UTF-8 was destroyed before the fix | #308 (closed) |
| FI11 | Hold Ctrl+S, or press it after every word | own file | 1006e46 | gvim: text right | text right, no letter lost |  |
| FI12 | Save all; save all and close | own file | 39b627c | Kate: not run | writes all three; "and close" closes all tabs |  |
| FI14 | The saved bytes equal the text shown: line ends, last line, encoding | own file | 1006e46, 9c2228f | gvim: bytes equal the text | bytes equal the text; a file that was not UTF-8 was destroyed before the fix | #308 (closed) |
| FI15 | A file with CRLF line ends, a byte order mark, tabs, no final newline | own file | 1006e46 | gvim: keeps all four | keeps all four; the heading behind a byte order mark is not drawn |  |
| FI16 | Autosave | own file | bea2862 | no reference | written 5.03 s after the last letter; nothing is lost |  |
| FI17 | Rename a file in the app: tree, title bar and menu | own file | 1006e46 | no reference | tree and tab follow | #283 (closed) |
| FI18 | Duplicate a file | own file | 9092f98 | no reference | makes "Copy of b.md" |  |
| FI19 | Delete a file: question, trash | own file | 9092f98, daeb57b | no reference | asks; Escape keeps it; Enter moves it to the trash |  |
| FI20 | Move a file to another folder by dragging | own file | 9092f98, daeb57b | PCManFM: drop anywhere on the row | drop anywhere on the row; before the fix on part of the row only | #334 (closed) |
| FI21 | Copy path, copy filename, reveal in the file browser | own file | 9092f98, 78c9c9b | no reference | as named |  |
| FI22 | Properties of a file and a folder | own file | 9092f98, 78c9c9b | no reference | as named |  |
| FI23 | Hide and unhide a file or folder; edit the file filters | own file | 9092f98, 78c9c9b | no reference | as named |  |
| FI24 | Import files | own file | 2ef76d6, 71ba8b4 | pandoc: the same Markdown | HTML and Word become Markdown; the files are not opened; the dialog is titled "Import directory"; its file filter hid the files before the fix | #351 (closed) |
| FI25 | Add a file to a Quarto book | own file | 4147a82 | no reference | the file is added to the list of chapters |  |
| FI26 | A read-only file; a full disk; a file without permission | own file | 48f9354 | gvim: E212, text stays | a full disk: message, the text stays. Write protection has no effect here because the session runs as root |  |
| FI27 | Open a 2 MB file twice in turn | books | a609885 | gvim: not run | opens twice, place kept |  |
| FI28 | Open an image, a PDF, a file of an unknown kind | own file | 9092f98 | no reference | picture and PDF open; from outside a picture or unknown file does nothing, without a message |  |
| FI29 | Close and reopen a document: the place in the text | own file | a609885 | gvim viminfo: place kept | place kept | #282 (closed) |
| EX01 | Another program changes the open file, no unsaved text here | own file | 1006e46, 9c2228f | gvim: asks, or reads it with autoread | shows the new text; the document emptied before the fix | #311 (closed) |
| EX02 | Another program changes the open file, unsaved text here | own file | 0cd04d3, daeb57b | gvim: W12, asks | asks; Ctrl+S overwrote it and "load from disk" discarded the text, before the fixes | #273, #345 (closed) |
| EX03 | Another program appends to the file every second while one types here | own file | 7600805 | gvim: no letter lost, warns | no letter lost after the fix | #309 (closed) |
| EX04 | Another program renames or deletes the open file | own file | 1006e46 | gvim: text stays, E211 | text stays with a message |  |
| EX05 | Git switches a branch under the workspace | own file | 1006e46 | no reference | tree and text follow |  |
| EX06 | Many files appear in the workspace at once | own file | 1006e46, bea9597 | no reference | 400 files appear; a file added while the folder was read was never listed before the fix | #316 (closed) |
| XP01 | Export to PDF, first time and again | own file, talk | 9092f98 | latexmk 10.9 / 11.1 s | 8.0 / 7.8 s (small file with TikZ); talk `main.md` 31.8 s on 9b231d2; the exported dissertation stops at an input file that is not there, as with pandoc | #303, #336, #355 (closed) |
| XP02 | Type, scroll and switch tabs while the export runs | own file | 9092f98 | gvim with pdflatex beside it: 17 / 118 ms | 336 letters during the export, 30 / 114 ms |  |
| XP03 | Export to HTML, Word and LaTeX | own file | 9092f98 | pandoc: same text | HTML 0.3 to 0.8 s, Word 0.4 to 1.0 s, OpenDocument 0.9 s | #302, #357 (closed) |
| XP04 | Export with an error in the text | own file | 71ba8b4 | latexmk: file and line | file and line; before the fix no place | #337, #355 (closed) |
| XP05 | Export with an undefined citation or reference | own file | 9092f98 | latexmk: `??` and a warning | `??`; the message says that the keys are shown | #336 (closed) |
| XP06 | Cancel an export and its save dialog | own file | 2ef76d6 | no reference | Escape in the folder dialog ends it silently; a running export cannot be stopped |  |
| XP07 | The PDF opens; export again while it is open | own file | 9092f98 | Gummi draws into the same view | each export opens another window of the viewer |  |
| XP08 | Export a project; export a Quarto book | own file | 78c9c9b | no reference | a project exports to HTML in 1 s and its folder opens. A Quarto book was not exported: Quarto is not installed |  |
| XP09 | Print | own file | 2ef76d6 | Mousepad: not run | window after 0.85 s, page by 6 s |  |
| SB01 | Scroll the file tree of a large workspace | talk | 9092f98 | no reference | 60 steps of the wheel, longest standstill 30 ms |  |
| SB02 | Expand and collapse folders, quickly | own file | 9092f98, 48f9354 | no reference | as named; in the filter field Enter opens nothing and Escape does not clear it |  |
| SB03 | Move in the tree with arrows, Enter, typing a name | own file | 9092f98 | no reference | after a click in the tree the keys do nothing there | #274 (closed) |
| SB04 | Sort, group and display options of the explorer | own file | 9092f98, 48f9354 | no reference | as named; in the filter field Enter opens nothing and Escape does not clear it |  |
| SB05 | Filter files by name | own file | 9092f98, 48f9354 | no reference | as named; in the filter field Enter opens nothing and Escape does not clear it |  |
| SB06 | The tree follows the active document | own file | 9092f98 | no reference | follows |  |
| SB07 | Table of contents: long list, scroll, click, follows the caret | own file | 48f9354, daeb57b | no reference | scrolls, follows the caret; a click puts the caret before the heading's marks; dragging a heading tore subsections before the fix | #289, #348 (closed) |
| SB08 | References view, related files view | own file | 2ef76d6 | no reference | both list what the files hold; related files missed some before the fix | #349 (closed) |
| SB09 | Switch between the sidebar views quickly | own file | a609885 | no reference | the last view pressed is shown |  |
| WS01 | Search all files for a word, a phrase, a regular expression | talk | 1006e46 | no reference | 400 results within 1 s |  |
| WS02 | Type more letters while the search runs; stop it | own file | a609885 | no reference | the last word typed is searched; a result opens with its match selected, so the next letter replaces it | #306 (closed) |
| WS03 | Open a result; go through results | own file | a609885 | no reference | the last word typed is searched; a result opens with its match selected, so the next letter replaces it | #306 (closed) |
| WS04 | Filter by folder and file; dismiss a result; replace in files | own file | a609885, 48f9354 | no reference | filters, dismisses and replaces; the files hold the new word |  |
| WS05 | The command launcher: open, type, run, cancel | own file | 0cd04d3, 9c2228f | no reference | letters typed at once land in the field; Escape returns to the text; an entry opened the shortcut settings in place of running, before the fix | #301, #313 (closed) |
| WS06 | Run a recipe of the justfile from the launcher | own file | a609885 | no reference | recipes run from "Run recipe"; their names are not found from the launcher's first field |  |
| WS07 | Open the launcher and type at once | own file | 0cd04d3, 9c2228f | no reference | letters typed at once land in the field; Escape returns to the text; an entry opened the shortcut settings in place of running, before the fix | #301, #313 (closed) |
| PR01 | Problems appear and go while typing | own file | 7600805 | no reference | wrong words underlined within 2 s, gone after the correction |  |
| PR02 | Open the Problems view, scroll, click a problem | own file | 9c2228f | no reference | a click goes to the place; the view lists errors without the spelling errors that the status bar counts |  |
| PR03 | Hover a mark; use its fix | own file | 497c5fc, 9c2228f | no reference | hover text with a button for the fix; F8 opens it by keyboard |  |
| PR04 | Fix All: preview, apply, undo | own file | 9c2228f | no reference | the launcher's command applies all fixes; one undo takes them back |  |
| PR06 | A wrong word is marked; right click; take a suggestion; add it to the dictionary | own file | 78c9c9b | Writer: not run | the suggestion replaces the word and the letters go on behind it; the first versions selected the word and mixed the menu's order | #325, #326 (closed) |
| PR07 | Type while a long document is checked | dissertation | 497c5fc | gvim: 25 / 77 to 125 ms at the same pace | 30 / 83 ms while the lint ran | #270 (closed) |
| AN01 | Annotate a selection; answer; resolve; delete | own file | 7600805 | Writer: not run | as named; the mark moves with its text |  |
| AN02 | Show and hide the annotations panel | own file | 7600805 | Writer: not run | as named; the mark moves with its text |  |
| AN03 | Type before and inside an annotated passage | own file | 7600805 | Writer: not run | as named; the mark moves with its text |  |
| AN04 | An outside edit under review: accept, reject, accept all, next and previous | own file, dissertation | daeb57b, 2ef76d6 | no reference | right; undo takes an answer back after the fix. Dissertation with 40 changes: shown after 1.5 s, accept all 125 to 849 ms | #346, #347 (closed) |
| AN05 | Type, scroll and save while a review is open | dissertation | 2ef76d6 | no reference | typing 25 to 26 / 34 to 37 ms; held Backspace 75 to 83 screens in 2 s; wheel 99 screens, longest standstill 46 ms |  |
| AN06 | Compare two versions or files | talk | 2ef76d6 | gvim diff: wheel 87 screens, longest standstill 39 ms | opens after 137 to 140 ms; wheel 30 to 34 screens, longest 77 to 100 ms. The dialog blurs the text behind it, which costs more here without a graphics card |  |
| ST01 | Each item of the status bar, clicked quickly in turn | own file | 7600805 | Kate: line and column open "Go to line" | menus open and close; line and column do nothing |  |
| ST02 | Word and character count while typing | own file | 9c2228f | no reference | follows while typing |  |
| ST03 | Readability mode | own file | 71ba8b4 | no reference | colours within 0.5 s after the fix | #353 (closed) |
| ST04 | Pomodoro timer: start, end, sound | own file | 2ef76d6, 9c2228f | no reference | open and work; the sound was not heard, the machine has none |  |
| ST05 | Notification centre | own file | 2ef76d6, 9c2228f | no reference | open and work; the sound was not heard, the machine has none |  |
| ST06 | Pandoc quick reference: open, search, insert | own file | 9c2228f, a609885 | no reference | open; links to websites were not followed |  |
| ST07 | Assets manager | own file | 48f9354 | no reference | works; the button "Open snippet file" stands on three lines |  |
| ST08 | Tags manager | own file | 9c2228f, a609885 | no reference | open; links to websites were not followed |  |
| ST09 | Statistics window | own file | 9c2228f, a609885 | no reference | open; links to websites were not followed |  |
| ST10 | Project properties | own file | 78c9c9b | no reference | works |  |
| ST11 | Log viewer | own file | 48f9354 | no reference | opens from the menu; its shortcut opens nothing |  |
| ST12 | Update window | own file | a609885 | no reference | opens with "Last checked: never"; the address it asks was refused to this machine |  |
| ST13 | About; documentation; tutorial; support and website links | own file | 9c2228f, a609885 | no reference | open; links to websites were not followed |  |
| ST14 | First start with no settings (onboarding) | own file | 71ba8b4 | no reference | a window "Hello!" with "Skip" and "Start setup"; white for about 1 s, text within 4 s more; "Thank your for choosing"; the pages behind "Start setup" not run |  |
| ST15 | Import a translation and a dictionary; clear the FSAL cache | own file | 2ef76d6 | no reference | a translation is taken with a system notice only; "Import dictionary" opens an empty folder |  |
| ST16 | Open the preferences, search, change, close | own file | 48f9354 | no reference | opens, searches, changes, closes |  |
| ST17 | Change a shortcut and use it | own file | 48f9354 | no reference | the new shortcut works; a bare letter is accepted as one |  |
| BG01 | Type while a TikZ picture is being drawn | talk | 497c5fc | gvim with pdflatex beside it: 16 to 17 / 118 ms | 22 / 33 ms |  |
| BG02 | Type while the workspace is being read after a start | talk, dissertation | 497c5fc | gvim: 25 / 77 to 125 ms at the same pace | talk 24 / 77 ms; dissertation 30 / 83 ms |  |
| BG03 | Type while the lint of a long document runs | dissertation | 497c5fc | gvim: 25 / 77 to 125 ms at the same pace | 30 / 83 ms; after 31 s 28 / 56; after 48 s 27 / 35 |  |
| BG04 | Type while Flowmark formats | dissertation | 497c5fc | gvim: 25 / 77 to 125 ms at the same pace | 29 / 39 ms |  |
| BG05 | Type while a workspace search runs | talk | 497c5fc | gvim: 25 / 77 to 125 ms at the same pace | 28 / 55 ms |  |
| BG06 | Type while another document loads in the other pane | own file | 497c5fc | no reference | 60 letters, 23 / 180 ms, none lost |  |
| BG07 | Type while the citation library loads | dissertation | 2ef76d6 | no reference | 30 / 55 ms, alone 27 / 75 ms |  |
| BG08 | Type while the machine is busy with a LaTeX build outside the app | dissertation | 2ef76d6 | gvim: 29 / 32 alone, with pdflatex beside it 17 / 118 ms in an earlier run | 27 / 52 ms, alone 31 / 51 ms |  |
| BG09 | Scroll while each of these runs | talk, dissertation | 497c5fc, 2ef76d6 | no reference | 30 steps while the folder is read 64 screens, longest 49 ms; during a search 69, 40; while the library loads (dissertation) 241 screens in 3.3 s, 54 |  |
| BG10 | Click and select while each of these runs | dissertation | 2ef76d6 | gvim: clicks 6 / 17 and 5 / 17 ms; drag 115 and 89 screens | clicks 34 / 39 ms; drag 94 screens (alone), 87 (during a LaTeX build), longest 21 ms |  |
| LS01 | Start the app: until a window, until text, until a letter is taken | own file | 7600805 | gvim: window 139 / 107, text 156 / 129, letter 184 / 154 ms. Gummi: window 312 / 304 ms. Kate: window 592 to 624 ms | window 1.45 s, text 2.77 s, letter 2.88 s |  |
| LS02 | Start with ten tabs restored | own file, talk | 9c2228f, 497c5fc | no reference | ten tabs come back with their places; quitting asks for unsaved text |  |
| LS03 | Quit with unsaved text and with a new unnamed file | own file, talk | 9c2228f, 497c5fc | no reference | ten tabs come back with their places; quitting asks for unsaved text |  |
| LS04 | Start again: tabs, place in the text, window size | own file, talk | 9c2228f, 497c5fc | no reference | ten tabs come back with their places; quitting asks for unsaved text |  |
| LS05 | The app is killed; start again: unsaved text | own file | 7600805, 497c5fc | gvim: swap file | killed: the unsaved text is back at the next start |  |
| LS07 | Leave the app idle: processor use | talk | 497c5fc | gvim: 0.2, 0, 0 % of one core | 6.8, 4.7, 4.5 % of one core |  |
| LS08 | Start the app a second time while it runs | own file | 7600805 | no reference | opens the file as a tab of the running app |  |
| MO01 | Vim mode: insert, normal, visual; `dd`, `ciw`, `.`, `/`, `u`, `:w` | own file | 9c2228f | gvim: 36 commands | same text in all but two: `>` uses 4 spaces, `G` goes to the empty place behind the last line end; `cw` on an empty line went wrong before the fix | #314 (closed) |
| MO02 | Vim mode: hold `j` and `k`; Ctrl+D, Ctrl+F, `gg`, `G`, `zz` | dissertation | bea9597 | gvim: see the table of Vim keys | see the table of Vim keys; Ctrl+F opens the search | #315 (closed) |
| MO03 | Vim mode with rendered formulas: move into, change, leave | dissertation | bea9597 | gvim: same text | same text; `:N` into a table went wrong before the fix | #315 (closed) |
| MO04 | Vim mode: marks, registers, macros, counts, block mode | own file | 9c2228f | gvim: 36 commands | same text in all but two: `>` uses 4 spaces, `G` goes to the empty place behind the last line end; `cw` on an empty line went wrong before the fix | #314 (closed) |
| MO05 | Emacs mode: the usual moves and kills | own file | 9c2228f | GNU Emacs: 20 commands | 18 the same; Alt+T and Alt+C do nothing; Ctrl+P, Ctrl+Shift+P and Ctrl+Shift+F do not open the launcher, Go to file and the search in this mode |  |
| PF03 | general: Application language | own file | 71ba8b4 | Kate: not run | German: about half of the words stay English |  |
| PF04 | general: Autosave | own file | bea2862 | Kate: not run | the file is written 5.03 s after the last letter |  |
| PF05 | general: Format Markdown on save | own file | bea2862, 2ef76d6 | Kate: not run | formats on Ctrl+S; letters typed straight on keep their order after the fix | #338 (closed) |
| PF06 | general: Default image folder | own file | bea2862 | Kate: not run | a pasted picture is saved in the folder named |  |
| PF08 | general: Always load remote changes to the current file | own file | bea2862 | Kate: not run | off: a yellow bar asks; on: the new text is taken |  |
| PF09 | general: Avoid opening files in new tabs if possible | own file | bea2862 | Kate: not run | works as named |  |
| PF11 | general: Files kept in the "Recently opened files" and "Recently edited files" lists | own file | bea2862 | Kate: not run | works as named |  |
| PF12 | appearance: Dark mode | own file | 497c5fc | Kate: not run | works as named |  |
| PF13 | appearance: Schedule dark mode automatically | own file | bea2862 | Kate: not run | works as named |  |
| PF14 | appearance: Start dark mode at | own file | bea2862 | Kate: not run | works as named |  |
| PF15 | appearance: End dark mode at | own file | bea2862 | Kate: not run | works as named |  |
| PF16 | appearance: Editor Theme | own file | 497c5fc | Kate: not run | works as named |  |
| PF17 | appearance: Custom CSS | own file | bea2862 | Kate: not run | works as named |  |
| PF18 | appearance: Open CSS editor | own file | bea2862 | Kate: not run | works as named |  |
| PF19 | editor: Input mode | own file | 9c2228f, bea9597 | Kate: not run | see the MO rows | #314, #315 (closed) |
| PF22 | editor: Choose between preview mode ("WYSIWYG) or raw mode ("WYSIWYM"). | own file | 497c5fc | Kate: not run | works as named |  |
| PF23 | editor: Render citations | own file | 497c5fc | Kate: not run | works as named |  |
| PF25 | editor: Render images | own file | 497c5fc | Kate: not run | works as named |  |
| PF26 | editor: Render links | own file | 497c5fc | Kate: not run | works as named |  |
| PF27 | editor: Render formulae | own file | 497c5fc | Kate: not run | works as named |  |
| PF28 | editor: Render tasks | own file | 497c5fc | Kate: not run | works as named |  |
| PF29 | editor: Hide heading characters | own file | 497c5fc | Kate: not run | works as named |  |
| PF30 | editor: Render emphasis | own file | 497c5fc | Kate: not run | works as named |  |
| PF31 | editor: Render pandoc divs and spans | own file | 497c5fc | Kate: not run | works as named |  |
| PF32 | editor: Render horizontal rules | own file | 497c5fc | Kate: not run | works as named |  |
| PF33 | editor: Show Markdown syntax when the cursor is adjacent or inside an element | own file | 497c5fc | Kate: not run | no change was seen on the screen |  |
| PF34 | editor: Default Formatting Characters | own file | bea2862 | Kate: not run | works as named |  |
| PF35 | editor: Table Editor | own file | 497c5fc | Kate: not run | works as named |  |
| PF37 | editor: Mute non-focused lines in distraction-free mode | own file | bea2862 | Kate: not run | lines without the caret are paler in distraction-free mode |  |
| PF39 | editor: Show character count instead of word count | own file | 497c5fc | Kate: not run | no change was seen on the screen |  |
| PF41 | editor: Readability Algorithm | own file | 71ba8b4 | Kate: not run | see ST03 | #353 (closed) |
| PF43 | editor: Restrict width to % | own file | 497c5fc | Kate: not run | works as named |  |
| PF44 | editor: Restrict height to % | own file | 71ba8b4 | Kate: not run | works as named |  |
| PF46 | editor: Font size in pixels | own file | 497c5fc | Kate: not run | works as named |  |
| PF48 | editor: Tab size (in number of spaces) | own file | 71ba8b4 | Kate: not run | works as named |  |
| PF49 | editor: Indent using tabs instead of spaces | own file | bea2862 | Kate: not run | works as named |  |
| PF50 | editor: Always indent the current line when pressing Tab | own file | bea2862 | Kate: not run | works as named |  |
| PF52 | editor: Suggest emojis during autocompletion | own file | bea2862 | Kate: not run | works as named |  |
| PF54 | editor: Show line numbers for Markdown files | own file | 497c5fc | Kate: not run | works as named |  |
| PF55 | editor: Highlight whitespace | own file | 497c5fc | Kate: not run | works as named |  |
| PF57 | editor: Accept autocomplete suggestion with Enter | own file | bea2862 | Kate: not run | works as named |  |
| PF58 | editor: Accept autocomplete suggestion with Tab | own file | bea2862 | Kate: not run | works as named |  |
| PF59 | editor: Automatically close matching character pairs | own file | 497c5fc | Kate: not run | works as named |  |
| PF61 | file-manager: Show file information | own file | 497c5fc | Kate: not run | no change was seen on the screen |  |
| PF62 | file-manager: Show folders above files | own file | 497c5fc | Kate: not run | works as named |  |
| PF64 | file-manager: Title if applicable | own file | 497c5fc | Kate: not run | works as named |  |
| PF65 | file-manager: Display Markdown file extensions | own file | 497c5fc | Kate: not run | works as named |  |
| PF69 | file-manager: Filename sorting | own file | bea2862 | Kate: not run | works as named for one of its choices; the others were not tried |  |
| PF70 | file-manager: When sorting documents… | own file | bea2862 | Kate: not run | works as named |  |
| PF72 | file-manager: Sort workspaces manually | own file | bea2862 | Kate: not run | no change was seen with one workspace |  |
| PF74 | file-manager: Require two steps to collapse workspaces | own file | bea2862 | Kate: not run | no change was seen with one workspace |  |
| PF76 | citations: How would you like autocomplete to insert your citations? | own file | bea2862 | Kate: not run | inserts `@key` or `[@key]` as chosen |  |
| PF77 | citations: Citation database (CSL JSON or BibTex) | own file | bea2862 | Kate: not run | works as named |  |
| PF78 | citations: CSL style of the editor and of the Pandoc exports (optional; not the PDF recipe) | own file | bea2862 | Kate: not run | works as named |  |
| PF83 | import-export: Automatically open successfully exported files | own file | bea2862 | Kate: not run | works as named |  |
| PF84 | import-export: Preserve highlighted text on export | own file | bea2862, 39b627c | Kate: not run | HTML and Word follow it; the PDF prints the equals signs in both settings | #365 (open) |
| PF85 | import-export: Remove tags from files when exporting | own file | bea2862, 39b627c | Kate: not run | did nothing before the fix; now the tags are removed | #356 (closed) |
| PF87 | import-export: Destination folder for exported files | own file | bea2862, 39b627c | Kate: not run | the choice "folder of the document" works; its entry for internal links did nothing before the fix | #356 (closed) |
| PF90 | import-export: HTML template (HTML, reveal.js) | own file | bea2862 | Kate: not run | works as named |  |
| PF91 | import-export: LaTeX template (LaTeX, PDF, Beamer) | own file | bea2862 | Kate: not run | works as named |  |
| PF93 | import-export: Enabled export filters | own file | bea2862 | Kate: not run | works as named |  |
| PF95 | snippets: Snippets file | own file | bea2862 | Kate: not run | works as named |  |
| PF101 | spellchecking: Select the languages for which you want to enable automatic spell checking. | own file | 71ba8b4 | Kate: not run | works as named |  |
| PF106 | spellchecking: Primary completion file | own file | bea2862 | Kate: not run | works as named |  |
| PF107 | spellchecking: Additional completion files | own file | bea2862 | Kate: not run | works as named |  |
| PF108 | spellchecking: Open primary completion file | own file | bea2862 | Kate: not run | works as named |  |
| PF121 | zettelkasten: Pattern for generating new IDs | own file | 71ba8b4 | Kate: not run | works as named |  |
| PF122 | zettelkasten: Pattern to detect Zettelkasten IDs | own file | 71ba8b4 | Kate: not run | works as named |  |
| PF124 | zettelkasten: Always use the file title as label for internal links | own file | bea2862 | Kate: not run | works as named |  |
| PF125 | zettelkasten: Use the file ID as link target if possible | own file | bea2862 | Kate: not run | works as named |  |
| PF126 | zettelkasten: Start a full-text search when following internal links | own file | bea2862 | Kate: not run | works as named |  |
| PF129 | autocorrect: Autocorrect: Replacement Table | own file | bea2862 | Kate: not run | works as named |  |
| PF130 | autocorrect: Replace parts of words | own file | bea2862 | Kate: not run | works as named |  |
| PF131 | autocorrect: Magic Quotes | own file | 497c5fc | Kate: not run | works as named |  |
| PF132 | autocorrect: Double/Primary Quotes | own file | 497c5fc | Kate: not run | works as named |  |
| PF133 | autocorrect: Single/Secondary Quotes | own file | 497c5fc | Kate: not run | works as named |  |
| PF136 | advanced: Pattern for new file names | own file | bea2862, 39b627c | Kate: not run | works as named; the new file now goes into the folder of the open document | #358 (closed) |
| PF137 | advanced: Automatically create new files without asking for confirmation. | own file | bea2862 | Kate: not run | works as named |  |
| PF139 | advanced: Use native window appearance | own file | bea2862 | Kate: not run | works as named |  |
| PF141 | advanced: Zoom behavior | own file | bea2862, 39b627c | Kate: not run | Ctrl+= did nothing before the fix; the choice "font size of the editor" was not tried | #359 (closed) |
| PF146 | advanced: Activate watchdog polling | own file | bea2862 | Kate: not run | a change from outside shows after 15.01 s with a wait of 15 s |  |
| PF147 | advanced: Time to wait before writing a file is considered done (in ms) | own file | bea2862 | Kate: not run | a change from outside shows after 15.01 s with a wait of 15 s |  |
| PF151 | advanced: Enable debug mode | own file | bea2862 | Kate: not run | works as named |  |

## Rows not run

| Id | Action | Reason |
| --- | --- | --- |
| TY20 | Split the line at the caret (Ctrl+O on macOS) | macOS key |
| TY29 | Compose text with an input method and commit it | no input method is installed on the machine |
| TY30 | Transpose two characters (Ctrl+T on macOS keymap) | macOS key |
| DE10 | Delete to the line end (Ctrl+K on macOS) | macOS key |
| SC11 | Scroll by touch pad in small steps (smooth events) | the test's pointer sends whole notches, no touch pad events |
| RE17 | Open the visual TikZ editor on a figure, change it, return | the external TikZ editor is not installed |
| CO11 | Expand a QuickTeX keyword in text and inside a formula, then Space | the QuickTeX plugin of the author's Neovim is not on the machine |
| CO12 | Type a whole paragraph of mathematics with QuickTeX at full speed | the QuickTeX plugin of the author's Neovim is not on the machine |
| WI19 | A second screen with another scale factor | one screen only |
| WI20 | Hide the app (macOS) | macOS only |
| PR05 | Ignore a rule | exists for LanguageTool messages only, whose server was refused to this machine |
| PR08 | LanguageTool: check, suggestion, ignore | the LanguageTool server was refused to this machine |
| LS06 | Edit for an hour: does typing get slower, does memory grow | an hour of editing was not run; the longest run is TY35, two minutes |
| LS09 | Suspend and wake the machine | a container cannot be suspended |
| MO06 | Right-to-left writing direction | the preferences page has no field for it |
| PF01 | general: Updates | a heading of the page, nothing to set |
| PF02 | general: Automatically check for updates | would ask an address that was refused to this machine |
| PF07 | general: Behavior | a heading of the page, nothing to set |
| PF10 | general: Command launcher | looked at only |
| PF20 | editor: Writing direction | the preferences page has no field for it |
| PF21 | editor: Markdown rendering | a heading of the page, nothing to set |
| PF24 | editor: Render iframes | the address of the frame was refused to this machine |
| PF36 | editor: Distraction-free mode | a heading of the page, nothing to set |
| PF38 | editor: Word counter | a heading of the page, nothing to set |
| PF40 | editor: Readability mode | a heading of the page, nothing to set |
| PF42 | editor: Image size | a heading of the page, nothing to set |
| PF45 | editor: Font size | a heading of the page, nothing to set |
| PF47 | editor: Indentation | a heading of the page, nothing to set |
| PF51 | editor: Snippets | a heading of the page, nothing to set |
| PF53 | editor: Other settings | a heading of the page, nothing to set |
| PF56 | editor: Show link previews | the address of the preview was refused to this machine |
| PF60 | file-manager: Display mode | a heading of the page, nothing to set |
| PF63 | file-manager: Markdown document name display | a heading of the page, nothing to set |
| PF66 | file-manager: File filters | a heading of the page, nothing to set |
| PF67 | file-manager: Edit file filters… | looked at only |
| PF68 | file-manager: Time display and sorting | a heading of the page, nothing to set |
| PF71 | file-manager: Workspace sorting | a heading of the page, nothing to set |
| PF73 | file-manager: Collapse Workspaces Behavior | a heading of the page, nothing to set |
| PF75 | citations: Citations | a heading of the page, nothing to set |
| PF79 | import-export: Import and export profiles | a heading of the page, nothing to set |
| PF80 | import-export: Open import profiles editor | looked at only |
| PF81 | import-export: Open export profiles editor | looked at only |
| PF82 | import-export: Export settings | a heading of the page, nothing to set |
| PF86 | import-export: Internal links | a heading of the page, nothing to set |
| PF88 | import-export: Export items | a heading of the page, nothing to set |
| PF89 | import-export: Export templates | a heading of the page, nothing to set |
| PF92 | import-export: Export filters | a heading of the page, nothing to set |
| PF94 | snippets: Snippets | a heading of the page, nothing to set |
| PF96 | snippets: QuickTeX configuration | a heading of the page, nothing to set |
| PF97 | snippets: QuickTeX plugin directory | looked at only |
| PF98 | snippets: Open snippets editor | looked at only |
| PF99 | snippets: Open phrase completion dictionary | looked at only |
| PF100 | spellchecking: Spellchecking | a heading of the page, nothing to set |
| PF102 | spellchecking: Install Dictionaries | looked at only |
| PF103 | spellchecking: Open dictionary folder | looked at only |
| PF104 | spellchecking: User Dictionary | a heading of the page, nothing to set |
| PF105 | spellchecking: Prose completion dictionaries | a heading of the page, nothing to set |
| PF109 | spellchecking: LanguageTool | a heading of the page, nothing to set |
| PF110 | spellchecking: Strictness | needs LanguageTool, whose server was refused to this machine |
| PF111 | spellchecking: Interpret English as | needs LanguageTool, whose server was refused to this machine |
| PF112 | spellchecking: Interpret German as | needs LanguageTool, whose server was refused to this machine |
| PF113 | spellchecking: Interpret Portuguese as | needs LanguageTool, whose server was refused to this machine |
| PF114 | spellchecking: Interpret Catalan as | needs LanguageTool, whose server was refused to this machine |
| PF115 | spellchecking: LanguageTool Provider | needs LanguageTool, whose server was refused to this machine |
| PF116 | spellchecking: Custom server address | needs LanguageTool, whose server was refused to this machine |
| PF117 | spellchecking: LanguageTool Username | needs LanguageTool, whose server was refused to this machine |
| PF118 | spellchecking: LanguageTool API key | needs LanguageTool, whose server was refused to this machine |
| PF119 | spellchecking: LanguageTool: Disabled rules | needs LanguageTool, whose server was refused to this machine |
| PF120 | zettelkasten: Zettelkasten IDs | a heading of the page, nothing to set |
| PF123 | zettelkasten: Internal links | a heading of the page, nothing to set |
| PF127 | zettelkasten: Zettelkasten folder | a heading of the page, nothing to set |
| PF128 | autocorrect: Autocorrect | a heading of the page, nothing to set |
| PF134 | advanced: Beta releases | a heading of the page, nothing to set |
| PF135 | advanced: Notify me about beta releases | looked at only |
| PF138 | advanced: Appearance | a heading of the page, nothing to set |
| PF140 | advanced: Enable window vibrancy | macOS only |
| PF142 | advanced: File Treatment | a heading of the page, nothing to set |
| PF143 | advanced: Edit file filters… | looked at only |
| PF144 | advanced: Iframe rendering whitelist | the address of the frame was refused to this machine |
| PF145 | advanced: Watchdog polling | a heading of the page, nothing to set |
| PF148 | advanced: Deleting items | a heading of the page, nothing to set |
| PF149 | advanced: Delete items irreversibly if moving them to trash fails | looked at only |
| PF150 | advanced: Debug mode | a heading of the page, nothing to set |

## Noticed beside the rows, without an issue

Things that are odd or cost a step. None has an issue, and no reference was
run for most of them.

- **Caret:** it fades out from about 0.36 to 0.77 s after an arrow key.
- **Undo** of a document is empty after its tab was closed. Redo is
  Ctrl+Shift+Z only, as in Kate; Ctrl+Y does nothing.
- **Typing over a selection:** `*` and `$` replace the selected word, `(`
  goes around it.
- **No caret column and no rectangular selection;** no selection over several
  cells of a table.
- **Outline:** after a click the caret stands before the marks of the heading,
  so that the next letter breaks it.
- **Workspace search:** a result opens with its match selected, so that the
  next letter replaces it; the old search word is not selected when the view
  opens; no key goes from the field to the results.
- **Find bar:** "? of 7" until a match is chosen; "replace all" with the same
  word says that it replaced; Tab goes from the search field to "next" and not
  to the replace field.
- **File tree:** no keys after a click; a clicked folder stays marked beside
  the open file; the filter field ignores Enter and Escape.
- **Launcher:** does not find names of recipes, citation keys, "create label",
  "export pdf" or the log; shows unrelated rows for any word.
- **Completion:** each macro of the author's files stands twice; `\frac` comes
  without braces; nothing for paths in `![](…)`.
- **A label defined in two documents of the workspace:** all its references
  stay source text, also in the document that holds a definition, while an
  export of that document prints the number. The Problems view and F8 name the
  two files; the reference itself says nothing when the pointer rests on it.
- **Citations:** unknown keys are blue for some seconds and then red; the card
  of a citation stays over the line above while one types there.
- **Status bar:** line and column cannot be pressed; the counts do not follow
  a selection; its items move by about 300 pixels when the check of the
  workspace starts and ends.
- **Problems view** leaves out the spelling errors that the status bar counts.
- **Readability colours** mark easy and hard sentences in the same green.
- **Messages:** several equal ones about saving stand over each other.
- **Dialogs:** "Import files…" opens a dialog titled "Import directory"; the
  imported file is not opened; "Import dictionary" opens an empty folder; the
  label dialog writes `sec:` twice when one types it.
- **Exports:** a running export cannot be stopped; each one opens a further
  window of the viewer; a project export opens its folder although opening is
  switched off; the warning for an undefined reference says that the key is
  shown, and the PDF has `??`.
- **Wheel:** has no effect until it rests when it is turned within 30 ms after
  a dialog closes. Ctrl+wheel does not zoom.
- **Drawing:** the heading behind a byte order mark, grid tables, super- and
  subscript, raw LaTeX theorems stay source.
- **Opening a picture or an unknown file from outside** does nothing and says
  nothing. A file dropped from the file manager on a folder of the tree opens
  by itself and is not copied.
- **Preferences:** the page for the writing direction has no field; a bare
  letter is taken as a shortcut; the file filters show pictures and PDF as
  ticked while the list of endings hides them. In German about half of the
  words stay English.
- **Modes:** the Tab focus mode has no sign on the screen. In Vim mode Ctrl+F
  opens the search; in Emacs mode Ctrl+P does not open the launcher.
- **First start:** "Thank your for choosing".
- **Idle:** 4.5 % of one core, gvim 0.
- **A letter sent in the same millisecond as a click** tore the word in 2 to 5
  of 12 runs in the notes; from 5 ms on in none of 60.
- **PDF view:** no search.

## Hosts refused to the machine

The machine's network refused the address that the application asks when it
starts (`redirector.gvt1.com`), the server of LanguageTool, and the address of
the frame in the iframe test. Nothing was tried around them.

## Issues from this battery

- #270 (closed): Letters come late in documents of every size, and in long ones the window freezes for one to ten seconds, again and again
- #271 (closed): Go to file freezes the window for 2 to 5 s and at each letter, and its list hides the wanted file
- #272 (closed): Opening a workspace of notes starts four LaTeX runs at a time that take all processors from the author's window
- #273 (closed): Ctrl+S overwrites a change made to the file outside the application without asking
- #274 (closed): The keyboard leaves the document after a click on its scrollbar or on its own tab, and typed text is lost
- #275 (closed): The locator of a citation is not shown in the rendered text, and the cursor is drawn far from its letter
- #276 (closed): A click on a rendered formula or figure selects its whole source, and the next key deletes it
- #277 (closed): Figures do not see the macros of their document; \input figures and LaTeX lists stay raw source
- #278 (closed): Tab in a table accepts a completion instead of moving to the next cell
- #279 (closed): One undo removes a whole paragraph, and repeated undo jumps to edits elsewhere in the document
- #280 (closed): The completion list opens at nearly every word, covers the text and offers useless entries
- #281 (closed): A block label with an unknown prefix is accepted silently, and references to it are reported as missing citations
- #282 (closed): Splitting, reopening and restarting lose the author's place; a rename outside closes the tab and its pane without a word
- #283 (closed): Tabs, tree, search and Go to file name documents by their first heading, so files cannot be told apart
- #284 (closed): The search in a document reports no count and no miss, and puts each match on the last visible line
- #285 (closed): Ctrl+W on a file with unsaved text asks the same question three times, also after the tab is closed
- #286 (closed): A failed export says both that a PDF was left and that there is none, half a minute after a known undefined reference
- #287 (closed): Lint marks nearly every line with a formula, so an undefined reference does not stand out
- #288 (closed): The file sidebar gives no answer to an early search, does not find folders, and closes the open folders when a file is opened
- #289 (closed): Small display defects met all day: text that moves while selecting, outline out of place, space around formulas
- #290 (closed): The text area is white while the scroll bar is dragged, and holding Page Down stands still and then jumps
- #291 (closed): Typing a pipe table by hand tears it apart: the caret jumps above the table at the first hyphen of the delimiter row
- #292 (closed): From a table cell, Go to line lands after the table, Find opens a second bar inside the cell, and the arrow keys cannot leave
- #293 (closed): A half-open interval [a,b) or a display \[ … \] leaves a stray ] in the text
- #294 (closed): Dragging a selected word quickly moves one letter of it and leaves the rest behind
- #295 (closed): The mouse wheel does nothing while the pointer is on a message shown over the text
- #296 (closed): An entry chosen in the completion list with an arrow key is not taken by Enter, which breaks the line instead
- #297 (closed): The first letter typed after a tab switch or after opening the launcher goes into the document left behind
- #298 (closed): The arrow beside a footnote selects its mark, and the next letter typed deletes it
- #299 (closed): With the right-click menu open, arrow keys and Enter change the document under it, and the menu stays after a submenu entry ran
- #300 (closed): Title case and sentence case rewrite the letters inside formulas
- #301 (closed): The launcher opens the shortcut preferences instead of running fold, transform and table commands
- #302 (closed): Cross references carry one number in the editor, another in the PDF and none in the HTML export
- #303 (closed): PDF export damages code blocks, or writes no PDF: the template lacks the environments of highlighted code
- #304 (closed): Page Down opens formulas to source and a figure panel that halves the text width
- #305 (closed): Ctrl+B with the caret in a word puts four asterisks into the word
- #306 (closed): The keyboard stays in the sidebar's search field after a wikilink is followed or a file is opened or switched to
- #307 (closed): After undoing a table row added with Tab, text typed into a cell lands below the table, and Enter tears the row
- #308 (closed): Saving a file that is not UTF-8 destroys its accented letters without a word
- #309 (closed): The first letters typed while another program writes the open file are lost
- #310 (closed): Go to file lists a recently opened file above the one whose full name was typed
- #311 (closed): An open document turns empty or loses its end when another program rewrites its file
- #312 (closed): Go back does not return to the place left by a followed reference or by Go to line
- #313 (closed): The launcher does not find a command when a letter is typed as a capital
- #314 (closed): Vim keys: "change word" on an empty line deletes the first word of the next paragraph
- #315 (closed): Vim keys: commands are typed as text once :N or a search lands in a table
- #316 (closed): A file added to a workspace during its first scan is never listed
- #317 (closed): The search for references stands still for seconds in large workspaces
- #318 (closed): Autocorrect changes citation keys, attributes, TikZ paths, math, code and comments while they are typed
- #319 (closed): Typing an HTML block by hand leaves a second closing tag and turns the body into a code block
- #320 (closed): The TikZ figure panel keeps its scale while the picture grows, so the picture slides out of view
- #321 (closed): A TikZ picture is redrawn 2.5 to 2.9 s after an edit, 1 s more than its own render command takes
- #322 (closed): TikZ pictures and images inside a LaTeX figure environment stay source and get no figure panel
- #323 (closed): The reference search, opened while files are still being read, says that nothing matches and never corrects it
- #324 (closed): After a click on the properties card typed letters are lost, and Page Down and Ctrl+Home stop working
- #325 (closed): The word stays selected after a spelling suggestion is taken, so the next letter deletes it
- #326 (closed): The spelling menu puts Add to dictionary above the suggestions
- #327 (closed): Taking an environment from the completion list after \begin{ leaves a closing brace too many, and a matrix is inserted inside \begin{
- #328 (closed): Matrices and other constructions of the completion list write the characters $0 into the formula
- #329 (closed): While a formula is not yet closed, completion offers neither the author's own macros nor environments
- #330 (closed): A vertical bar typed or pasted into a cell of a drawn table breaks the table
- #331 (closed): Moving a table column leaves its alignment behind
- #332 (closed): After the start, Go to file shows only "Loading…" until all open folders have been scanned
- #333 (closed): A missing reference in a LaTeX file gets no mark
- #334 (closed): Dragging a file onto a folder in the file list often moves nothing, begins a second drag, and opens the folders it passes
- #335 (closed): Copy as HTML writes addresses inside the app into images and footnotes, and leaves cross references as typed
- #336 (closed): Exports to HTML, Word, LaTeX and Markdown ignore the bibliography that the document names, so known citations come out as unknown keys
- #337 (closed): When a PDF export ends with TeX errors, a window takes the keyboard in the middle of typing: the following letters are lost and Ctrl+S does nothing
- #338 (closed): Formatting, also on save, tears apart the letters typed while it runs and moves the caret into other words
- #339 (closed): Ctrl+Z after renaming a label writes the key twice and does not take the rename back
- #340 (closed): The menu that offers to rename an edited label takes the keyboard: typed text is lost, and Enter or a space starts the rename in all files
- #341 (closed): The label and reference chips cover the label of a heading when the caret enters it
- #342 (closed): Create reference label accepts keys that Pandoc cannot read, and leaves the keyboard outside the text when it closes
- #343 (closed): With a labelled LaTeX equation on the screen, Page Down and the arrow keys no longer scroll, and Ctrl+Home leaves the whole text area white
- #344 (closed): A picture whose file changes keeps its old content in the text until the app is restarted
- #345 (closed): Load from disk throws away unsaved text without asking, and undo does not bring it back
- #346 (closed): Accept, Reject, Accept all and Reject all in a review cannot be undone
- #347 (closed): Typing goes nowhere after Accept or Reject in a review and after closing the comparison with the file on disk
- #348 (closed): Dragging a section in the outline tears subsections from their heading and hands them to the moved section
- #349 (closed): Related files says "No related files" until the author switches to another document and back
- #350 (closed): One click of the wheel in the picture view enlarges a fitted picture about 15 times, and a few more move it out of the window
- #351 (closed): Import files opens its file dialog at the kind "Markdown" and so hides every Word, HTML or text file
- #352 (closed): The scroll bar under a wide formula does not scroll it: pressing the bar opens the source
- #353 (closed): The readability button changes nothing until the next letter is typed, and its colors stay after it is switched off
- #354 (closed): Copy as HTML fills the clipboard seconds late in a long document, and then replaces what was copied since
- #355 (closed): A failed export lists the error that stopped it below every harmless one, and the message goes away after 12 seconds
- #356 (closed): The export settings "Remove tags" and "Internal links" change nothing, and ticking the filter tags.lua makes every export fail
- #357 (closed): With a label style the editor shows the citation key, the PDF another label and the HTML a third
- #358 (closed): Ctrl+N ignores the open file: it starts in the home folder, or puts the new file into the folder that was clicked last
- #359 (closed): Ctrl+= does not zoom in; only Ctrl+Shift+= does
- #360 (closed): The window's own buttons cover "rebuild" and "leave full screen" in the full-screen TikZ view
- #361 (closed): A work whose date is an open range cannot be cited in the editor
- #362 (closed): After a click on a button or option of the search bar typed letters go nowhere
- #363 (closed): "Replace all" and its undo stop the window for seconds in a long document
- #364 (open): A table pasted from a spreadsheet gets an empty header row above its own first row
- #365 (open): PDF export prints the equals signs of highlighted text instead of the highlight
- #366 (open): File > New directory does nothing, without a message, until a folder was clicked; the name typed lands in the document
- #367 (open): The right-click menu of a citation shows the label twice and does not say that the second one opens the PDF
