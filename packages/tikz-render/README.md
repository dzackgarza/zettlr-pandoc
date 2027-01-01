# TikZ render

Compiles one TikZ or tikzcd diagram to an SVG figure and shows the figure. The
package holds no diagram editor: the graphical editor is the separate
application [Visual TikZ Editor](https://github.com/dzackgarza/visual-tikz-editor),
which Zettlr starts on a diagram.

The package imports nothing from the application. It takes the source
blocks and the request and result types of a diagram from
`@dzack/pandoc-editor/tikz/source-block` and `@dzack/pandoc-editor/tikz/types`. Import a module by its path:

```ts
import { TikzFigures } from "@dzack/tikz-render/figure-owner";
import TikzPreviewPane from "@dzack/tikz-render/ui/TikzPreviewPane.vue";
```

| Module                                                  | Content                                                                                                                                                            |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `figure-owner`                                          | `TikzFigures`: the owner of the figures. It compiles a figure, keeps it, and tells when a file of it changed. Node only.                                            |
| `tikz-render`                                           | The configuration and the results of a render, and the template and data directory lookups. Node only.                                                             |
| `compiler-log`                                          | The TeX log lines that a failed compilation reports.                                                                                                               |
| `mathjax-config`                                        | `mathJaxPackages`, the TeX packages of each renderer; `parseMathJaxMacros`, the format of the central projection. A malformed entry throws. |
| `tex-command-declarations`                              | The commands that a TeX source declares.                                                                                                                           |
| `live-preview`                                          | `TikzLivePreviewController`: the figure of the block that the author edits, which request is current, and which figure shows meanwhile.                            |
| `host`                                                  | `TikzFigureSource` and `TikzPreviewHost`: what the views need from their application.                                                                              |
| `ui/TikzPreviewPane.vue`                                | The preview pane: figure, compiler status, rebuild, fullscreen. The `actions` slot takes controls of the application. Fullscreen begins at the CSS property `--window-content-top` (0 where it is not set): an application whose window has its buttons on the page sets it to the lower edge of its title bar. The fullscreen view has the keyboard, so no key reaches the text under it, and Escape ends the view unless a menu or a dialog above it takes the key. |
| `ui/TikzCompilerPreview.vue`, `ui/TikzFigureViewer.vue` | The parts of the pane.                                                                                                                                             |
| `figure-frame` | The place of the coordinates of a picture in its SVG, and where the next figure stands so that the unchanged parts do not move. |

An application makes one `TikzFigures` and asks it for each figure:

```ts
const figures = new TikzFigures({
  config: async () => config, // a TikzRenderConfig
  enqueue, // adds a compile to the queue of the processes of the application
  invalidated: (keys) => showAgain(keys),
  report: (error) => log(error),
});
const { key, result } = await figures.figure(request, { priority: 10, signal });
```

- Requests for one figure share one compile, at the highest `priority` that a
  caller gave. An aborted `signal` gives up the figure. A waiting compile that
  no caller wants leaves the queue. A running one goes on to its end and its
  answer is kept. Call `replaced` when the author wrote another text in the
  place of the figure, and `documentGone` when a document closed or left the
  workspace: a compile that runs for that document alone then ends.
- Call `editing` when the author comes to a figure and with each text that the
  author wants the figure of, and `editingEnded` when the author leaves the
  figures of a document. One compile then waits with the template read, outside
  of the queue, and the next text of the edited figure takes it. `osPriority`
  of the options is the share of the processors for that compile.
- `enqueue` gives a compile its turn: the signal that ends it, and the share of
  the processors for its programs (`osPriority`, a value of
  `os.constants.priority`).
- The owner watches the files of each figure that it answered. After a change
  it calls `invalidated` with the keys. A request with one of these keys
  compiles again. Call `contextChanged` after a setting changed that `config`
  reads.
- `check` gives the outcome of the compile without the markup, for a lint.
- `timeoutMs` of the configuration is the time that one compile may take. A
  compile that takes longer is stopped with each process that it started, and
  the result is `render-timeout`. A compile that ends leaves no process and no
  file in the temporary directory.
- `close` stops each compile and each watch.

## The filter and the template

- **One filter.** Each compile runs the figure job of `filters/tikzcd.lua` of a
  Pandoc data directory: `pandoc lua tikzcd.lua` reads the Markdown of a figure
  and writes its HTML. `resolveTikzDataDir` takes the configured
  directory when the setting names one, else `~/.pandoc`; without a filter
  there it throws, and no copy of the package takes its place. The filter
  loads no other Lua file, so the directory needs only that file.
- **The protocol line.** The first line of the filter is
  `local ZETTLR_TIKZ_RENDER_PROTOCOL = <n>` (the contract of
  `dzackgarza/pandoc-config`, section "The `tikzcd.lua` filter contract" of
  its `AGENTS.md`). The shared reader also accepts a legacy standalone
  `-- ZETTLR_TIKZ_RENDER_PROTOCOL = <n>` declaration and spacing/CRLF variants. A filter whose number is not `TIKZ_RENDER_PROTOCOL` is refused
  by `resolveTikzDataDir` and by the start preflight. Raise both numbers
  when the application needs a behaviour of the filter that an older
  filter does not have. `local ZETTLR_TIKZ_FIGURE_JOB = <n>` numbers the rules of
  the figure job in the same way (`TIKZ_FIGURE_JOB`). It is a number of its own
  because a program that runs the filter without the job goes on to work.
- **One LuaLaTeX reads the template for many figures.** Nearly all of the time
  of a compile is the time in which LuaLaTeX reads the template. With
  `TIKZ_TEX_SERVE=1` the filter starts a LuaLaTeX in the folder
  `TIKZ_TEX_FOLDER`, and writes `[tikzcd-template-loaded]` to stderr when it
  has read the template. A figure job with the same folder asks this LuaLaTeX
  for the figure: the process makes a copy of itself (a fork), and the copy
  compiles the figure. TeXpresso keeps a TeX process at a place of a document
  in this way, and Chromium starts its renderers from a process that has all
  libraries loaded (the zygote). A dumped format (mylatexformat, as LaTeX
  Workshop and AUCTeX use it) is no way here: it keeps nothing of Lua, and
  OpenType fonts, `graphdrawing` and a library of the template are Lua. To put
  all figures in one document (preview-latex) is no way either: a command that
  one figure changes is another one in the figures after it, and the first
  figure is there when the last one is. The owner keeps one LuaLaTeX for each
  directory of documents while a figure waits for it or the author edits a
  figure there, and stops it when a file of the template, the filter or a
  setting changes.
- **The template is not part of the data directory.**
  `resolveTikzTemplatePath` gives `~/.pandoc/templates/standalone-tikz.tex`
  for each data directory, so a configured filter is never a second owner
  of the preamble. The package makes no preamble and adds no macros of its
  own. `definitions` of a request holds the `\newcommand` lines of the
  document that the figure uses: a figure is a TeX job of its own, so without
  them a command that the document defines is undefined in the figure. The
  request puts them before the figure, and the filter puts them into the
  preamble, as it does in an export. The lines of an error count from the
  figure.
- **The cache key holds the template graph.** `tikzTemplateDependencyHash`
  hashes each file that the template reaches through `\usepackage`,
  `\input`, `\include` and `\usetikzlibrary`, and a Lua file of it through
  `require`, under `~/.pandoc`, by its path relative to
  `~/.pandoc` and its bytes, in sorted order. A TeX package of the system is
  outside the graph. The owner reads the graph once and watches its files,
  because the macro files can change while the application runs.
- **The request.** `docPath` is the document of the figure; the empty
  string is a buffer without a file, and the filter then resolves `\input`
  from the working directory. `TikzRenderConfig.env` is the environment of
  each process of the render; the package reads no environment of its own.
- **The results.** A tool that is not on the `PATH` is `missing-tools`; a
  tool that fails its probe for another cause is `toolchain-probe-failed`
  with that cause, and the other tools are not probed. A render that a
  signal ends is `render-terminated` with the signal, and one that passes
  `timeoutMs` is `render-timeout`. A figure that the filter left out of
  the HTML is a `compile-error`. The path of the lightbox SVG holds a hash
  of the SVG, so a figure that a rebuild changed reaches a viewer that
  shows the old one.
- **Stored renders.** A good render writes `render-<key>.json` in `cacheDir`:
  the HTML of the filter and the lookup record of the filter. The author waits
  for the figure, so the write does not wait until the disk has it (no
  `fsync`). A crash of the machine can leave such a file incomplete; it is then no JSON
  text, and the figure compiles again. The key holds the protocol number, the kind,
  the language, the directory of `docPath`, the source, the figures source
  directory and the hash of the template graph. The record is what the
  filter wrote to `TIKZ_INPUT_LOOKUPS_FILE` during the render, one object
  for each step: `file` (a path that the filter tested, and whether a
  file was there), `directory` (a directory that it listed, whether it was
  there, and its entries joined with `/`; their order has no meaning) and
  `read` (an input file that it read, with the SHA-1 of that content). A
  source without an `\input` has an empty record. A later request with the
  same key gets its result from the stored HTML when each step of the
  record still has the same result: it starts no process. The owner checks
  this once and watches the paths of the record after that. The package puts no hash of its own into the record,
  so a file that changes while its figure compiles does not match it.
  `cachePolicy: 'refresh'` reads no stored render and replaces it.
- **Scratch directories.** Each render has a temporary directory of its
  own, which the render removes. At the exit of the application the package
  removes each directory of a render that did not end; the exit listener of
  `@dzack/external-process` runs before it and stops the processes.

## Tests

The compile cases run the real toolchain with the filter of
`test/fixtures/tikz-data`, a copy of the filter of `pandoc-config`
(`PROVENANCE.toml` names the commit), and a small template. On a machine
without lualatex and pdf2svg the same cases expect `missing-tools`.

The application supplies a `TikzFigureSource`, which asks the owner (in Zettlr,
through the port to the workspace service) and keeps the valid figures of the
window. The editor makes one `TikzLivePreviewController` from it and gives it
the block with the caret; `block` of a target names that block while edits move
it. The pane takes the controller as `preview`, and a `TikzPreviewHost`:
`figureUrl` gives the URL of a rendered figure, and `reportError` takes an
error for the application log.

Run the tests of the package with `just test-file packages/tikz-render/test/<file>`.

## Consumer releases

The workspace packages `external-process`, `pandoc-editor` and `tikz-render`
are released together for the standalone editor. From
a committed revision, run `scripts/package-tikz-render.sh OUTPUT_DIRECTORY`
and publish the three resulting npm tarballs on a GitHub release named
`tikz-render-v<VERSION>` (not the latest desktop application release). The
renderer archive declares the matching archives of the other two packages as its
dependencies. Consumers pin the renderer release asset in their manifests and
lockfiles; they do not need a Zettlr checkout or a private Pandoc tree.
The optional `LOCAL` argument creates local-only archives for testing
before publication; never commit a consumer dependency on those archives.
