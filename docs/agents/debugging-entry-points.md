# Debugging entry points

- **Export not working?** `just export-headless PDF.yaml <file>.md` runs the literal
  `makeExport` headlessly (`scripts/harness/`, electron stubbed at `require`), building
  the same profile list the GUI sees — reproduces export bugs without the app.
- **"App isn't showing my change"?** Run `just verify-build-only`. If the asar is
  stale, the desktop launcher runs `just package` before it starts the binary.
  Use `just launch-desktop` for a direct development run.
- **Editor math not rendering?** `test/editor-latex-delimiters.spec.ts` and
  `test/editor-math-widget.spec.ts` drive the parser and a real `EditorView`
  headlessly. Check the canonical source under `~/.pandoc/styles/macros/` and the
  generated `~/.pandoc/templates/css/mathjax-macros.json`; the desktop launcher
  regenerates that central projection before launch. It also writes
  `packages/pandoc-editor/src/references/generated/authoring.ts` from
  `~/.pandoc/filters/authoring.py`: the theorem families, aliases, proof
  classes and term syntax of the editor. Change them there, not in the file.
- **Logs:** launcher `~/.cache/zettlr-pandoc-dev.log`; app `~/.config/Zettlr-Pandoc/logs/`.
- **In-editor Markdown linter** is the lint engine of Flowmark, through its
  language server `flowmark-server` (`source/workspace-service/flowmark/`):
  the workspace service starts it once, as an editor starts `ruff server`, and
  asks it with the requests of the Language Server Protocol
  (`textDocument/diagnostic`, `textDocument/formatting`). It gives the settings
  and the lint context of each text as the answer to `workspace/configuration`.
  An end of the server fails the requests that it has, with the end of its
  standard error; the next request starts another one, and so do a Flowmark
  update and Retry. Flowmark is a system tool like pandoc, not a vendored copy:
  startup reads the uv tool's PEP 610 metadata through the same interpreter
  that supplies the identity of the lint results. An editable installation stays on its
  selected checkout: startup runs `uv tool upgrade flowmark`, which gives the
  tool the commands and dependencies that the checkout has now. A missing or managed tool gets `uv tool install --upgrade`
  for the main branch of `dzackgarza/pandoc-flowmark` in the background.
  A metadata error stops the update before installation
  (`source/app/util/flowmark-update.ts`). A failed update (no network, a broken
  main) keeps the installed Flowmark and stays in the task list as a failed task; it never
  stops the app. `just install-flowmark` installs the same source for CI and
  tests. The editor has no rule/linter layer of
  its own: external providers implement the editor-neutral contract in
  `source/common/diagnostics/external-linter.ts`, and exactly one
  CodeMirror bridge exists at
  `source/common/modules/markdown-editor/diagnostics/external-linter-adapter.ts`.
  Flowmark, the spelling and LanguageTool are sources of
  `textDocument/diagnostic` of the app's own language server
  ([§32](language-server.md)); an edit cancels the request about the old
  text. Editor integration is registration-only through
  `markdown-editor/diagnostics/markdown-diagnostic-plugins.ts`.
  Provider-specific code must not call CodeMirror's `linter(...)` or define
  editor-owned lint semantics. Flowmark owns the whole lint surface for Pandoc mathematics:
  Markdown structure, the TeX inside math and raw TeX (commands, macros,
  packages, resources), notation, cross-references, citations and TikZ
  compiler findings. Those rules live in the Flowmark package itself
  (`src/flowmark/lint_authoring.py` in pandoc-flowmark), not in this repository.
  Every Flowmark rule has a stable rule id and must be runnable from the
  Flowmark CLI (`flowmark-lint` runs the same engine). Rule
  enablement/severity/options belong to Flowmark config.
  Zettlr supplies only context data (`source/app/util/flowmark-lint-context.ts`:
  macro source paths, the retired-name map `~/.pandoc/styles/shortcuts.json`
  (`tex.macro_aliases`), active packages, workspace reference resolutions,
  bibliography file paths (`document-bibliographies.ts`: the files that the
  linted text names, by the rules of citeproc; the Project comes from the folder
  of the document, so an open document whose file was removed keeps it),
  compiler findings) and must not own any rule decision or run
  a CodeMirror linter of its own. Macro-sensitive rules load the declared macro
  sources themselves, so the same checks run from `flowmark-lint`; do not
  precompute a GUI-owned macro inventory for linting.
