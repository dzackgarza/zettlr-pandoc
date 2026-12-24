# Quickstart: Validate one rendering in Zettlr and the card app

These steps prove the feature in the two assembled apps. The expected results are in the four behaviour contracts ([text-and-tables.md](contracts/text-and-tables.md), [blocks.md](contracts/blocks.md), [links.md](contracts/links.md), [checks.md](contracts/checks.md)). The entities are in [data-model.md](data-model.md).

## Prerequisites

- Zettlr repository: `just test-prepare dependencies` and `just test-prepare desktop` made the packaged app.
- Card app repository: the shared package is current. The recipes of the task boundary and `just install` prepare it.
- Each automated run uses its own XDG directories, a copy of its decks and documents, a local web server and its own library file. It does not touch the decks, the learning record or the settings of the owner.
- The step with the owner's own settings (step 12) only reads `Zettlr-Pandoc/config.json`.

## 1. The comparison set

The same cases run in both apps.

| App | Command |
| --- | --- |
| Zettlr | `just test-e2e-file e2e/comparison-NAME.spec.ts` for NAME `text-and-tables`, `blocks`, `links`, `checks` |
| Card app | The scenario `comparison`. It runs each case that `desktop/tests/comparison-waiting.json` of the card app does not name, and it has a selector for sections and cases |

Expected: each case gives the result in `comparison/cases.json`. A case with a result of its own for cards names its requirement. (SC-001, SC-002)

## 2. The journeys of Zettlr

Run each journey that a contract names in its lists of tests, one file at a time, with `just test-e2e-file`.

Expected: each passes, and no expected result changed since the reference revision. (User Story 3, SC-004)

## 3. A deck with each construct

Use the deck of the comparison set in the card app.

| Step | Expected result |
| --- | --- |
| 1. Open a card with a labelled theorem | The box shows with its header. No fence line shows. |
| 2. Change the title in the source of the header, then move away | The box shows the new title. |
| 3. Click a table cell, type, press Tab | The source has the text, and the next cell is active. |
| 4. Click a task box, then undo | The source changes, then returns. |
| 5. Click a citation, then point at it | The source shows selected. The tooltip shows the entry of the bibliography. |
| 6. Mod-click a reference to a label on another card | That card opens with the cursor at the label. |
| 7. Mod-click a wikilink with the name of a deck, then a tag | The deck opens. The search opens with the tag. |
| 8. Point at a link to the local web server, with link previews on | The tooltip shows title, summary and image. |
| 9. Allow the host of a frame always, then start the app again | The frame loads each time. |
| 10. Change the key of a label, and accept the rename | The preview lists the lines of all decks. All decks change together. **Undo** returns them. |
| 11. Write a reference to a label that no deck defines | The mark, the gutter marker and the message of Flowmark show. The line of the label shows the count. |
| 12. Start the app with a settings file that turns one render preference off, then with an invalid value | The construct shows its source. Then the fields show the file, the setting and the cause. The file has the same bytes after both runs. |
| 13. Choose **Raw**, turn readability on, start the app again | Both fields keep the two choices. |
| 14. Type `@` and a part of a label of another deck | The list shows the label with its kind and title. The panel shows the definition rendered. Tab inserts the key. |

## 4. Figures

| Step | Expected result |
| --- | --- |
| 1. Type in a TikZ block of a card | The preview pane shows the figure. It keeps the last good figure while the text does not compile. The store of compiled figures has no new file. |
| 2. End the edit | The text "Diagram not compiled yet. The diagram job compiles it." shows. After the job, the figure shows with no other act. |
| 3. Edit a `tikzcd` figure in Quiver, and a `tikzpicture` figure in the Visual TikZ Editor | The field gets the new source. |
| 4. Go to another card while the Visual TikZ Editor is open | The edit session ends. |

## 5. Study

Study the cards of the deck of part 3, and use each control, menu and hover.

Expected: no cell editor opens, no box changes, no menu entry changes text, no preview pane opens, no compile starts, and the review keys keep their function. The deck file has the same bytes before and after. (User Story 2, SC-003, SC-007)

## 6. The installed card app

`just install` of the card app builds the release, runs the native tests and the installation test, and installs the release.

Expected: the installed app shows each construct. For each construct that has them, one edit, one source reveal and one hover work. The window refused no resource. (User Story 7, SC-006)

## 7. One implementation

Read each entry of [inventory.md](inventory.md).

Expected: the entry has one implementation, in a package that both apps import. The directory `ME/renderers` and the parts of the card app that FR-008 names are gone. (SC-005)
