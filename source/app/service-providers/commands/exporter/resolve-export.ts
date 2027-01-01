/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The resolved form of an export
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What an export runs is decided in more than one place: the
 *                  defaults file of the item, the settings, the Project, and
 *                  the recipe of ~/.pandoc. The functions here decide the
 *                  effective filter chain, the effective template, the
 *                  macro input of a writer whose template does not own its
 *                  math, and the effective citation style. The defaults
 *                  writer of the export calls them, and `resolveExport` puts
 *                  the same decisions into one record that a window shows
 *                  and that the log keeps: what a window shows is what runs.
 *
 * END HEADER
 */

import { EXT2READER, isHtmlWriter, isTexWriter } from "@common/pandoc-util/pandoc-maps";
import { parseReaderWriter } from "@common/pandoc-util/parse-reader-writer";
import { numberingScheme } from "@dzack/pandoc-editor/references/numbering-scheme";
import type { ExportItem, ExportItemOrigin } from "./export-items";

/** A value of an export, and where the export takes it from. */
export interface Sourced {
  value: string;
  /**
   * `export`: the export itself (the template or the style of a Project).
   * `defaults-file`: the defaults file of the item. `settings`: the
   * settings of the application. `pandoc-directory`: the template of
   * ~/.pandoc for the writer (`PANDOC_DIRECTORY_TEMPLATES`).
   */
  from: "export" | "defaults-file" | "settings" | "pandoc-directory";
}

/** The settings that decide what an export runs. */
export interface ExportSettings {
  /** The filters of `export.filters`, in their order */
  filters: string[];
  htmlTemplate: string;
  latexTemplate: string;
  cslStyle: string;
  cslLibrary: string;
}

/** What one export sets in the place of the settings (a Project). */
export interface ExportOverride {
  template: string | undefined;
  csl: string | undefined;
  /**
   * The LaTeX template of a Project, also for a writer that is no TeX: the
   * document is numbered as its PDF is (`numberingTemplate`).
   */
  texTemplate?: string | undefined;
}

/**
 * The filters that the application brings (`static/lua-filter`), in their
 * order: what the settings "Internal links" and "Remove tags" do to the
 * wikilinks and the tags of a document. They run in each export of a
 * Markdown document, as the document can set the same itself, and before the
 * filters of ~/.pandoc: `wikilinks.lua` makes a link or a text of each
 * wikilink.
 */
const SETTINGS_FILTERS = ["links.lua", "tags.lua"] as const;

/**
 * The filters of ~/.pandoc for the syntax that the editor resolves without a
 * setting, in their order, as the PDF recipe runs them: wikilinks, the
 * authored citation forms (`@stacks-04WM`), the numbers with the cross
 * references, and the environments of theorems, which reads the numbers.
 */
const SYNTAX_FILTERS = ["wikilinks.lua", "citation-forms.lua"] as const;
const NUMBERING_FILTERS = ["cross-references.lua", "convert_amsthm_envs.lua"] as const;

/**
 * The filter of ~/.pandoc that gives each cited work the alphabetic label that
 * the PDF prints. It runs immediately before citeproc, whose style prints the
 * label, and again immediately after it: the second run gives back the
 * metadata, which a Markdown output has too.
 */
const CITATION_LABELS_FILTER = "citation-labels.lua";

/**
 * Filters that a Pandoc export already runs: its own, and the program that
 * cross-references.lua runs itself. A second run would number a document
 * that has its numbers.
 */
const OWN_FILTERS: ReadonlySet<string> = new Set([
  ...SETTINGS_FILTERS,
  ...SYNTAX_FILTERS,
  ...NUMBERING_FILTERS,
  CITATION_LABELS_FILTER,
  "pandoc-crossref",
]);

/** Whether a reader reads the Markdown of the editor. */
export function readsMarkdown(reader: string): boolean {
  return EXT2READER["md"].includes(parseReaderWriter(reader).name);
}

/** Where the filters of an export are. */
export interface FilterDirectories {
  /** The Pandoc directory (~/.pandoc) */
  pandoc: string;
  /** The folder of the filters that the application brings (`AssetsProvider.filterDirectory`) */
  application: string;
}

