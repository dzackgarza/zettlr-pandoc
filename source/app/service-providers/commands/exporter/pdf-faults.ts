/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        pdfFaults
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What the author reads about a PDF that the recipe wrote
 *                  and that lacks something.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import type { AuthorMessage, DocumentError } from "@dts/common/author-message";
import type { ExporterOutput } from "./types";

export interface PdfFaults {
  title: string;
  /** What the faults do to the PDF */
  meaning: string;
  errors: DocumentError[];
}

/**
 * What the message of an export with an error has: it stays until the author
 * closes it, or exports the same document or Project again.
 *
 * @param   {string}  subject  The path of the document or of the Project folder
 */
export function staysFor(subject: string): Pick<AuthorMessage, "tag" | "requireInteraction"> {
  return { tag: subject, requireInteraction: true };
}

/** The key in what TeX says of a reference: "Citation 'FS86'". */
// LaTeX opens the key of a reference with a backquote.
const KEY = /[`']([^`']+)'/;

/**
 * The faults of a PDF; undefined for a PDF without one.
 *
 * @param   {ExporterOutput}  output  What the export gave
 * @param   {string[]}        known   The undefined references that the author
 *                                    exported with on purpose
 */
export function pdfFaults(
  { texErrors, undefinedReferences }: Pick<ExporterOutput, "texErrors" | "undefinedReferences">,
  known: string[],
): PdfFaults | undefined {
  const news = undefinedReferences
    .filter((reference) => {
      const key = KEY.exec(reference)?.[1];
      return key === undefined || !known.some((line) => line.includes(key));
    })
    .map((text) => ({ text }));
  if (texErrors.length > 0) {
    return {
      title: trans("The PDF has TeX errors"),
      meaning: trans(
        'TeX reported errors, so the PDF can lack text. A number after "l." is a line of the TeX file that the recipe built.',
      ),
      errors: [...texErrors, ...news],
    };
  }
  if (news.length > 0) {
    return {
      title: trans("The PDF has undefined references"),
      meaning: trans("It shows the key of each reference that has no target."),
      errors: news,
    };
  }
  return undefined;
}
