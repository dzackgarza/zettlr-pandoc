# Data model: One rendering for Zettlr and the card app

Short names are those of [research.md](research.md). The types of the interface are in [host.md](contracts/host.md), and the messages of the backend are in [card-backend.md](contracts/card-backend.md). This file gives the entities, their rules, and the place where each one is kept.

## 1. Places

| Data | Zettlr | Card app | A removal loses |
| --- | --- | --- | --- |
| Editor settings | `config.json`, as now | Reads the same file. Never writes it (FR-041) | The settings |
| View state | `config.json` and the state of the window, as now | `user_config_path("math-flashcards") / "view.json"` | The mode, the readability switch and the permitted frame hosts |
| Kept parse of a library | Its present cache | A file below `user_cache_path("math-flashcards")` | Nothing. The next start parses again |
| Compiled figures | Its present store | The present store of the diagram job | Nothing. The job compiles again |
| Failures of the last diagram job | Memory of the compiler | The cache database | Nothing. The next job finds them again |
| Reference index, findings of the checks, edit sessions | Memory | Memory of the web view and of the two processes | Nothing |
| Decks | Not applicable | The workspace | Not applicable |

No entity here is part of the learning record. No task reads or writes `record.sqlite3`.

## 2. EditorSettings

The settings that FR-040 lists, with the nested keys of `config.json`. One schema in `PE/settings.ts` gives for each setting its type, its permitted values and its default.

| Rule | Source |
| --- | --- |
| An absent setting takes its default | FR-041 |
| A setting that FR-040 does not list is not read | FR-040 |
| A value outside the schema makes the reading "refused". The result names the setting, the value and the permitted values | FR-042 |
| Both apps use the same schema and the same defaults | FR-040, FR-043 |
| The user name and the key of LanguageTool do not enter the web view | card-backend.md, section 1 |

States of one reading in the card app: absent file (all defaults), read, refused (the fields show the reason), invalid JSON (the fields show the error of the parser).

## 3. ViewModeState and ViewState

`ViewModeState` belongs to one editor: Preview or Raw, readability, typewriter, muted lines, dark or light. `ViewState` is what the card app keeps between two starts.

| Field of ViewState | Values | First value |
| --- | --- | --- |
| `renderingMode` | `preview`, `raw`, or null | null: the setting `display.renderingMode` holds |
| `readability` | true, false | false |
| `allowedFrameHosts` | Host names, each one time | Empty. The hosts of `system.iframeWhitelist` are permitted also, and are not copied |

- Preview or Raw and readability hold for all fields of the card app (FR-044). Typewriter and muted lines hold for one field and are not kept (FR-047).
- A card in Study gets Preview with readability off, independent of `ViewState` (FR-046).
- The app writes `view.json` only after an action of the person.

## 4. Reference snapshot and index

A **snapshot** belongs to one document: its reference definitions, its uses, and the range of each in the text. A **part** of a snapshot is what lies in one field, with the ranges of that field.

| Entity | Fields | Rule |
| --- | --- | --- |
| Definition | key, kind, label text, title, document, range | A key with more than one definition is ambiguous, and each chip of it says so |
| Use | key, document, range | A use without a definition is unresolved |
| Deck position (cards) | deck path, card identity, side, range in the field | Comes from the ranges of the card parser. A definition outside a card has no side; its target is the deck |
| Index | snapshots of all documents, live text of the open document over its saved text | Changes when a saved text changes or the open text changes |

- An invalid deck keeps no definitions in the index, and its message shows where the app shows invalid decks now.
- A **rename plan** has the old key, the new key and the edits for each document. It applies to all documents or to none. A document that changed after the preview stops it ([links.md](contracts/links.md), 9.5).

## 5. Citation record

| Entity | Fields | Rule |
| --- | --- | --- |
| Library file | path, hash of its bytes | Its text is parsed again only when the hash or the version of the parser changes |
| Citation record | path, form of the file, entries by key, attachments by key | Made by `parseBibliography`. The package owns its form |
| Citation database | paths of the libraries of one document | The front matter of the document names them; without it, the main library of the settings holds (FR-031) |
| Problem | resource (style, library, bibliography), path, cause | The card app shows one notice for each file with a problem (FR-033) |

States of a citation on a card: source (the library is not ready), formatted, unknown key (the source stays and the tooltip names the key), failed (the notice gives the cause).

## 6. Figure

| Field | Values |
| --- | --- |
| Language | `tikz`, `tikzcd` |
| Origin | text of the document, or a `.tikz` or `.tikzcd` file |
| Source | the text that the compiler gets. Together with the preamble it is the key of the cached SVG, as now |
| Display size | width and height from the attributes |

States on a card:

| State | Shows | Next |
| --- | --- | --- |
| Compiled | The SVG | An edit of the source gives "not compiled" |
| Requested | `Loading diagram…`, while the first request for the figure runs | The answer gives one of the other states |
| Not compiled | The text of FR-050 for a figure with no compiled result | The diagram job gives "compiled" or "failed" |
| Failed | The message and the compiler log | An edit, or **Rebuild**, gives "not compiled" |

A figure in the preview pane is not in this table. It has no key and no place in a store.

An **edit session** has an identity, a document, a language and the command of the editor. The states and their order are those of `Z/source/app/util/tikz-edit-session.ts` and `ME/tikz-edit-sessions.ts`, which the package takes over.

## 7. Findings of the checks

| Entity | Fields | Rule |
| --- | --- | --- |
| Check request | check, text, context, language | Two requests with equal text and settings share one run |
| Finding | range, severity, message, source, rule, replacements | The range is in the text that was checked. The card app maps it to the field; a finding outside the two fields does not show (FR-084) |
| Failure | check, cause | One entry at the start of the field; for LanguageTool the text in the label line (FR-085) |

- The checked text of a card is the text of its deck with the present text of both fields.
- The editor drops the result of a run when its text changed after the start. CodeMirror's lint extension does this.
- A card has no action that changes a dictionary or a rule (FR-086).

## 8. Comparison case

| Field | Content |
| --- | --- |
| `id` | One name in the set |
| `contract` | File and section, and the number of the open point if the case settles one |
| `text` | A file in `texts/` |
| `access`, `mode`, `settings` | How the editor starts |
| `steps` | Caret, click, key, typed text, menu choice |
| `expect` | What shows, what does not show, tooltip, menu, notice, whole source, opened address, clipboard |
| `cards` | Only for a difference that a requirement states: the requirement and its result |

Research, section I gives the type. The check of the set refuses a case with a `cards` field that names no requirement of FR-020 to FR-064 or FR-080 to FR-087.

Sections 17 and 18 of text-and-tables.md have no case, because a case has no review session and no annotation. The journeys review-diff-composite and annotation-panel test them. A card has neither (FR-070).
