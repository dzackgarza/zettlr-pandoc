# Feature Specification: One renderer for Zettlr-Pandoc and the card editors

**Feature directory**: `specs/002-shared-rendering`

**Created**: 2026-12-24

**Status**: Planned

**Input**: Issue [#254](https://github.com/dzackgarza/zettlr-pandoc/issues/254). Every rendering behaviour of the fork is available in the card editors of [math-flashcards](https://github.com/dzackgarza/math-flashcards), through the same implementation. The code of the fork gives the scope, not a list of selected constructs. An adapter gives external services only and cannot omit, replace or disable a renderer. A missing service is unfinished work. Each behaviour is verified in the real card editors, with editing and source reveal. The behaviour of the fork is preserved, and the installed card app is rebuilt and verified.

**Reference revision**: zettlr-pandoc `4080d325fa4e130389bb30911b8ce03689a26052` ("the fork at the reference revision"). Four contracts state its behaviour construct by construct:

- [contracts/blocks.md](contracts/blocks.md): images, TikZ, Mermaid, frames, fenced divs, spans, attributes, front matter.
- [contracts/links.md](contracts/links.md): links, wikilinks, tags, citations, cross-references, definitions, footnotes, gestures.
- [contracts/text-and-tables.md](contracts/text-and-tables.md): tables, equations, headings, emphasis, code, quotes, lists, task boxes, rules, review marks, folding, gutters, view modes, themes.
- [contracts/checks.md](contracts/checks.md): the marks, the gutter, the tooltips and the panel for the findings of the checks of the text.

The subsystem contracts of the fork, `docs/agents/shared-markdown-editor.md`, `tikz.md`, `citations.md`, `wikilinks.md` and `math-delimiters.md`, remain in force. This feature amends the first paragraph of `shared-markdown-editor.md`, the location of the code that the other contracts name, and [001-fork-delta](../001-fork-delta/spec.md) in no user workflow.

## Terms

| Term | Meaning |
| --- | --- |
| Construct | One kind of source that a contract describes: a table, a citation, a TikZ block |
| Shared editor | The packages of this repository that both apps build from: the Markdown editor with every renderer, the citation formatter, the TikZ preview pane |
| Host | An app that starts the shared editor: Zettlr-Pandoc or the card app |
| Service | A function outside the editor that a host gives: read an image, open a link, show a menu |
| Field | The front or the back of a card |
| Deck | One Markdown file of the card app. It holds many cards. It is the document of each of its fields |
| Card editor | A field that the owner can edit |
| Study | The screen of the card app on which the owner reviews a card. Its fields are read-only |
| Mod | Cmd on macOS, Ctrl on other systems |

## User Scenarios & Testing

The owner is the only user of both apps. Each story is accepted in the assembled apps, by constitution Z6 here and principle V of the card app.

### User Story 1 - Edit a card with the rendering of Zettlr (Priority: P1)

The owner opens a card. Each field is one editor. Each construct shows as Zettlr shows it, its source shows when the selection touches it, and each edit that Zettlr makes in a rendered construct works in the field.

**Why this priority**: This is the request. Today a card shows the markup of every construct except mathematics, text formats, links, images and diagrams.

**Independent Test**: One deck holds a card for each construct of the contracts. A browser scenario of the card app performs each gesture and edit of the contracts on it. The same text is in a document of the assembled fork, and the same steps run there. The results are compared.

**Acceptance Scenarios**:

1. **Given** a field with a labelled theorem, **When** the cursor is outside it, **Then** the field shows the rendered box with its header, and no fence line.
2. **Given** that field, **When** the owner puts the cursor in the header line, changes the title and moves away, **Then** the box shows the new title.
3. **Given** a field with a table, **When** the owner clicks a cell, types, and presses Tab, **Then** the source of the cell has the new text and the next cell is active.
4. **Given** a field with a citation, **When** the owner clicks it, **Then** its exact source is selected and shows.
5. **Given** a rendered construct and a selection that starts before it, **When** the owner Shift-clicks the construct, **Then** the selection extends over the construct.
6. **Given** a field with a task box, **When** the owner clicks the box, **Then** the source changes between `[ ]` and `[x]`.
7. **Given** an edit that a rendered construct made, **When** the owner uses undo, **Then** the text is the text before that edit.
8. **Given** a card that the owner changed through a rendered construct, **When** the owner saves, **Then** the deck file holds the changed source, and no other card changed.
9. **Given** a field with a reference to a label that no deck defines, **When** the checks have run, **Then** the reference has the mark of the fork, its line has a marker in the gutter, and the hover shows the message of Flowmark.

### User Story 2 - Study a card with the same rendering (Priority: P1)

The owner reviews a card. The front and the back show the rendering of the card editor. Nothing that the owner does in a field changes the card.

**Why this priority**: The cards exist for Study. A rendered control that changes the text there would change learning material during a review.

**Independent Test**: A Study scenario opens the deck of User Story 1, uses each control and gesture of each construct, and compares the deck file before and after byte for byte.

**Acceptance Scenarios**:

1. **Given** a card in Study with a table, a task box, an image with a caption and a TikZ figure, **When** the owner clicks each, **Then** no cell editor opens, the box does not change, the caption takes no text, and the deck file is unchanged.
2. **Given** a citation in Study, **When** the owner points at it, **Then** the tooltip shows its bibliography entry.
3. **Given** a rendered construct in Study, **When** the owner opens its context menu, **Then** the menu has the items that read, open or copy, and no item that changes the text.
4. **Given** a click in a field in Study, **When** the owner presses a review key, **Then** the key has the function that Study gives it.

### User Story 3 - Zettlr-Pandoc keeps its behaviour (Priority: P1)

The owner works in Zettlr-Pandoc and sees no difference. The code that renders is now in the shared editor, and Zettlr is one of its two hosts.

**Why this priority**: The fork is the reference and the owner's daily tool.

**Independent Test**: The `e2e/` journeys that the contracts name pass, with no change of an expected result.

**Acceptance Scenarios**:

1. **Given** the assembled fork, **When** its journeys run, **Then** each gives the result that it gave at the reference revision.
2. **Given** the source of both apps, **When** it is inspected, **Then** each renderer of the contracts exists one time, in the shared editor.

### User Story 4 - Work with figures on a card (Priority: P1)

The owner writes a TikZ figure on a card, sees it while typing, edits it in a visual editor, and sees the compiled figure on the card.

**Why this priority**: Figures are the one construct for which the card app has its own renderer and its own buttons now, and for which it must obey its rule that no card waits for a compile.

**Independent Test**: A scenario of the card app writes, edits, rebuilds and extracts a `tikzcd` and a `tikzpicture` figure, with the real diagram job.

**Acceptance Scenarios**:

1. **Given** the cursor in a TikZ block of a card editor, **When** the owner types, **Then** the preview pane compiles the text of the block and shows it, and keeps the last good figure when the text does not compile.
2. **Given** a `tikzcd` figure, **When** the owner uses **Edit in Quiver** and then **Use diagram**, **Then** the field holds the new source.
3. **Given** a changed figure and an ended edit, **When** the diagram job has not finished, **Then** the figure shows `Diagram not compiled yet. The diagram job compiles it.`, and when the job ends the figure shows with no act of the owner.
4. **Given** a `tikzpicture` figure, **When** the owner uses **Edit in Visual TikZ Editor** and saves there, **Then** the field holds the saved source.
5. **Given** a figure in Study, **When** it shows, **Then** no preview pane opens and no compile starts.

### User Story 5 - Follow and preview what a card names (Priority: P2)

The owner points at, opens and follows links, citations, cross-references, wikilinks, tags and footnotes on a card as in Zettlr.

**Why this priority**: These need services that the card app does not have now. The rendering of User Story 1 is useful before them.

**Independent Test**: A scenario uses each hover, Mod-click and context menu of [contracts/links.md](contracts/links.md) on a card, with a real library file, a real second deck and a local web server.

**Acceptance Scenarios**:

1. **Given** a citation whose key is in the owner's library, **When** the field shows it, **Then** the text is the text that Zettlr shows for it with the same library and style.
2. **Given** a cross-reference to a theorem of the same field, **When** the owner Mod-clicks it, **Then** the cursor goes to the theorem.
3. **Given** a cross-reference to a label on another card, **When** the owner Mod-clicks it, **Then** that card opens with the cursor at the label.
4. **Given** a wikilink with the name of a deck, **When** the owner Mod-clicks it, **Then** that deck opens.
5. **Given** a tag, **When** the owner Mod-clicks it, **Then** the search opens with that tag as its text.
6. **Given** a web link and link previews on in the owner's settings, **When** the owner points at it, **Then** the tooltip shows the title, the summary and the image of the page.
7. **Given** a frame of a host that is not allowed, **When** the field shows it, **Then** the placeholder shows; **When** the owner chooses to allow the host always, **Then** the frame loads, and frames of that host load from then on.

### User Story 6 - The owner's choices hold on cards (Priority: P2)

The choices that the owner made in Zettlr hold on cards. The owner can also show the source of a whole card, and colour its sentences by readability.

**Why this priority**: Without it the same text looks different in the two apps, but each construct already renders.

**Independent Test**: A scenario starts the card app with a settings file of the fork that differs from the defaults in each setting that FR-040 names, and compares the fields with the fork.

**Acceptance Scenarios**:

1. **Given** a settings file of the fork in which one render preference is off, **When** the card app starts, **Then** that construct shows its source on cards.
2. **Given** a card, **When** the owner changes **Preview** to **Raw**, **Then** both fields show their whole source, and **Preview** returns the rendering.
3. **Given** a card, **When** the owner turns the readability colours on, **Then** the sentences of both fields have the colours that Zettlr gives them.
4. **Given** either control changed, **When** the owner starts the card app again, **Then** the control has the last value.

### User Story 7 - Use the installed card app (Priority: P1)

The owner starts the installed card app and has the behaviour of stories 1, 2, 4, 5 and 6 there.

**Why this priority**: The owner uses the installed app. A development build does not show what its web view, its content security policy and its packaged files permit.

**Independent Test**: The installation test of the card app opens a deck with each construct in the installed app and performs one edit, one source reveal and one hover for each construct that has them.

**Acceptance Scenarios**:

1. **Given** the installed card app, **When** the owner opens a card with each construct, **Then** each shows as in the development build, and the window has no refused resource.

### Edge Cases

- A TikZ or Mermaid fence in a block quote or an indented list item, a frame with an address that is not valid, an image with no address, and each other item in the last section of a contract: the card editor shows what the assembled fork at the reference revision shows (FR-004).
- `[[` in mathematics is mathematics, not a wikilink. Decks hold this text now.
- A cross-reference, a citation or a wikilink with no target shows the presentation of the fork for a missing target.
- A footnote reference or a reference-style link whose definition is outside the field shows as the fork shows it when the document has no definition (FR-021).
- A reference-style image shows its source, as in the fork, also when its definition is in the field ([blocks.md](contracts/blocks.md), 1.6).
- Front matter belongs to the top of a deck, not to a card. A field that starts with `---` lines shows them by the rules of the fork.
- A figure whose source changes while an external editor has it open: the save of the external editor is not taken, with the message of the fork.
- The owner goes to another card or leaves the card editor while a visual editor has a figure open: the edit session ends as in the fork when its document closes.
- A construct longer than the part that the parser has read shows its source until the parser reads it, as in the fork.

## Requirements

### Functional Requirements

#### One implementation

- **FR-001**: The shared editor MUST hold every renderer, decoration, widget, tooltip, context menu item of a construct, nested editor, gutter, view mode, theme and style that the contracts describe, with the selection and edit behaviour of each.
- **FR-002**: Neither app may have a second implementation of a construct. No parameter of the shared editor may omit, replace or disable a renderer. The render preferences of the owner (FR-040) stay; they are a choice of the reader and hold in both apps.
- **FR-003**: A host MUST give every service. The type of the host interface has no optional service, so an app that lacks one does not compile. A service that cannot answer gives its failure as a value or an error, which the editor shows; it does not report itself as absent.
- **FR-004**: In a card editor each construct MUST have the behaviour of the fork at the reference revision: what it recognises, what shows, when the source shows, each gesture, tooltip, menu item, key, edit in place, loading text and failure text. The contracts state this behaviour. Where a contract says that reading did not settle a point, the assembled fork at the reference revision decides. FR-020 to FR-064 and FR-080 to FR-087 are the only differences.
- **FR-005**: Zettlr-Pandoc MUST keep its behaviour at the reference revision, in every construct and in every failure.
- **FR-006**: Each field MUST be one editor for its whole text. A figure does not divide it.
- **FR-007**: A place of the card app that shows card text outside an editor (the review of generated changes, the problem list, the card rows of the organisation screen, the card list) MUST make it with the HTML conversion of the shared editor, which the fork uses in its tooltips.
- **FR-008**: These parts of the card app MUST go: the image widget with its lookup of reference-style definitions, the read-only diagram view and its display of a `q.uiver.app` address, the diagram preview with **View larger**, **Visual view** and **Edit source**, the search for diagram blocks, and the math-only HTML preview. The conversion of a `q.uiver.app` address inside the Quiver editor stays. **New diagram** stays; it inserts text.

#### Documents and targets on cards

- **FR-020**: The deck MUST be the document of a field for every rule of the contracts that names the document: relative addresses, the bibliography, cross-references, wikilinks and the folder of a new figure file. The labels, definitions and headings that a cross-reference can name are those of all decks of the workspace, by the rules of the fork for a workspace.
- **FR-021**: For a footnote and a reference-style link, the field is the text in which the editor looks for the definition.
- **FR-022**: While the owner types an `@` key in a card editor, the completion MUST offer the labels of all decks as the fork offers them ([links.md](contracts/links.md), 8.11): the kind and the title of each label, and the panel that shows its definition rendered. The choice of a label inserts its key. The completions of citations, files, headings, tags, emojis, snippets, code, TeX, phrases and words stay in Zettlr: their options and their panels show plain text and render no source. The button **Pandoc quick reference…** of the panel stays in Zettlr, because it opens a window of that app. A label on a card has no Project, so each can be inserted.
- **FR-023**: A target on another card MUST open that card with the cursor at the target. If the open card has unsaved changes, the card app saves the deck first. If the deck cannot be saved, the open card stays and the target does not open.
- **FR-024**: A wikilink MUST resolve by the rules of the fork ([links.md](contracts/links.md), 5.4) with the decks as the documents, and MUST open the deck, at the heading if the wikilink names one. The hover shows the content of 5.6. A wikilink to no deck opens nothing and makes no file, as in the fork with no folder for new files.
- **FR-025**: A tag MUST open the search of the card app with the text that the fork searches for.
- **FR-026**: **Create reference label…** MUST open a dialog with the proposed label, by [links.md](contracts/links.md), 9.6. The rename offer after the edit of a key (9.5) MUST show in the card app and MUST change the references in all decks of the workspace, with the preview of the fork before the change.
- **FR-027**: The count badge of a definition MUST open the list of its uses in the decks. A choice in the list opens the card of that use.

#### Citations

- **FR-030**: One citation formatter MUST serve both apps: the one of the fork, moved to a shared package with no change of its results.
- **FR-031**: The library of a field MUST follow the rule of the fork: the bibliography in the front matter of the deck, else the main library of the owner's settings. The style is the style of those settings.
- **FR-032**: A change of the library file MUST show in the open fields, as in the fork.
- **FR-033**: If a library file cannot be read, the citation MUST keep its source text, its tooltip MUST give the path of the file and the cause, and the card app MUST show one notice for the file.
- **FR-034**: The context menu of a citation MUST open the attachment by the rules of [links.md](contracts/links.md), 7.7, with its failure texts.

#### Settings and view modes

- **FR-040**: The card app MUST read these settings from the settings file of the fork and apply them to its fields: `display.renderCitations`, `display.renderIframes`, `display.renderImages`, `display.renderLinks`, `display.renderMath`, `display.renderTasks`, `display.renderHTags`, `display.renderEmphasis`, `display.renderPandoc`, `display.renderHorizontalRules`, `display.previewModeShowSyntaxWhenCursorIsAdjacent`, `display.imageWidth`, `display.imageHeight`, `display.theme`, `editor.enableTableHelper`, `editor.showLinkPreviews`, `editor.showWhitespace`, `editor.showMarkdownLineNumbers`, `editor.readabilityAlgorithm`, `editor.boldFormatting`, `editor.italicFormatting`, `editor.highlightFormatting`, `muteLines`, `shortcuts.editor` and `shortcuts.ui` for the commands that a card editor has, `editor.autoCorrect.replacements` and `selectedDicts` for the spelling check, `editor.autocompleteWithEnter`, `editor.autocompleteWithTab`, `editor.lint`, `zkn.linkFormat`, `export.cslLibrary`, `export.cslStyle`, `zotero.localServer`, `files.images.openWith`, `tikz.visualEditorCommand` and `system.iframeWhitelist`. The contracts name nine more keys that the card app does not use. `zkn.autoSearch`: the search of the card app is a dialog, which would cover the deck that a wikilink opens (FR-024). `system.avoidNewTabs` and `zkn.customDirectory`: the card app has no tabs and makes no file for a wikilink. `darkModeEditor`: FR-048 decides. `tikz.dataDir` and `tikz.figuresDir`: the diagram job of the card app has its own places. `files.pdf.openWith`: the card app has no PDF editor, so a link to a PDF opens it in the external program. `editor.citeStyle`: it acts only on the completion of citations. `appLang`: FR-082 decides.
- **FR-041**: The settings file is `Zettlr-Pandoc/config.json` in the XDG configuration directory. The card app MUST NOT write it. If it does not exist, or does not hold a setting, the default of the fork holds; the fork does the same.
- **FR-042**: If the file exists and is not valid JSON, or a setting in it has a value that the fork does not permit, the card app MUST show an error that names the file, the setting and the cause, in place of its fields.
- **FR-043**: The card app reads the file when it starts. (Default: a change in Zettlr holds from the next start of the card app.)
- **FR-044**: The control **Preview**/**Raw** and the readability control MUST be in the line above the card editors, between the card number and **Delete card**. Each has the label, the title and the pressed state of the fork. Each acts on both fields.
- **FR-045**: The value of these two controls, and the hosts that the owner allows on a card, MUST be kept by the card app in its own configuration under the XDG base directory for configuration. The first value of Preview/Raw is that of `display.renderingMode` in the settings of the fork; readability is off at first. The allowed hosts are those of the settings of the fork and those that the card app keeps.
- **FR-046**: Study MUST show the preview form with no readability colours. (Default: the two controls serve the edit of a card.)
- **FR-047**: Typewriter mode MUST change with the key of the fork, for the field that has the focus. The key of distraction-free mode MUST mute the lines of that field by the rule of the fork. The fork's change of its window layout in that mode is not rendering and stays in Zettlr. (Default: the accepted design names no control for these modes in the card app, so the key is the one way.)
- **FR-048**: The theme of a field is the theme of the settings, in its light or dark form as the card app itself is light or dark. (Default: a dark field in a light window would be a second appearance in one app.)

#### Figures, images and frames on cards

- **FR-050**: A figure in a field MUST show the compiled result of the diagram job of the card app. Its display MUST NOT start a compile. While the first request runs it shows `Loading diagram…`; with no compiled result it shows `Diagram not compiled yet. The diagram job compiles it.`; a figure that did not compile shows the error box of the fork. The diagram job MUST compile every TikZ form that [blocks.md](contracts/blocks.md), 2.1 and 1.12 recognises.
- **FR-051**: The rebuild action of a figure MUST start the diagram job for that figure. This is a request of the owner, which principle II of the constitution of the card app permits.
- **FR-052**: The edit action MUST open Quiver for `tikzcd` and the visual editor command of the settings for `tikzpicture`. The host gives the name of the editor for each kind, and the name of the button is `Edit in NAME`. The name is `Quiver` for the first and `Visual TikZ Editor` for the second in the card app, and `Visual TikZ Editor` for both in Zettlr. The rules of an edit session ([blocks.md](contracts/blocks.md), 2.7) hold for both editors.
- **FR-053**: A card editor MUST have the TikZ preview pane of the fork ([blocks.md](contracts/blocks.md), 2.9), through shared code. In the card app the pane is at the right of the two fields while the cursor is in a TikZ block, with its full-screen view. It compiles the text of that block for the pane alone, and writes nothing in the store of compiled figures. Study has no pane.
- **FR-054**: **Extract for reuse** MUST open a save dialog in the folder of the deck and MUST accept only a path in the workspace. Another path gives the message `Choose a file inside the workspace.` and changes nothing.
- **FR-055**: An image that cannot be shown MUST show, in place of the image, the text for its cause: `Cannot load image: <cause>`, `Cannot decode image: <alternative text>`, `Unknown image type: <name>`, or `Image preview unavailable: <cause>`. These are the texts of the card app now ([specification of the card app](https://github.com/dzackgarza/math-flashcards/blob/40271f73c6dc64b733b70e5f8ddcb53f33b2ed38/specs/001-in-app-review/spec.md), "Images"). Zettlr keeps its own picture and text.
- **FR-056**: A web address that the source of a card names MUST load as the fork loads it: an image, the preview of a link, and a frame of an allowed host. The one other network request that a field can cause is that of LanguageTool, when the owner has switched it on (FR-083).

#### Study

- **FR-060**: In Study a field MUST be read-only for every way to change text: typing, paste, drop, a key, a menu item, a table cell, a caption, the title of front matter, a task box, a label, **Extract for reuse**, the edit action of a figure, and the removal of a link. A control whose only function is a change of the text does not show. A context menu omits the items that change the text.
- **FR-061**: In Study these MUST work as in a card editor: hover, Mod-click, copy, the opening of an image, a link or an attachment, folding, the rebuild of a figure, and **Always allow content from HOST**.
- **FR-062**: In Study a target on another card MUST NOT leave the review. A cross-reference to another card shows its hover, and its Mod-click opens nothing outside the shown card. A wikilink and a tag do the same. (Default: Study shows one card at a time, and to leave it is the owner's act on the Study screen.)
- **FR-063**: In Study the review keys MUST keep their function when a field has the focus. Mod with a key, and the keys that move or extend a selection, belong to the field.
- **FR-064**: The source of a construct shows in Study when the owner clicks the construct, as in a card editor. The answer side does not exist in the window before the owner reveals it.

#### Review marks

- **FR-070**: The rendering of review suggestions, annotations and collaboration controls MUST be in the shared editor. A host gives their data. A card has no review session and no annotation, so the card app gives an empty set.

#### Failures and host text

- **FR-080**: A failure that the fork shows as a notice MUST show as a notice of the card app with the same text. A failure that the fork writes only to its log MUST go to the log of the card app.
- **FR-081**: The context menu of ordinary text in a card editor MUST have, below the items of the construct, the items of [text-and-tables.md](contracts/text-and-tables.md), 24.2 that act on the text: the formats, the insertions, cut, copy, copy as HTML, paste, paste without style, select all and **Transform**. It MUST have the suggestions for a misspelled word. **Annotate for AI…** stays in Zettlr, because a card has no annotation (FR-070). **Add to prose completion dictionary** stays in Zettlr, because it serves the completion of words, which draws no construct.
- **FR-082**: All text of the shared editor in the card app is English.

#### Checks of the text

- **FR-083**: The presentation of the checks ([checks.md](contracts/checks.md), 2 to 5) MUST be in the shared editor. Each host runs the checks and gives their findings. The card app MUST run the three checks with the settings of the fork: Flowmark always, spelling when a dictionary is selected, LanguageTool when it is active.
- **FR-084**: The checked text of a card MUST be the deck with the text of both fields in their places, as a save would write it now (FR-020). A field shows the findings on its own text. The positions are those of the field.
- **FR-085**: A field with at least one finding MUST show the counts of the fork in the line of its label, for each severity that has a finding. A click opens or closes the panel of that field. A field with no finding shows no count. If the LanguageTool process fails ([checks.md](contracts/checks.md), 5), the same line shows its cause.
- **FR-086**: An action of the fork that changes its settings or its user dictionary (**Add to dictionary**, and the action that switches a LanguageTool rule off) MUST NOT show on a card, because the card app does not write the files of Zettlr (FR-041). The card app reads the user dictionary of the fork.
- **FR-087**: The findings of the TikZ compiler MUST come from the results of the diagram job. A check starts no compile, and a figure that is not compiled gives no finding. Study runs no check and shows no mark.

#### Acceptance

- **FR-090**: One set of source texts, with each syntax form of the contracts, MUST exist in this repository. The journeys of the fork and the scenarios of the card app both read it. For each text and each gesture, the comparison states what the fork at the reference revision shows and does, and the card editor must show and do the same, except for FR-020 to FR-064 and FR-080 to FR-087.
- **FR-091**: The comparison MUST include each item that a contract marks as not settled by reading.
- **FR-092**: The installed card app MUST be built and installed from the delivered revision and MUST pass User Story 7.

#### Documents that change

- **FR-100**: `docs/agents/shared-markdown-editor.md` MUST state that the package holds every renderer and that each host gives every service. The other contracts of `docs/agents/` MUST name the new places of the code.
- **FR-101**: The constitution of the card app MUST change in two places. Technical Constraints: content that the source of a card names by a web address loads from that address, in the way the fork loads it; this replaces the exception for images. A check that the owner switched on in the settings of the fork can use its web service. Principle II: while the owner edits a TikZ block, the preview pane compiles the text of that block for the pane alone.
- **FR-102**: The specification of the card app MUST change where it names a part that FR-008 removes, and its `TODO.md` entry for this work MUST go when the conditions that `TODO.md` states hold. The text of issue math-flashcards#13 that names **View larger** MUST be corrected.

### Key Entities

- **Shared editor**: the only owner of rendering. It knows the text, the selection, the settings and the services of its host. It imports no module of an app.
- **Host services**: fifteen groups: ui, menus, math, citations, documents, completion, references, tikz, images, links, wikilinks, tags, frames, tables, checks. Each app has one implementation of all groups.
- **Settings of the fork**: one file that Zettlr-Pandoc writes. The card app reads it.
- **View choices of the card app**: Preview/Raw, readability, and the hosts allowed on a card.
- **Compiled figure**: the result of the diagram job for one source and one set of macros. A card shows it. The preview pane does not write it.
- **Comparison set**: the source texts and gestures of FR-090.

## Success Criteria

### Measurable Outcomes

- **SC-001**: For each construct of the four contracts, the card editor and the fork show the same result for the same source with the same settings, before, during and after the selection touches it, except for the differences that FR-004 names.
- **SC-002**: For each gesture and each edit in place of the contracts, the resulting text and selection in the card editor are those of the fork.
- **SC-003**: The use of every control of every construct in Study leaves the deck file byte for byte unchanged.
- **SC-004**: Every journey of the fork that a contract names passes with its expected results unchanged.
- **SC-005**: An inspection of each entry of the rendering inventory of the plan finds one implementation, in the shared editor, that both apps use.
- **SC-006**: The installed card app shows each construct, and performs one edit, one source reveal and one hover for each construct that has them.
- **SC-007**: No display of a card starts a compile, and no card waits for one.

## Assumptions

- The four contracts come from the code of the reference revision. The comparison of FR-090 is their check in the running app. If the two disagree, the running app is right and the contract is corrected.
- A later change of the fork's rendering reaches both apps, because the code is shared. The card app takes the revision that its dependency installation resolves.
- The owner's library, style and settings are on the machine on which the card app runs.
- The external programs are those that the fork uses now: Pandoc and TeX for figures, the visual TikZ editor, and Zotero with Better BibTeX for an attachment that the library does not name.

## Coverage of possible ambiguities

| Area | Result |
| --- | --- |
| Functional scope | Every construct of the contracts; the exclusions are the completions that FR-022 keeps in Zettlr, the window layout of distraction-free mode (FR-047), and the actions that FR-081 and FR-086 name |
| Data | FR-020 names the document. FR-041 and FR-045 name each file and its writer |
| Interaction states | The contracts give loading, empty and failure states; FR-033, FR-042, FR-050 and FR-055 give those of the card app |
| Quality attributes | No limit of time or size is requested, and none is set |
| Integrations | FR-030 to FR-034, FR-050 to FR-056 |
| Edge cases | Section Edge Cases, and the last section of each contract |
| Constraints | FR-101 names each rule of the card app that changes |
| Terms | Section Terms |
| Completion | FR-090 to FR-092 and the success criteria |

## Design rationale and prior art

- **One package with every renderer, and all services required.** Four alternatives were rejected. Separate exports let a host leave out a renderer in silence. A second image and diagram renderer in the card app keeps two behaviours for the constructs that cards use most. The editor of Zettlr in a frame makes the card app depend on a running Zettlr. Optional services with a "not available" result are the unfinished work that the request names.
- **Services through a facet.** CodeMirror gives this as the way for the configuration of an editor to reach its extensions ([system guide](https://codemirror.net/docs/guide/)). The math service of the fork has this form now.
- **Two settings for a read-only field.** In CodeMirror `readOnly` on the state stops changes by commands, and `editable` controls the document element ([read-only example](https://codemirror.net/examples/readonly/)). Neither stops a widget that dispatches a change, so FR-060 is a rule for each widget.
- **The source shows at the cursor, with no button for one block.** Obsidian's Live Preview has the same rule, and a separate mode for the whole text ([edit and read](https://obsidian.md/help/edit-and-read)). The fork has both, so the buttons **Visual view** and **Edit source** of the card app go.
- **The settings file is read, not written.** Zettlr can run at the same time and writes the whole file from its memory. A second writer could lose a change.
- **The deck is the checked text.** A field alone would give false findings, for example on a label that another card defines or a macro that the front matter of the deck names. One run of Flowmark on the largest deck took 2.3 s on 2026-12-24.
- **Reference-style images stay as in the fork.** The card app draws them now. The fork shows their source. No deck has one, and a rule for cards alone would give two results for one source.
- **The preview pane gives the large view.** Its full screen does what **View larger** did.
- **Quiver stays for `tikzcd`.** It is the editor that the owner uses for diagrams on cards.
