/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        pandocCitationsOf
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What Pandoc reads in the citations of a text.
 *
 * END HEADER
 */

import type { CitationReading } from "@common/language-server/document-references";
import { TextDocument } from "source/workspace-service/language-server/text-document";
import { createProcessQueue } from "source/workspace-service/process-queue";
import { CitationReadings } from "source/workspace-service/references/pandoc-citations";

export async function pandocCitationsOf(text: string): Promise<CitationReading[]> {
  const readings = new CitationReadings(createProcessQueue());
  const sources = TextDocument.create("file:///document.md", 0, text).citationSources("link|title");
  await readings.read([...sources], new AbortController().signal);
  return readings.known(sources).citations;
}