- **LanguageTool** (`source/workspace-service/language-tool/`) is a client of
  the HTTP API of LanguageTool, as the LanguageTool extensions of other
  editors are. The server is the one on this computer
  (`local-server.ts`: `languagetool-server`, or else `languagetool --http`),
  that of languagetool.org, or the one of the preferences.
  - *The local server* starts with the first check and stays, with its rules
    and the findings of the sentences that it checked (`cacheSize`,
    `pipelineCaching` in `languagetool.properties` of the user data). It
    accepts connections from this computer only. It ends when the author
    switches LanguageTool off or chooses another server, and with the app,
    also after a crash. An end makes the next check start another one.
  - *Math and TeX.* `flowmark-server` divides the text into prose and markup
    (its command `flowmark.annotatedText`), in the form of the parameter
    `data` of `/v2/check`. LanguageTool reads the markup as the word that
    stands for it and gives each finding as a place in the whole text, so no
    code here maps offsets.
  - *A check is kept with its text* (`LanguageTool.run`). Editors that show
    one text, and a word that enters the user dictionary, cause no second
    check. An answer that failed is not kept.
  - *A check that did not run* shows its cause in the status bar of the
    editor and gives the document no mark.
  - *Proof:* `test/language-tool.spec.ts`, with the installed LanguageTool
    and with a server that has the same API and fixed findings.
- **Lint tooltip and a late linter:** each linter of the editor (Flowmark,
  spellcheck, LanguageTool) has its own runs (`LinterRuns` of
  `external-linter-adapter.ts`), and its answer replaces its own diagnostics
  only. The answer is still a transaction that sets the diagnostics of the
  editor, and CodeMirror hides the tooltip of a lint mark on each of these. A
  pointer that rests gets no tooltip again. `lintTooltipHideOn` is the `hideOn`
  of each linter: the tooltip stays when the diagnostics of its range are the
  same objects before and after the transaction, and goes away as CodeMirror
  decides for each other transaction. So `currentDiagnostics` copies only a
  diagnostic that an edit moved: the actions of a tooltip find their
  diagnostic by its object. Do not wait for all linters before the first
  marks. Proof: `test/editor-lint-tooltip.spec.ts`,
  `test/external-linter-adapter.spec.ts`, `e2e/lint-tooltip-late-linter.spec.ts`
  (a LanguageTool server of the spec that keeps its answer).
- **Document lint:** every Flowmark lint, from an editor, the Problems view,
  Fix All or the agent API, goes through `DocumentLint` of the workspace
  service (`source/workspace-service/document-lint/`, [§31](workspace-service.md)).
  The main process has no code that runs the lint.
  - **One executor.** Each run is a task of `ProcessQueue`
    (`process-queue.ts`, `p-queue`), which runs the TikZ figures too. What no
    one waits for has places of its own.
    The priority says who waits: what the author or an agent asks for by
    name, then the edited document, then what other editors show, then the
    rest of the workspace. Two callers of one text share a run
    (`lint-run.ts`). The run ends, with its Flowmark process, when its last
    caller leaves. An edit ends the run of the old text; it does not end a
    run that was asked for by name. No run waits for a pause of the author:
    `@codemirror/lint` waits its `delay` after an edit, and nothing else
    waits.
  - **A result has its inputs with it.** `LintInputs` (`lint-inputs.ts`)
    names each thing that a lint reads besides the text, with its value: the
    fixed vocabulary (`FLOWMARK_HOST_VOCABULARY`), `TEXINPUTS` and the link
    format (`settings`), the Flowmark install (`flowmarkInstallIdentity`), the
    content of Pandoc's `authoring.py`, `authoring.json` and
    `citation-forms.json`, of the macro tree, `mathjax-macros.json`,
    `shortcuts.json` and the Flowmark config files, the
    project, what the document cites in its bibliographies, what every TikZ figure compiles with (`tikz-context`), the files
    that each figure of the document looked up (`figure:…`), and the
    resolution of each label and each wikilink of the document. A LaTeX file
    has the labels of its LaTeX document (`latex`) for these. The owner of
    the TikZ figures reads and watches the files of the figures
    (`TikzFigures.input`, [§7](tikz.md)); the lint has no watch of its own on them. `LintResultStore` keeps the last result of each
    document with these names and values in `userData/derived-state.sqlite`.
    A result is current while its text and each value are the same.
  - **A bibliography is an input by what the lint reads in it.** Flowmark
    answers the keys of a file (`flowmark.bibliographyKeys`), and the lint
    keeps them for all documents. A document has one input for each work that
    it cites (`citation:…`), and the set of all keys only when it cites a
    work that no file has, because Flowmark offers the keys that are like it.
    A document that cites nothing depends on no entry.
  - **A failed run is kept with the results.** `LintResultStore` keeps the
    run that Flowmark could not finish for its document, with its inputs,
    beside the last result. The same text with the same inputs does not run
    again in the background, also after a restart. Retry and another
    installed Flowmark remove the failures. A Flowmark process that ended or
    did not start says nothing of the document: that failure is kept for the
    session only.
  - **The time limit grows with the text.** `editor.lint.flowmark.timeoutMs`
    is the limit for a text of up to 100,000 characters and grows in
    proportion after that (`flowmarkTimeLimit`). It ends a request that would
    never be answered. A lint that is slow for its length is a defect of
    Flowmark, which is ours to repair, and no reason for a higher limit.
  - **A change asks only for the documents that read it.** The store finds
    the results that were made with a changed input. Nothing goes through
    the workspace to look for outdated results, and the start of the app
    lints nothing that has a current result. A new input that Flowmark reads
    must get a name in `LintInputs`, or results go stale silently.
  - **The lint reaches the editor and the Problems view on the language
    server protocol** ([§32](language-server.md)): an editor asks with
    `textDocument/diagnostic`, the view with `workspace/diagnostic`, and
    `workspace/diagnostic/refresh` tells a window that a result it had is
    outdated though the text is the same. The channel `document-lint` has
    only what the standard has no request for: the retry, the plan of the
    fixes, the kept results for the agent API, the updates of Flowmark and
    the TeX vocabulary.
  - `/v1/lint` with `scope=workspace` or `all` reads the kept results: each
    has `current` and `lintedAt`, and a document never linted is listed under
    `pending`.
  - Proof: `test/document-lint-requests.spec.ts` (priority, sharing, the end
    of a process), `test/document-lint-cache.spec.ts` (what makes a result
    outdated), `test/document-lint-failure.spec.ts`,
    `e2e/lint-failure.spec.ts`.
