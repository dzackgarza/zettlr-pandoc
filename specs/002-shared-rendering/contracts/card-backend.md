# Contract: backend actions of the card app

Short forms are those of [research.md](../research.md). An action is one JSON object on standard input of MF/backend.py and one JSON object on standard output, as now. Each request model forbids extra fields. A failure ends the action with an error, which the web view shows as now. Rust (MF/src-tauri/src/lib.rs) and the browser build (MF/vite.config.ts) send each action to a queue.

No action here writes a file of Zettlr, a deck, or the learning record.

## 1. Settings and view

```python
class SettingsInput(BaseModel):
    action: Literal["settings"]

class SettingsReply(BaseModel):
    path: str                       # user_config_path("Zettlr-Pandoc") / "config.json"
    state: Literal["absent", "invalid", "read"]
    cause: str | None               # only for "invalid": the error of the JSON parser
    values: JsonValue               # only for "read"
    home: str
    texinputs: str | None

class ViewStateInput(BaseModel):
    action: Literal["view-state"]

class StoreViewStateInput(BaseModel):
    action: Literal["store-view-state"]
    view: ViewState

class ViewState(BaseModel):
    renderingMode: Literal["preview", "raw"] | None
    readability: bool
    allowedFrameHosts: list[str]
```

- `values` does not have `editor.lint.languageTool.username` and `editor.lint.languageTool.apiKey`. The process `check-host` reads them itself.
- The web view checks `values` with `readEditorSettings` (FR-042).
- The view state is in `user_config_path("math-flashcards") / "view.json"`. No file gives `renderingMode` null, readability off and no host. A null mode means that the setting `display.renderingMode` holds (FR-045).

## 2. Citations

```python
class CitationSourceInput(BaseModel):
    action: Literal["citation-source"]
    path: str
    parser: int                     # PARSER_VERSION of the package

class CitationSource(BaseModel):
    state: Literal["ready"]
    path: str
    hash: Digest
    text: str
    record: JsonValue               # the kept parse, or null

class CitationSourceFailure(BaseModel):
    state: Literal["failed"]
    path: str
    cause: str

class StoreCitationParseInput(BaseModel):
    action: Literal["store-citation-parse"]
    path: str
    hash: Digest
    parser: int
    record: JsonValue

class AttachmentAccessInput(BaseModel):
    action: Literal["attachment-access"]
    files: list[str]
    server: str | None              # zotero.localServer; null asks for the files only
    citekey: str

class AttachmentAccess(BaseModel):
    existing: list[str]
    zotero: JsonValue               # reply of `item.attachments`, or null
    cause: str | None               # when the server gave no reply
```

- The kept parse is below `user_cache_path("math-flashcards")`. It is a cache: a removal loses no data.
- Rust adds the folder of the path to the scope of the watch after `citation-source`. The browser build does the same in `/api/watch`.

## 3. Web pages

```python
class FetchPageInput(BaseModel):
    action: Literal["fetch-page"]
    url: str
    accept: Literal["text/html", "application/json"]

class FetchedPage(BaseModel):
    url: str                        # after redirects
    contentType: str
    body: str | None                # null when the type does not agree with `accept`
```

The request is GET, for `http` and `https` only. It has a queue of its own.

## 4. Figures

- `render-diagram` gets `language: Literal["tikz", "tikzcd"]` and the forms of FR-050. Its reply has one of: the SVG; not compiled; failed, with the message and the compiler log of the last job. It starts no compile.
- `compile-diagrams` compiles every form that the contract recognises. A failure has path, language, source, message and compiler log. It keeps the failures of the last job in the cache database, so `render-diagram` can answer "failed" after a new start.
- `preview-diagram` compiles one text for the preview pane and returns the SVG text or the failure. Its store is a temporary directory, which it removes before the reply. It has a queue of its own (FR-053).

```python
class PreviewDiagramInput(DeckInput):
    action: Literal["preview-diagram"]
    language: Literal["tikz", "tikzcd"]
    source: str
    refresh: bool                   # true: do not look in the store of the diagram job
```

## 5. Long-lived processes

Both start at their first use. Each request and each result is one JSON line. Results come in any order and at any time. Rust sends each line to the web view as an event, and the browser build sends it on the connection of the development server. The end of input ends every child process and then the process itself.

### 5.1 `backend.py tikz-edit-host`

| Request | Fields |
| --- | --- |
| `open` | `id`, `language` (`tikz`), `source`, `path` of the deck, `command` |
| `open-file` | `id`, `file`, `path`, `command` |
| `close` | `id` |

| Event | Fields | Meaning |
| --- | --- | --- |
| `outcome` | `id`, `outcome` | `TikzEditOutcome` of host.md: the editor runs, or the command is absent |
| `source` | `id`, `source` | The editor saved the text |
| `ended` | `id`, `code` | The editor ended |

The rules are those of Z/source/app/util/tikz-edit-session.ts: a session has its own directory and its own process group. `watchfiles` reports the saves.

### 5.2 `backend.py check-host`

```python
class WordsCheck(BaseModel):
    action: Literal["words"]
    id: str
    words: list[str]

class Suggest(BaseModel):
    action: Literal["suggest"]
    id: str
    word: str

class FlowmarkRun(BaseModel):
    action: Literal["flowmark"]
    id: str
    path: str
    text: str
    context: JsonValue
    timeout_ms: int

class LanguageToolRun(BaseModel):
    action: Literal["language-tool"]
    id: str
    text: str
    language: str

class Cancel(BaseModel):
    action: Literal["cancel"]
    id: str

class CheckDone(BaseModel):
    type: Literal["done"] = "done"
    id: str
    output: str

class CheckFailed(BaseModel):
    type: Literal["failed"] = "failed"
    id: str
    kind: Literal["absent", "error", "timeout"]
    cause: str
```

- `words` and `suggest` use the dictionaries of `selectedDicts`, `user.dic` of the fork and the replacement words of the automatic correction.
- `flowmark` asks the one `flowmark-server` of the host for `textDocument/diagnostic` on the text, and answers its `workspace/configuration` with the context. `output` is the JSON of the diagnostics.
- `language-tool` sends the text, divided by the command `flowmark.annotatedText`, to the one server of LanguageTool.
- `cancel` ends the wait of the request `id`. A run that no request waits for ends in the server too.
- Requests with an equal text and equal settings share one run.
- `kind` `timeout` comes only from the limits that the fork already has: `timeout_ms` from `editor.lint.flowmark.timeoutMs`, and the limit of its LanguageTool check.