/** What the settings do to the wikilinks and the tags of an export. */
export interface SyntaxSettings {
  stripTags: boolean;
  internalLinks: "full" | "unlink" | "no";
}

/** The filters of the application for the syntax settings, by their paths. */
export function settingsFilters(directories: Pick<FilterDirectories, "application">): string[] {
  return SETTINGS_FILTERS.map((name) => `${directories.application}/${name}`);
}

/**
 * The metadata from which those filters read the settings. The keys are not
 * those that a document sets itself (`zettlr.strip_links`, `zettlr.strip_tags`):
 * the metadata of a defaults file replaces the metadata of the document, and
 * what the document sets goes before the settings.
 */
export function settingsMetadata(settings: SyntaxSettings): Record<string, unknown> {
  return {
    "zettlr-strip-links": settings.internalLinks,
    "zettlr-strip-tags": settings.stripTags,
  };
}

/**
 * The syntax filters for a reader, by their paths. Only a Markdown reader
 * reads tags, labels and references of the editor's form.
 */
export function syntaxFiltersOf(reader: string, directories: FilterDirectories): string[] {
  const ofPandocDirectory = (names: readonly string[]): string[] =>
    names.map((name) => `${directories.pandoc}/filters/${name}`);
  return readsMarkdown(reader)
    ? [
        ...settingsFilters(directories),
        ...ofPandocDirectory([...SYNTAX_FILTERS, ...NUMBERING_FILTERS]),
      ]
    : ofPandocDirectory(SYNTAX_FILTERS);
}

/** The filters of a list that a Pandoc export does not run already. */
function additional<Entry>(filters: Entry[]): Entry[] {
  return filters.filter((entry) => !OWN_FILTERS.has(baseName(filterName(entry))));
}

/**
 * The filters that each Pandoc export runs before the filters of its
 * defaults file: those of ~/.pandoc for the syntax of the editor, which run
 * before each other filter, and the filters of the settings in their order.
 */
export function leadingFilters(syntaxFilters: string[], settingsFilters: string[]): string[] {
  return [...syntaxFilters, ...additional(settingsFilters)];
}

/**
 * The filter chain of a Pandoc export, in the order that Pandoc runs it: the
 * leading filters, the filter that removes the macro definitions, the
 * filters of the defaults file, where citeproc stands between the two runs of
 * the filter of the citation labels, then the last filter of the macro input
 * (`MacroInput`), which writes each formula for its writer.
 */
export function effectiveFilters<Entry>(
  leading: string[],
  defaultsFilters: Entry[],
  macroInput: MacroInput | undefined,
  pandocDirectory: string,
): Array<string | Entry> {
  const citationLabels = `${pandocDirectory}/filters/${CITATION_LABELS_FILTER}`;
  const declared = additional(defaultsFilters).flatMap((entry) =>
    filterName(entry) === "citeproc" ? [citationLabels, entry, citationLabels] : [entry],
  );
  if (macroInput === undefined) {
    return [...leading, ...declared];
  }
  const last = macroInput.lastFilter === undefined ? [] : [macroInput.lastFilter];
  return [...leading, macroInput.dropFilter, ...declared, ...last];
}

/**
 * The filters that a defaults file declares. Pandoc runs citeproc before each
 * other filter when a defaults file has `citeproc: true`. As an entry of the
 * filters it has a place in the chain of the export.
 */
export function declaredFilters(defaults: Record<string, unknown>): unknown[] {
  const filters: unknown[] = Array.isArray(defaults.filters) ? defaults.filters : [];
  return defaults.citeproc === true
    ? [{ type: "citeproc" }, ...filters.filter((entry) => filterName(entry) !== "citeproc")]
    : filters;
}

/**
 * The name of one filter of a defaults file. Pandoc takes a filter as a
 * path or a name, or as a mapping with its `path` and its `type`.
 */
export function filterName(entry: unknown): string {
  if (typeof entry === "string") {
    return entry;
  }
  if (entry instanceof Object && "path" in entry && typeof entry.path === "string") {
    return entry.path;
  }
  // A mapping without a path names a filter that Pandoc has itself
  // (`type: citeproc`).
  if (entry instanceof Object && "type" in entry && typeof entry.type === "string") {
    return entry.type;
  }
  return JSON.stringify(entry);
}

