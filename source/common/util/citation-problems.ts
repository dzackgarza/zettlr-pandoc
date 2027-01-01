/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Citation resource problems of a window
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The citation provider cannot always load the files that
 *                  the settings `export.cslStyle` and `export.cslLibrary`
 *                  name, and the bibliographies that a document or a Quarto
 *                  book names. It starts before a window is open, so a window
 *                  reads the problems that exist and then follows each
 *                  change.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { workspaceService } from "@common/modules/workspace-service";
import type { CitationResourceProblem } from "@dzack/pandoc-editor/references/citation-database";
import { reportError } from "./error-reporting";

/**
 * Gives the problems that the citation provider has now, and each later list.
 */
export function followCitationProblems(
  onProblems: (problems: CitationResourceProblem[]) => void,
): () => void {
  // An event is newer than the answer to a read that it overtakes.
  let events = 0;
  const stopEvents = workspaceService.on("citeproc-problems", (problems) => {
    events += 1;
    onProblems(problems);
  });
  const read = (): void => {
    const before = events;
    workspaceService
      .invoke("citeproc-provider", { command: "get-problems" })
      .then((problems) => {
        if (events === before) {
          onProblems(problems);
        }
      })
      .catch((err) => reportError("Could not read the citation resource problems", err));
  };
  const stopReconnects = workspaceService.onReconnect(read);
  read();
  return () => {
    stopEvents();
    stopReconnects();
  };
}

/**
 * The setting that names the file of a problem. No setting names a
 * bibliography: a document or the manifest of a Quarto book does.
 */
export function citationProblemSetting(
  problem: CitationResourceProblem,
): "export.cslStyle" | "export.cslLibrary" | undefined {
  if (problem.resource === "style") {
    return "export.cslStyle";
  }
  return problem.resource === "library" ? "export.cslLibrary" : undefined;
}

/** The sentence that names the file and the cause to the author. */
export function citationProblemMessage(problem: CitationResourceProblem): string {
  if (problem.resource === "style") {
    return trans(
      "The citation style %s could not be loaded: %s. No citation is rendered until the setting names a style that loads.",
      problem.path,
      problem.cause,
    );
  }
  if (problem.resource === "labels") {
    return trans(
      "LaTeX gave no labels for the citations, so they are not those of the PDF: %s",
      problem.cause,
    );
  }
  return problem.resource === "library"
    ? trans("The citation library %s could not be loaded: %s", problem.path, problem.cause)
    : trans("The bibliography %s could not be loaded: %s", problem.path, problem.cause);
}
