/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Export Module
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This module allows exporting files with Pandoc.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import { EXT2READER, isHtmlWriter, isTexWriter } from "@common/pandoc-util/pandoc-maps";
import {
  enableExtension,
  parseReaderWriter,
  readerWriterToString,
} from "@common/pandoc-util/parse-reader-writer";
// Utilities
import isFile from "@common/util/is-file";
import type AssetsProvider from "@providers/assets";
import type ConfigProvider from "@providers/config";
import type { ConfigOptions } from "@providers/config/get-config-template";
import type LogProvider from "@providers/log";
import type WorkspaceServiceProvider from "@providers/workspace-service";
import { app } from "electron";
import { promises as fs } from "fs";
// Modules
import path from "path";
import type {
  FragmentSources,
  FragmentSourcesRequest,
} from "source/workspace-service/fragment-sources/ipc-contract";
import YAML from "yaml";
import { runPandoc } from "../../../util/run-pandoc";
import { runCommandExport } from "./command-exporter";
import { plugin as DefaultExporter } from "./default-exporter";
// Exporters
import { exportBibliography } from "./export-bibliography";
import type { ExportItem } from "./export-items";
import { type ExportMath, setMathPlaces } from "./export-math";
import { setRevealJsPlace } from "./export-revealjs";
import { runRecipeExport } from "./recipe-exporter";
import {
  type DeclaredDefaults,
  declaredFilters,
  describeResolvedExport,
  type ExportOverride,
  effectiveCitationStyle,
  effectiveFilters,
  effectiveTemplate,
  type FilterDirectories,
  macroInput as fragmentMacroInput,
  leadingFilters,
  macroInputOf,
  numberingDefaults,
  numberingTemplate,
  type ResolvedExport,
  resolveExport,
  type SyntaxSettings,
  settingsFilters,
  settingsMetadata,
  syntaxFiltersOf,
} from "./resolve-export";
import { runScriptExport } from "./script-exporter";
import { plugin as TextbundleExporter } from "./textbundle-exporter";
import type { DefaultsOverride, ExporterAPI, ExporterOptions, ExporterOutput } from "./types";
import { exportInputs, type ResolveWikilinks, withWikilinkMap } from "./wikilink-map-file";

const PLUGINS = {
  pandoc: DefaultExporter,
  textbundle: TextbundleExporter,
};