/**
 * The template of ~/.pandoc (`templates/`) that a Pandoc export of a writer
 * uses when no other template is set. Each of them owns the math of its
 * output: the HTML templates hold the MathJax configuration with the macros
 * that `bin/generate-mathjax-config.py` writes, and the TeX templates load
 * the style of the macro tree. They are the templates of the same directory
 * that the PDF recipe uses, so the application assembles no math itself.
 * The ConTeXt template loads the MathML module of ConTeXt, which typesets
 * the formulas of `CONTEXT_MATHML_FILTER`. A writer that is not listed has
 * no such template; Pandoc uses its own, and the writer gets the macros
 * from the reader (`macroInputOf`).
 */
export const PANDOC_DIRECTORY_TEMPLATES: Readonly<Record<string, string>> = {
  html: "pandoc_preview_template.html",
  html5: "pandoc_preview_template.html",
  html4: "pandoc_preview_template.html",
  s5: "pandoc_s5_template.html",
  slidy: "pandoc_slidy_template.html",
  slideous: "pandoc_slideous_template.html",
  dzslides: "pandoc_dzslides_template.html",
  chunkedhtml: "pandoc_chunkedhtml_template.html",
  revealjs: "pandoc_revealjs_template.html",
  latex: "research_draft.tex",
  pdf: "research_draft.tex",
  beamer: "research_beamer.tex",
  context: "pandoc_context_template.tex",
};

/**
 * The macro definitions of ~/.pandoc as an input of a Markdown reader:
 * `\newcommand` lines in a fenced div, which `bin/generate-mathjax-config.py`
 * of pandoc-config writes from the macro tree.
 */
export const MACRO_INPUT = "templates/css/math-macros.md";
/** The filter of ~/.pandoc that removes the div of `MACRO_INPUT` from the document. */
export const MACRO_INPUT_FILTER = "filters/math-macros.lua";
/** The filter of ~/.pandoc that gives ConTeXt each formula as MathML. */
export const CONTEXT_MATHML_FILTER = "filters/context-mathml.lua";

/**
 * How the macros of ~/.pandoc reach a writer whose template does not own
 * the math. The Markdown reader applies each `\newcommand` that it reads to
 * the TeX math of the inputs after it (the extension `latex_macros`), so
 * the writer gets the expansion of each macro: the OMML of Word, the MathML
 * of ODT, EPUB and JATS, the TeX of the expansion for a writer that keeps
 * TeX. The definitions are the first input; definitions after the use
 * expand nothing. `dropFilter` removes them from the document, as a writer
 * that keeps raw TeX would write them. `lastFilter` runs after each other
 * filter: for ConTeXt, which is no LaTeX, it gives each formula as the
 * MathML of texmath.
 */
export interface MacroInput {
  /** The absolute path of the definitions */
  file: string;
  dropFilter: string;
  lastFilter: string | undefined;
}

/** The macro input of a writer, or undefined for a writer whose template owns the math. */
export function macroInputOf(writer: string, pandocDirectory: string): MacroInput | undefined {
  return mathOwner(writer) === "template" ? undefined : macroInput(writer, pandocDirectory);
}

/** The macro input for an export without a template, or for a writer that needs one. */
export function macroInput(writer: string, pandocDirectory: string): MacroInput {
  return {
    file: `${pandocDirectory}/${MACRO_INPUT}`,
    dropFilter: `${pandocDirectory}/${MACRO_INPUT_FILTER}`,
    lastFilter:
      parseReaderWriter(writer).name === "context"
        ? `${pandocDirectory}/${CONTEXT_MATHML_FILTER}`
        : undefined,
  };
}

/**
 * The template of a Pandoc export. The template of the export (a Project)
 * goes first, then the template of the defaults file, then the template of
 * the settings for the family of the writer, then the template of ~/.pandoc
 * for the writer. Without any of them Pandoc uses its own template for the
 * writer.
 */
