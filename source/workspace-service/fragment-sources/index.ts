/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FragmentSourceReader
 * CVM-Role:        Service Provider
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Answers what a fragment of a document uses of the citation
 *                  libraries and of the macros (#354).
 *
 * END HEADER
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { CitationForms } from "../citations/util/citation-forms";
import type { ServiceProvider } from "../service-provider";
import type { ServiceRegistry } from "../service-registry";
import { citedEntries, usedMacros } from "./cited-sources";
import type { FragmentSources, FragmentSourcesRequest } from "./ipc-contract";

const readText = async (file: string): Promise<string> =>
  await fs.readFile(file, { encoding: "utf8" });

export async function fragmentSources(
  { text, libraries, macroInput }: FragmentSourcesRequest,
  home: string,
): Promise<FragmentSources> {
  const forms = new CitationForms(path.join(home, ".pandoc", "filters", "citation-forms.json"));
  return {
    libraries: await Promise.all(
      // Pandoc reads a library in another format faster than one in BibTeX.
      libraries.map(async (library) =>
        path.extname(library).toLowerCase() === ".bib"
          ? (citedEntries(await readText(library), text, forms) ?? null)
          : null,
      ),
    ),
    macros: macroInput === undefined ? "" : usedMacros(await readText(macroInput), text),
  };
}

export class FragmentSourceReader implements ServiceProvider {
  constructor(registry: Pick<ServiceRegistry, "handle">, home: string) {
    registry.handle("fragment-sources", {
      get: async ({ payload }) => await fragmentSources(payload, home),
    });
  }

  async boot(): Promise<void> {}

  async shutdown(): Promise<void> {}
}