type PandocDefaults = Record<string, unknown> & {
  reader: string;
  filters: unknown[];
  bibliography: unknown[];
  metadata: Record<string, unknown>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizePandocDefaults(value: unknown, filename: string): PandocDefaults {
  if (!isRecord(value) || typeof value.reader !== "string") {
    throw new Error(`Invalid Pandoc defaults profile: ${filename}`);
  }

  const { citeproc: _, ...fields } = value;
  return {
    ...fields,
    reader: value.reader,
    filters: declaredFilters(value),
    bibliography:
      value.bibliography === undefined
        ? []
        : Array.isArray(value.bibliography)
          ? value.bibliography
          : [value.bibliography],
    metadata: isRecord(value.metadata) ? { ...value.metadata } : {},
  };
}

type DefaultsWriterConfig = {
  export: Pick<
    ConfigOptions["export"],
    | "cslStyle"
    | "stripTags"
    | "internalLinks"
    | "enforceMarkSupport"
    | "htmlTemplate"
    | "latexTemplate"
  >;
  zkn: Pick<ConfigOptions["zkn"], "linkFormat">;
};

/**
 * Runs the exporter.
 *
 * @param   {ExporterOptions}  options    The options needed to facilitate the export.
 * @param   {ResolveWikilinks} resolveWikilinks  Gives where the wikilinks lead.
 * @param   workspaceService              Knows the bibliography of each
 *                                        document.
 *
 * @return  {Promise<ExporterOutput>}              Resolves with an info object.
 */
export async function makeExport(
  options: ExporterOptions,
  logger: LogProvider,
  config: ConfigProvider,
  assets: AssetsProvider,
  resolveWikilinks: ResolveWikilinks,
  workspaceService: Pick<WorkspaceServiceProvider, "invoke">,
): Promise<ExporterOutput> {
  // Two exports can run at the same time, so each has a folder of its own for
  // the files that it writes on the way, and removes it.
  const scratch = await fs.mkdtemp(path.join(app.getPath("temp"), "zettlr-export-"));
  return await runExport(
    options,
    logger,
    config,
    assets,
    resolveWikilinks,
    workspaceService,
    scratch,
  ).finally(async () => {
    await fs.rm(scratch, { recursive: true });
  });
}

async function runExport(
  options: ExporterOptions,
  logger: LogProvider,
  config: ConfigProvider,
  assets: AssetsProvider,
  resolveWikilinks: ResolveWikilinks,
  workspaceService: Pick<WorkspaceServiceProvider, "invoke">,
  scratch: string,
): Promise<ExporterOutput> {
  // The text of each document. Pandoc resolves relative resources against
  // its working directory, not against the folder of an input.
  const inputFiles = options.sourceFiles.map((file) => file.textFile);

  // The places of the math of this export: the MathJax that the
  // application brings, and ~/.pandoc, whose templates own the math.
  const math: ExportMath = {
    mathJaxDirectory: assets.exportMathJaxDirectory,
    pandocDirectory: path.join(app.getPath("home"), ".pandoc"),
  };

  const filterDirectories: FilterDirectories = {
    pandoc: math.pandocDirectory,
    application: assets.filterDirectory,
  };

  // Zettlr resolves the wikilinks of a Pandoc export as it does for the PDF
  // recipe: pandoc-config's filters/wikilinks.lua reads the resolutions from
  // the file that PANDOC_WIKILINKS names, and it runs before each other
  // filter, which can add headings.
  const inputs = await exportInputs(options.sourceFiles);
  const bibliography = async (): Promise<string[]> =>
    await exportBibliography(inputs, workspaceService, config.get().export.cslLibrary);

  // The log keeps what this export runs: the same record that a window
  // shows for the item.
  const resolved = await resolveExportItem(options.item, assets, config.get(), {
    template: options.defaultsOverride?.template,
    csl: options.defaultsOverride?.csl,
    texTemplate: options.defaultsOverride?.texTemplate,
  });
  const form = options.fragment !== undefined ? " for a fragment, without its template" : "";
  logger.info(`[Export] ${options.item.id} runs${form}:`, describeResolvedExport(resolved));

  // This is basically the "plugin API"
  const ctx: ExporterAPI = {
    runPandoc: async (defaults: string) => {
      const output = await withWikilinkMap(
        inputs,
        resolveWikilinks,
        async (mapFile) =>
          await runPandoc(defaults, options.cwd, { ...process.env, PANDOC_WIKILINKS: mapFile }),
      );
      if (output.stdout.length > 0) {
        logger.info("This Pandoc run produced additional output.", output.stdout);
      }
      return output;
    },
    writeDefaults: async (filename: string, overrides: Record<string, unknown> = {}) => {
      const defaults = normalizePandocDefaults(await assets.getDefaultsFile(filename), filename);

      return await writeDefaults(
        defaults,
        overrides,
        config.get(),
        leadingFilters(
          syntaxFiltersOf(defaults.reader, filterDirectories),
          assets.pathsOfFilters(config.get().export.filters),
        ),
        await bibliography(),
        scratch,
        math,
        assets.exportRevealJsDirectory,
        options.defaultsOverride,
        options.fragment && {
          ...options.fragment,
          sourcesOf: async (files) =>
            await workspaceService.invoke("fragment-sources", {
              command: "get",
              payload: { text: inputs.map(({ markdown }) => markdown).join("\n"), ...files },
            }),
        },
      );
    },
  };

  // The engine of the item decides which exporter runs.
  const { engine, post } = options.item;
  switch (engine.kind) {
    case "bundle":
      return await PLUGINS.textbundle(options, inputFiles, ctx);
    case "recipe": {
      // PDF: the ~/.pandoc compile-pandoc recipe owns each flag. A template
      // of the export (the LaTeX template of a Project) goes before the
      // template of the setting, as it does for a Pandoc engine.
      const ownTemplate = options.defaultsOverride?.template;
      return await runRecipeExport(options, {
        latexTemplate: ownTemplate !== undefined ? ownTemplate : config.get().export.latexTemplate,
        resolveWikilinks,
        bibliography: await bibliography(),
        defaultsFile: await writeSettingsDefaults(config.get().export, filterDirectories, scratch),
      });
    }
    case "command":
      return await runCommandExport(options, engine.command);
    case "pandoc":
      return post === undefined
        ? await PLUGINS.pandoc(options, inputFiles, ctx)
        : await runScriptExport(options, inputFiles, ctx, engine, post, scratch);
  }
}

/**
 * Resolves an export item into what it runs with the current settings
 * (`resolveExport`). The defaults writer of an export makes the same
 * decisions with the same functions.
 *
 * @param   {ExportItem}       item      The item
 * @param   {AssetsProvider}   assets    Reads the defaults file of a Pandoc engine
 * @param   {ConfigOptions}    config    The settings
 * @param   {ExportOverride}   override  What the export sets itself (a Project)
 */
export async function resolveExportItem(
  item: ExportItem,
  assets: Pick<AssetsProvider, "getDefaultsFile" | "filterDirectory" | "pathsOfFilters">,
  config: Pick<ConfigOptions, "export">,
  override: ExportOverride,
): Promise<ResolvedExport> {
  let declared: DeclaredDefaults | undefined;
  if (item.engine.kind === "pandoc") {
    const defaults = normalizePandocDefaults(
      await assets.getDefaultsFile(item.engine.defaultsFile),
      item.engine.defaultsFile,
    );
    declared = {
      filters: defaults.filters,
      template: typeof defaults.template === "string" ? defaults.template : undefined,
    };
  }
  return resolveExport(
    item,
    declared,
    { ...config.export, filters: assets.pathsOfFilters(config.export.filters) },
    override,
    {
      pandoc: path.join(app.getPath("home"), ".pandoc"),
      application: assets.filterDirectory,
    },
  );
}

/**
 * Writes what the settings add to the PDF recipe: a Pandoc defaults file with
 * the filters of the application and their values. The recipe reads it before
 * its own filters (`PANDOC_DEFAULTS`).
 *
 * @return  {Promise<string>}  The path of the file
 */
export async function writeSettingsDefaults(
  settings: SyntaxSettings,
  directories: Pick<FilterDirectories, "application">,
  temporaryDirectory: string,
): Promise<string> {
  const file = path.join(temporaryDirectory, "recipe-defaults.yml");
  const defaults = { filters: settingsFilters(directories), metadata: settingsMetadata(settings) };
  await fs.writeFile(file, YAML.stringify(defaults), { encoding: "utf8" });
  return file;
}

/**
 * What makes the HTML of an export a fragment. An image keeps the name that
 * the document has for it, as no file is embedded.
 */
const FRAGMENT_DEFAULTS = {
  standalone: false,
  "self-contained": false,
  "embed-resources": false,
  "section-divs": false,
  "html-math-method": { method: "mathml" },
};

/** Writes a file and answers its path. */
async function writeText(file: string, text: string): Promise<string> {
  await fs.writeFile(file, text, { encoding: "utf8" });
  return file;
}

// REFERENCE: Full defaults file here: https://pandoc.org/MANUAL.html#default-files

export async function writeDefaults(
  rawDefaults: unknown,
  properties: Record<string, unknown>, // Contains properties that will be written to the defaults
  config: DefaultsWriterConfig,
  filters: string[],
  /** The files that the documents cite from (`exportBibliography`). */
  bibliography: string[],
  temporaryDirectory: string,
  math: ExportMath,
  /** The folder of the reveal.js that the application brings (`export-revealjs.ts`). */
  revealJsDirectory: string,
  defaultsOverride?: DefaultsOverride,
  /** See `ExporterOptions.fragment`. */
  fragment?: NonNullable<ExporterOptions["fragment"]> & {
    /** What the text of all inputs uses of these files. */
    sourcesOf: (files: Omit<FragmentSourcesRequest, "text">) => Promise<FragmentSources>;
  },
): Promise<string> {
  const defaultsFile = path.join(temporaryDirectory, "defaults.yml");
  const defaults = normalizePandocDefaults(rawDefaults, "provided defaults");

  const { cslStyle, enforceMarkSupport } = config.export;
  const { linkFormat } = config.zkn;

  // First step: Reader treatment. Zettlr can modify the reader to align with
  // the user preferences.
  const parsedReader = parseReaderWriter(defaults.reader as string);
  const readsMarkdown = EXT2READER["md"].includes(parsedReader.name);

  // The user can choose to use [[link|title]] or [[title|link]] syntax. In
  // order for the Lua filter to work properly and respect the link removal
  // setting upon export, we need to set the appropriate extension if it is not
  // already set in the `reader` property.
  const linkExt =
    linkFormat === "link|title" ? "wikilinks_title_after_pipe" : "wikilinks_title_before_pipe";
  enableExtension(parsedReader, linkExt);

  // The editor, md2html and the PDF recipe read \( \) and \[ \] as math
  // (AGENTS.md §2); a Markdown reader of an export reads them the same way.
  if (readsMarkdown) {
    enableExtension(parsedReader, "tex_math_single_backslash");
  }

  // Same for the `mark` extension which makes Pandoc correctly parse `==mark==`
  if (readsMarkdown && enforceMarkSupport) {
    enableExtension(parsedReader, "mark");
  }

  // A writer whose template does not own the math, and a fragment, which has
  // no template, gets the macros of
  // ~/.pandoc from the reader: the definitions are the first input, and
  // `latex_macros` expands them (`MacroInput`). Of the readers of Pandoc only
  // `markdown` has that extension (`pandoc --list-extensions=<reader>`);
  // with another reader the writer would get each macro as raw TeX.
  const macroInput = (fragment === undefined ? macroInputOf : fragmentMacroInput)(
    defaults.writer as string,
    math.pandocDirectory,
  );
  if (macroInput !== undefined) {
    if (parsedReader.name !== "markdown") {
      throw new Error(
        trans(
          "The export reads %s. The writer %s gets the macros of ~/.pandoc only from the reader markdown, which expands them (latex_macros).",
          parsedReader.name,
          defaults.writer as string,
        ),
      );
    }
    const files = [macroInput.file, macroInput.dropFilter, macroInput.lastFilter];
    for (const file of files) {
      if (file !== undefined && !isFile(file)) {
        throw new Error(
          trans(
            "The file %s of the Pandoc directory is no file. The export needs it for its math.",
            file,
          ),
        );
      }
    }
    enableExtension(parsedReader, "latex_macros");
  }

  // Finally, write the modified reader
  defaults.reader = readerWriterToString(parsedReader);

  // Pandoc cites from the files that the editor shows for the documents, after
  // those that the defaults file names itself. A file that is absent stops the
  // export: an export without it would have other citations than the author
  // asked for.
  const absent = bibliography.find((file) => !isFile(file));
  if (absent !== undefined) {
    throw new Error(trans("The citation library %s is no file.", absent));
  }
  const used = await fragment?.sourcesOf({
    libraries: bibliography,
    macroInput: macroInput?.file,
  });
  for (const [index, library] of bibliography.entries()) {
    const cited = used?.libraries[index] ?? null;
    defaults.bibliography.push(
      cited === null
        ? library
        : await writeText(path.join(temporaryDirectory, `cited-${index}.bib`), cited),
    );
  }

  // The style of the export (that of a Project) goes before the setting.
  const override: ExportOverride = {
    template: defaultsOverride?.template,
    csl: defaultsOverride?.csl,
    texTemplate: defaultsOverride?.texTemplate,
  };
  const style = effectiveCitationStyle(override, { cslStyle });
  if (style !== undefined) {
    if (!isFile(style.value)) {
      throw new Error(trans("The citation style %s is no file.", style.value));
    }
    defaults.csl = style.value;
  }

  // The filters of the application read the settings for the internal links
  // and the tags here. They run for a Markdown reader (`syntaxFiltersOf`).
  if (readsMarkdown) {
    Object.assign(defaults.metadata, settingsMetadata(config.export));
  }

  // Potentially override allowed defaults properties
  if (defaultsOverride?.title !== undefined) {
    defaults.metadata.title = defaultsOverride.title;
  }

  // The template of the export (a Project), then the template of the
  // defaults file, then the template of the settings for the family of the
  // writer, then the template of ~/.pandoc for the writer
  // (`effectiveTemplate`). A configured file browses to an absolute path,
  // or a name is resolved from ~/.pandoc/templates.
  const template = effectiveTemplate(
    defaults.writer as string,
    typeof defaults.template === "string" ? defaults.template : undefined,
    override,
    config.export,
  );
  if (fragment !== undefined) {
    delete defaults.template;
  } else if (template?.from === "pandoc-directory") {
    // The template of ~/.pandoc for the writer owns the math of the export.
    // Without it the export would have Pandoc's own template and no macro,
    // so the export stops and names the file.
    const file = path.join(math.pandocDirectory, "templates", template.value);
    if (!isFile(file)) {
      throw new Error(
        trans(
          "The template %s of the Pandoc directory is no file. An export without a template of its own uses it.",
          file,
        ),
      );
    }
    defaults.template = file;
  } else if (template !== undefined) {
    defaults.template = template.value;
  }

  // The document is numbered as its PDF is: the filter cross-references.lua
  // and Pandoc count by the rules of this LaTeX template.
  if (readsMarkdown) {
    const writer = defaults.writer as string;
    const ownTemplate = numberingTemplate(writer, template, override, config.export);
    // An excerpt goes on from the numbers that the application shows.
    const numberedAs = fragment?.numbering.template || ownTemplate;
    defaults.metadata["numbering-template"] = numberedAs;
    if (fragment !== undefined) {
      defaults.metadata["numbering-context"] = JSON.stringify(fragment.numbering);
    }
    Object.assign(defaults, numberingDefaults(writer, numberedAs));
  }

  // The declared, ordered filters of each export run before the filters of
  // the defaults file, so structural filters (e.g. amsthm-env conversion)
  // run before the citeproc of the defaults file.
  defaults.filters = effectiveFilters(filters, defaults.filters, macroInput, math.pandocDirectory);

  // After we have added our default keys, let the plugin add their keys, which
  // enables them to override certain keys if necessary.
  for (const key in properties) {
    defaults[key] = properties[key];
  }

  // The definitions go before each input: a definition after its use
  // expands nothing.
  if (macroInput !== undefined) {
    const inputs: unknown = defaults["input-files"];
    if (!Array.isArray(inputs)) {
      throw new TypeError("A Pandoc export names its inputs in input-files");
    }
    const file =
      used === undefined
        ? macroInput.file
        : await writeText(path.join(temporaryDirectory, "math-macros.md"), used.macros);
    defaults["input-files"] = [file, ...inputs];
  }

  // The template owns the math. The application names the MathJax that it
  // brings and where its fonts are (`export-math.ts`).
  if (fragment !== undefined) {
    Object.assign(defaults, FRAGMENT_DEFAULTS);
  } else {
    setMathPlaces(defaults as Record<string, unknown>, math);
  }
  // The template of a deck reads reveal.js from the copy of the application.
  setRevealJsPlace(defaults as Record<string, unknown>, revealJsDirectory);

  const YAMLOptions = {
    indent: 4,
    simpleKeys: false,
  };
  await fs.writeFile(defaultsFile, YAML.stringify(defaults, YAMLOptions), { encoding: "utf8" });

  // Return the path to the defaults file
  return defaultsFile;
}