export function effectiveTemplate(
  writer: string,
  defaultsTemplate: string | undefined,
  override: ExportOverride,
  settings: Pick<ExportSettings, "htmlTemplate" | "latexTemplate">,
): Sourced | undefined {
  if (override.template !== undefined && override.template !== "") {
    return { value: override.template, from: "export" };
  }
  if (defaultsTemplate !== undefined && defaultsTemplate !== "") {
    return { value: defaultsTemplate, from: "defaults-file" };
  }
  const writerName = parseReaderWriter(writer).name;
  if (isHtmlWriter(writerName) && settings.htmlTemplate !== "") {
    return { value: settings.htmlTemplate, from: "settings" };
  }
  if (isTexWriter(writerName) && settings.latexTemplate !== "") {
    return { value: settings.latexTemplate, from: "settings" };
  }
  if (Object.hasOwn(PANDOC_DIRECTORY_TEMPLATES, writerName)) {
    return { value: PANDOC_DIRECTORY_TEMPLATES[writerName], from: "pandoc-directory" };
  }
  return undefined;
}

/**
 * The citation style of a Pandoc export: the style of the export (a
 * Project) goes before the style of the settings. An empty style is none.
 */
export function effectiveCitationStyle(
  override: ExportOverride,
  settings: Pick<ExportSettings, "cslStyle">,
): Sourced | undefined {
  if (override.csl !== undefined) {
    return override.csl === "" ? undefined : { value: override.csl, from: "export" };
  }
  return settings.cslStyle === "" ? undefined : { value: settings.cslStyle, from: "settings" };
}

/** The writers of slides. They print no number at a heading. */
const SLIDE_WRITERS: ReadonlySet<string> = new Set([
  "beamer",
  "dzslides",
  "pptx",
  "revealjs",
  "s5",
  "slideous",
  "slidy",
]);

/**
 * What an export sets for its numbers. The LaTeX template decides which
 * division the top headings are, as an article has no chapters, and whether a
 * heading is numbered is one decision for every writer: a reference names the
 * number that stands at the heading.
 */
export function numberingDefaults(
  writer: string,
  numberedAs: string,
): { "number-sections": boolean; "top-level-division": string } {
  return {
    "number-sections": !SLIDE_WRITERS.has(parseReaderWriter(writer).name),
    "top-level-division": numberingScheme(numberedAs).topLevelDivision,
  };
}

/**
 * The LaTeX template whose numbering an export has, by its file name. For a
 * TeX writer it is the template of the export. Each other writer numbers the
 * document as its PDF is numbered: by the LaTeX template of the Project, then
 * that of the settings, then the default template of the PDF recipe.
 */
export function numberingTemplate(
  writer: string,
  template: Sourced | undefined,
  override: ExportOverride,
  settings: Pick<ExportSettings, "latexTemplate">,
): string {
  const own = isTexWriter(parseReaderWriter(writer).name) ? template?.value : undefined;
  return baseName(
    own || override.texTemplate || settings.latexTemplate || PANDOC_DIRECTORY_TEMPLATES.latex,
  );
}

/** The settings of a Project that an export of the Project takes in the place of the settings. */
export interface ProjectExportSettings {
  templates: { tex: string; html: string };
  /** The citation style of the Project; empty for the style of the settings */
  cslStyle: string;
}

/**
 * What an export of a Project sets itself for an item. The LaTeX template
 * of the Project is for each item that goes through TeX: the TeX writers of
 * Pandoc and the PDF recipe. The HTML template is for the HTML writers of
 * Pandoc. These are the families of the settings `export.latexTemplate` and
 * `export.htmlTemplate`.
 */
export function projectOverride(item: ExportItem, project: ProjectExportSettings): ExportOverride {
  const { engine } = item;
  const csl = project.cslStyle === "" ? undefined : project.cslStyle;
  const texTemplate = project.templates.tex === "" ? undefined : project.templates.tex;
  const goesThroughTex =
    engine.kind === "recipe" ||
    (engine.kind === "pandoc" && isTexWriter(parseReaderWriter(engine.writer).name));
  if (goesThroughTex && texTemplate !== undefined) {
    return { template: texTemplate, csl, texTemplate };
  }
  if (
    engine.kind === "pandoc" &&
    isHtmlWriter(parseReaderWriter(engine.writer).name) &&
    project.templates.html !== ""
  ) {
    return { template: project.templates.html, csl, texTemplate };
  }
  return { template: undefined, csl, texTemplate };
}

