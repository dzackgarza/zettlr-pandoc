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
import type { ExporterOutput } from "./types";

export interface PdfFaults {
  title: string;
  /** What the faults do to the PDF */
  meaning: string;
  /** One line for each fault */
  list: string[];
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
  const news = undefinedReferences.filter((reference) => {
    const key = KEY.exec(reference)?.[1];
    return key === undefined || !known.some((line) => line.includes(key));
  });
  if (texErrors.length > 0) {
    return {
      title: trans("The PDF has TeX errors"),
      meaning: trans(
        "TeX reported errors, so the PDF can lack text. A line number is a line of the TeX file that the recipe built.",
      ),
      list: [...texErrors, ...news],
    };
  }
  if (news.length > 0) {
    return {
      title: trans("The PDF has undefined references"),
      meaning: trans("It shows the key of each reference that has no target."),
      list: news,
    };
  }
  return undefined;
}
