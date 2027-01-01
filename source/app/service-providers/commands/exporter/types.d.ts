/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Exporter Types
 * CVM-Role:        Types
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file exports a few types that are used by the exporter
 *                  PopOver in the main window and the exporter itself.
 *
 * END HEADER
 */

import type { DocumentError } from "@dts/common/author-message";
import type { NumberingContext } from "@dzack/pandoc-editor/references/reference-numbering";
import type { PandocRunnerOutput } from "../../../util/run-pandoc";
import type { ExportItem } from "./export-items";

/**
 * One document of an export.
 */
export interface MinimalFile {
  /**
   * The path of the document. Its folder is where the relative resources of
   * the document are, and its path is what a wikilink resolves to.
   */
  path: string;
  name: string;
  ext: string;
  /**
   * The file that holds the text to export: `path` for a document whose text
   * is on disk, another file for a document with unsaved text.
   */
  textFile: string;
}

interface DefaultsOverride {
  /**
   * This is an optional property. It allows to override the global CSL Stylesheet
   * defined in the preferences for the given export.
   */
  csl?: string;
  /**
   * This is an optional property. It allows manually setting a title in the
   * defaults file metadata.
   */
  title?: string;
  /**
   * This allows overwriting the template as specified in the defaults file
   */
  template?: string;
  /**
   * The LaTeX template of a Project, whose numbering each export of the
   * Project has (`numberingTemplate`)
   */
  texTemplate?: string;
}

/**
 * This interface describes options that can be passed in general to the
 * exporter to control its behaviour.
 */
export interface ExporterOptions {
  /**
   * The export item to run (`export-items.ts`). A caller gives an item that
   * can run; an invalid item does not reach the exporter.
   */
  item: ExportItem;
  /**
   * What an item with a command engine gets as its one argument, and the
   * folder that the command runs in: the document in its folder, or the
   * folder of a Project.
   */
  commandSubject: { argument: string; cwd: string };
  /**
   * This is an array of source files you wish to compile into the target file.
   */
  sourceFiles: MinimalFile[];
  /**
   * This is the directory into which the exporter should put the exported file.
   */
  targetDirectory: string;
  /**
   * The current working directory for the Pandoc executable. Should be set
   * reasonably so that relative paths can be correctly resolved (especially
   * paths to images or other files).
   */
  cwd?: string;
  /**
   * This property allows overriding of any defaults value, which comes in handy
   * specifically for projects, since these feature some slightly divergent
   * options.
   */
  defaultsOverride?: DefaultsOverride;
  /**
   * The body of an HTML document alone: no template, no script, no embedded
   * file. Each formula is MathML, which needs neither. The texts of the
   * sources are excerpts of documents (`DocumentExcerpt`), which have their
   * numbers from here.
   */
  fragment?: { numbering: NumberingContext };
}

/**
 * This interface describes the output you will receive from the exporter. Please
 * note that even though the code (which should be 0) might not indicate any
 * errors, you should check the length of stderr.
 */
export interface ExporterOutput {
  /**
   * A code, corresponds to the return codes Pandoc gives. Zero indicates a
   * successful run.
   */
  code: number;
  /**
   * In case Pandoc outputs verbose information, stdout will contain it, one
   * line at a time.
   */
  stdout: string[];
  /**
   * Any error given by Pandoc will be in this array, line by line.
   */
  stderr: string[];
  /**
   * The absolute path of the file that the export wrote. An item with a
   * command engine names no file: the command decides what it writes, so
   * the value is null.
   */
  targetFile: string | null;
  /**
   * The errors that TeX reported, one entry for each error: the one that
   * stopped it first, if one did. Empty for an export without such an error,
   * and for each export that does not run the PDF recipe.
   */
  texErrors: DocumentError[];
  /**
   * The citations and references without a target that TeX named for a PDF
   * that the export still wrote, one entry for each. Empty for each export
   * that does not run the PDF recipe.
   */
  undefinedReferences: string[];
}

/**
 * This is the exporter API that the plugins will have access to.
 */
export interface ExporterAPI {
  /**
   * Runs Pandoc with the given defaults file
   *
   * @param   {string}                       defaultsFile  The (already written) defaults file
   *
   * @return  {Promise<PandocRunnerOutput>}                Any output produced by Pandoc.
   */
  runPandoc: (defaultsFile: string) => Promise<PandocRunnerOutput>;

  /**
   * Retrieves a user-customised defaults file, adds the given properties and
   * writes the file to disk. Returns the absolute path to the file.
   *
   * @param   {string}                   filename    The filename for which the defaults apply
   * @param   {Record<string, unknown>}  properties  Any additional properties to add to the defaults.
   *
   * @return  {Promise<string>}                      Resolves with an absolute path to the written file.
   */
  writeDefaults: (writer: string, properties: Record<string, unknown> = {}) => Promise<string>;
}

/**
 * Called whenever this specific exporter needs to run. That is, when the
 * requested format (see ExporterOptions) is available on this exporter.
 *
 * @param   {ExporterOptions}      options        The options passed to the exporter
 * @param   {string[]}             sourceFiles    These are the actual, pre-processed source files, named <file-name>.intermediary.<file-ext>
 * @param   {any}                  context        This is a small API that can be used to retrieve defaults and call Pandoc.
 *
 * @return  {Promise<ExporterOutput>}             Returns an ExporterOutput after finishing the export.
 */
export type ExporterPlugin = (
  options: ExporterOptions,
  sourceFiles: string[],
  context: ExporterAPI,
) => Promise<ExporterOutput>;