/**
 * Who gives a Pandoc export with this writer its macros. The template owns
 * the math of the HTML writers and of the TeX writers: its MathJax
 * configuration, its packages, its macros. Each other writer gets the
 * expansion of the macros from the reader (`macroInputOf`).
 */
export function mathOwner(writer: string): "template" | "macro-input" {
  const writerName = parseReaderWriter(writer).name;
  return isHtmlWriter(writerName) || isTexWriter(writerName) ? "template" : "macro-input";
}

/** What the defaults file of a Pandoc engine declares, as far as an export decides with it. */
export interface DeclaredDefaults {
  /** The filters as the file declares them (`filterName`) */
  filters: unknown[];
  template: string | undefined;
}

/** The Pandoc stage of an export, resolved. */
export interface ResolvedPandocStage {
  kind: "pandoc";
  defaultsFile: string;
  reader: string;
  writer: string;
  /** The filter chain in the order that Pandoc runs it */
  filters: string[];
  /** The template, or undefined for the template of Pandoc for the writer */
  template: Sourced | undefined;
  /**
   * The LaTeX template whose numbering the export has (`numberingTemplate`);
   * undefined for a reader that is no Markdown
   */
  numbering: string | undefined;
  citationStyle: Sourced | undefined;
  /** The library of the settings, for a document that names no bibliography; or undefined */
  citationLibrary: string | undefined;
  /**
   * Who gives the export its macros: the template for the HTML writers and
   * the TeX writers, the macro input of the Pandoc directory, the first
   * input of the export, for each other writer.
   */
  math:
    | { owner: "template"; pandocDirectory: string }
    | { owner: "macro-input"; pandocDirectory: string; input: string };
}

/** One stage of an export, in the order that the stages run. */
export type ResolvedStage =
  | ResolvedPandocStage
  /** The PDF recipe: it owns its filters and each flag of the PDF. */
  | {
      kind: "recipe";
      recipe: string;
      /** The filters of the application, which run before those of the recipe */
      filters: string[];
      /** The template that the recipe gets, or undefined for its own default */
      template: Sourced | undefined;
      /** The library of the settings, for a document that names no bibliography; or undefined */
      citationLibrary: string | undefined;
    }
  | { kind: "bundle"; format: string }
  /** A command, on the document (or the folder of a Project) or on the file of Pandoc */
  | { kind: "command"; command: string; runsOn: "document" | "pandoc-output"; extension: string };

/** What an export item runs, with each decision made. */
export interface ResolvedExport {
  item: string;
  origin: ExportItemOrigin;
  stages: ResolvedStage[];
}

/**
 * Resolves an export item into the stages that it runs.
 *
 * @param   {ExportItem}                  item             The item
 * @param   {DeclaredDefaults|undefined}  declared         What the defaults file of a
 *                                                         Pandoc engine declares;
 *                                                         undefined for another engine
 * @param   {ExportSettings}              settings         The settings
 * @param   {ExportOverride}              override         What the export sets itself
 * @param   {FilterDirectories}           directories      Where the filters of the export are
 */
