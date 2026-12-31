# Pandoc editor

CodeMirror's Pandoc editing surface, shared by Zettlr and embedded card fields.
Markdown remains the document. The package owns the parser, syntax styles,
themes, list indentation, source selection, and the standard live-preview
renderers for emphasis, headings, links, code, blockquotes, tasks, rules, and math.

Install this workspace package with the fork's `@lezer/markdown` dependency.
Use one CodeMirror and Lezer instance throughout the host.

```ts
import { markdownEditor } from "@dzack/pandoc-editor";
import "@dzack/pandoc-editor/editor.css";
import { defaultEditorSettings } from "@dzack/pandoc-editor/settings";
import { host } from "./editor-host";

const extensions = markdownEditor({
  host,
  settings: defaultEditorSettings(),
  view: { renderingMode: "preview", dark: false },
});
```

`host` is an `EditorHost` (`src/host.ts`), and each member is required.

- `ui`: the translation of a text, a notice, the record of a failure, the format
  of a date, and the platform.
- `menus.show`: a context menu at a position.
- `math`: an equation as a drawn element, and as HTML. The host owns its MathJax
  runtime and macros. The package gives it the definitions of the document that
  the equation uses.

The package owns equation widgets and the interaction that reveals source.
`equationMenus` (`src/renderers/render-math.ts`) takes the menu of a drawn equation.

`settings` are the values of `config.json` that both applications read
(`src/settings.ts`). They give the constructs that are drawn, the size of images,
the form of a wikilink and the theme. `view` gives Preview or Raw and the dark or
light form of the theme. `setRenderingMode` (`src/view-mode.ts`) changes the mode of
an open editor.

Zettlr adds the renderers that are not in the package yet through `hostRenderers`:
citations, resolved references, media, diagrams, tables, and Pandoc semantic
containers. A dispatch of `renderingUpdateEffect` (`src/util/configuration.ts`)
changes the rendering configuration of an open editor. The review field of Zettlr
provides `previewSuppression`: a query for the ranges that stay source, and the
ranges that each transaction changed, so a renderer computes again only those
ranges.

Subpath exports serve Zettlr's other editing surfaces. Pure delimiter helpers
remain independent of CodeMirror so server-side Markdown conversion can use them.