- **Problems view:** the left activity bar and View menu open
  `win-main/sidebar/ProblemsView.vue`. While it is open
  it has one request `workspace/diagnostic` at the language server, which
  sends each document one time and then each document that changed, as
  partial results. The view filters by the active
  workspace, and shows pending and stale documents. `problem-list.ts` makes
  one flat list of groups and findings, and the view draws the rows in its
  visible part only (`@tanstack/vue-virtual`): a long document can have tens of
  thousands of findings. Clicking a finding opens
  its document with the caret at the finding. A finding with a current
  machine `fix` uses `apply-lint-fix`, which checks the kept finding and
  applies its edit through the guarded Fix All transaction.
- **Background work is visible:** a Flowmark format, the background lint
  queue, the startup Flowmark update and each index of the workspaces each register a long-running task
  (`LongRunningTaskProvider`). The status bar names the newest running task
  with its elapsed time; its indicator opens the task list. The status bar
  has the indicator only while the list holds a task, and a window has a
  limit of active WebGL contexts: an indicator that leaves gives its context
  back (`IrisIndicator.dispose`, the extension `WEBGL_lose_context`). Proof:
  `e2e/task-indicator-webgl-context.spec.ts`. A routine task
  ends through `settleTask`: a success leaves the list, a failure stays
  listed with its error. Each path out of the work, a rejection too, ends
  its task. New background work registers a task the same way. A file that
  goes away between the list of the index and its read is not a failure
  (`test/fsal-reindex.spec.ts`).
- **Fix All:** a Flowmark diagnostic carries a `fix` (a machine-applicable
  edit that keeps the meaning of the text) beside its `suggestions` (edits
  that need the author's choice). Only a `fix` is ever applied without the
  author. The Format menu items `menu.fix_all_document`, `menu.fix_all_open`
  and `menu.fix_all_workspace` (also in the Ctrl+P launcher) open
  `win-main/FixAllDialog.vue`. It asks `preview-fix-all`
  (`commands/fix-all.ts`) for a plan: `plan-fixes` of the workspace
  service lints each document of the scope by name, the text of an open
  document first, and `fixEdits` takes its
  fixes in source order, skipping overlaps. The dialog shows the count per
  rule and per document; on confirmation `commit-fix-all` applies that plan
  through `WorkspaceEditProvider`, which refuses the whole plan when a
  document changed after its hash was taken. One pass applies one round of
  fixes; a fix that exposes another needs a second run.
- **TeX command completion offers what `tex/unknown-command` accepts.** The
  language server (`language-server/tex-completion.ts`) reads the vocabulary
  from `DocumentLint` (`util/flowmark-tex-vocabulary.ts`), which asks the
  Flowmark server (`flowmark.texVocabulary`) with the `tex` context of the
  lint. It answers Flowmark's TeXstudio index and the packages that the context
  loads (the host packages and the packages of the central macro tree). The
  server adds the packages that the TeX of the document loads, by Flowmark's rule
  (`collectTexContext`), and offers the commands of their closure. The app
  holds no copy of the index. A service process reads the vocabulary one time:
  a Flowmark update or a change of the packages of the macro tree reaches the
  next process. Proof: `test/texstudio-command-index.spec.ts` (the lint and the
  completion agree), `test/tex-command-completion.spec.ts`,
  `e2e/autocomplete-language-sources.spec.ts`.
- The project's own source code is checked by the global ai-review-ci bun
  profile (`just test-commit`, `just test-ci`), not by a repo-local linter.