export function resolveExport(
  item: ExportItem,
  declared: DeclaredDefaults | undefined,
  settings: ExportSettings,
  override: ExportOverride,
  directories: FilterDirectories,
): ResolvedExport {
  const pandocDirectory = directories.pandoc;
  const { engine, post } = item;
  const citationLibrary = settings.cslLibrary === "" ? undefined : settings.cslLibrary;
  const stages: ResolvedStage[] = [];
  switch (engine.kind) {
    case "command":
      stages.push({ kind: "command", command: engine.command, runsOn: "document", extension: "" });
      break;
    case "bundle":
      stages.push({ kind: "bundle", format: engine.format });
      break;
    case "recipe": {
      // The template of the export goes before the LaTeX template of the
      // settings; without one the recipe uses its own.
      const template: Sourced | undefined =
        override.template !== undefined && override.template !== ""
          ? { value: override.template, from: "export" }
          : settings.latexTemplate !== ""
            ? { value: settings.latexTemplate, from: "settings" }
            : undefined;
      stages.push({
        kind: "recipe",
        recipe: engine.recipe,
        filters: settingsFilters(directories),
        template,
        citationLibrary,
      });
      break;
    }
    case "pandoc": {
      if (declared === undefined) {
        throw new Error(`The export item "${item.id}" has a Pandoc engine and no defaults.`);
      }
      const macroInput = macroInputOf(engine.writer, pandocDirectory);
      const template = effectiveTemplate(engine.writer, declared.template, override, settings);
      stages.push({
        kind: "pandoc",
        defaultsFile: engine.defaultsFile,
        reader: engine.reader,
        writer: engine.writer,
        filters: effectiveFilters(
          leadingFilters(syntaxFiltersOf(engine.reader, directories), settings.filters),
          declared.filters,
          macroInput,
          pandocDirectory,
        ).map(filterName),
        template,
        numbering: readsMarkdown(engine.reader)
          ? numberingTemplate(engine.writer, template, override, settings)
          : undefined,
        citationStyle: effectiveCitationStyle(override, settings),
        citationLibrary,
        math:
          macroInput === undefined
            ? { owner: "template", pandocDirectory }
            : { owner: "macro-input", pandocDirectory, input: macroInput.file },
      });
      if (post !== undefined) {
        stages.push({
          kind: "command",
          command: post.command,
          runsOn: "pandoc-output",
          extension: post.extension,
        });
      }
      break;
    }
  }
  return { item: item.id, origin: item.origin, stages };
}

/** Where a value comes from, as an author reads it. */
function sourceLabel(sourced: Sourced): string {
  switch (sourced.from) {
    case "export":
      return "Project";
    case "defaults-file":
      return "defaults file";
    case "settings":
      return "settings";
    case "pandoc-directory":
      return "~/.pandoc";
  }
}

/** The last segment of a path, with either separator; a name stays as it is. */
function baseName(value: string): string {
  return value.slice(Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\")) + 1);
}

/**
 * One line for each fact of a resolved export, in the order of its stages:
 * what a window shows beside the item, and what the log keeps of a run.
 */
export function describeResolvedExport(resolved: ResolvedExport): string[] {
  const lines: string[] = [];
  for (const stage of resolved.stages) {
    switch (stage.kind) {
      case "pandoc":
        lines.push(`Pandoc ${stage.reader} → ${stage.writer} (${stage.defaultsFile})`);
        lines.push(`filters: ${stage.filters.map(baseName).join(" › ")}`);
        lines.push(
          stage.template === undefined
            ? "template: Pandoc default"
            : `template: ${baseName(stage.template.value)} (${sourceLabel(stage.template)})`,
        );
        if (stage.numbering !== undefined) {
          lines.push(`numbers: as in ${stage.numbering}`);
        }
        if (stage.citationStyle !== undefined) {
          lines.push(
            `citation style: ${baseName(stage.citationStyle.value)} (${sourceLabel(stage.citationStyle)})`,
          );
        }
        lines.push(
          stage.math.owner === "template"
            ? "math: the template"
            : `math: the macros of ${baseName(stage.math.input)} (~/.pandoc), the first input`,
        );
        break;
      case "recipe":
        lines.push(`recipe ${stage.recipe} of ~/.pandoc (its filters, its flags)`);
        lines.push(`filters: ${stage.filters.map(baseName).join(" › ")} › those of the recipe`);
        lines.push(
          stage.template === undefined
            ? "template: default of the recipe"
            : `template: ${baseName(stage.template.value)} (${sourceLabel(stage.template)})`,
        );
        break;
      case "bundle":
        lines.push(`${stage.format}: the text and its figures, without Pandoc`);
        break;
      case "command":
        lines.push(
          stage.runsOn === "document"
            ? `command on the document: ${stage.command}`
            : `then ${stage.command} → .${stage.extension}`,
        );
        break;
    }
  }
  return lines;
}
