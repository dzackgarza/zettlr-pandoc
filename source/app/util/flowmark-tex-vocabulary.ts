/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The TeX vocabulary of Flowmark
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Asks Flowmark's language server for its TeXstudio
 *                  command index and for the packages that the `tex` lint
 *                  context loads, and reads that index. The TeX command
 *                  completion of the editor offers the commands that
 *                  `tex/unknown-command` accepts, from the same data (#118).
 *
 * END HEADER
 */

import type { TexCommandVocabulary, TexstudioCommandIndex } from "@dts/common/tex-vocabulary";
import { readFile } from "fs/promises";
import type { FlowmarkServer } from "source/workspace-service/flowmark";
import type { DocumentLintSharedContext } from "./document-lint";
import { flowmarkTexContext } from "./flowmark-lint-context";

function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function texstudioIndex(value: unknown): value is TexstudioCommandIndex {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<TexstudioCommandIndex>;
  if (
    candidate.schema !== 1 ||
    typeof candidate.source?.repository !== "string" ||
    typeof candidate.source.commit !== "string" ||
    !stringList(candidate.core) ||
    typeof candidate.packages !== "object" ||
    candidate.packages === null
  ) {
    return false;
  }
  return Object.values(candidate.packages).every(
    (entry) => stringList(entry.commands) && stringList(entry.includes),
  );
}

interface VocabularyAnswer {
  version: 1;
  index: string;
  packages: string[];
}

function vocabularyAnswer(value: unknown): value is VocabularyAnswer {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<VocabularyAnswer>;
  return (
    candidate.version === 1 && typeof candidate.index === "string" && stringList(candidate.packages)
  );
}

/**
 * The TeX vocabulary of the lint context: Flowmark's index and the packages
 * that the context loads. Throws with the cause when Flowmark does not answer
 * or its answer or its index cannot be read.
 */
export async function readTexCommandVocabulary(
  flowmark: Pick<FlowmarkServer, "texVocabulary">,
  context: DocumentLintSharedContext,
): Promise<TexCommandVocabulary> {
  const answer = await flowmark.texVocabulary(
    { lint: { context: { tex: flowmarkTexContext(context, undefined) } } },
    { timeoutMs: context.flowmarkLintTimeoutMs },
  );
  if (!vocabularyAnswer(answer)) {
    throw new Error(`Flowmark gave a TeX vocabulary of an unknown form: ${JSON.stringify(answer)}`);
  }
  const index: unknown = JSON.parse(await readFile(answer.index, "utf8"));
  if (!texstudioIndex(index)) {
    throw new Error(`The TeXstudio command index ${answer.index} is not of schema 1`);
  }
  return { index, packages: answer.packages };
}
