/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LatexLint
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The lint of the LaTeX files that an editor has open: the
 *                  references to a label that no file of their LaTeX document
 *                  has. A file is linted when its editor asks, which is after
 *                  a pause in the typing, and its last result is kept for as
 *                  long as it is open. A change of its text only marks the
 *                  result, so it costs the same in a file of any length.
 *
 * END HEADER
 */

import type { Text } from "@codemirror/state";
import { LATEX_EXT } from "@common/util/file-extention-checks";
import { hasExt } from "@dzack/pandoc-editor/util/file-extension";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import type { DocumentLintDiagnostic, DocumentLintOutcome } from "source/app/util/document-lint";
import type { FlowmarkLintDocumentOptions } from "source/app/util/flowmark-lint-context";
import type { DocumentTexts } from "../language-server/document-texts";
import type { ProcessQueue } from "../process-queue";
import type { DocumentProblems } from "./index";
import type { LintInputs } from "./lint-inputs";
import type { LintResult, RecordedInputs } from "./lint-result-store";

interface KeptResult {
  /** The text that was linted. An editor that changes its text has another object. */
  text: Text;
  result: LintResult;
  inputs: RecordedInputs;
  /** Why Flowmark could not lint the text; null when it could. */
  cause: string | null;
  current: boolean;
}

export interface LatexLintDependencies {
  texts: Pick<DocumentTexts, "openText">;
  queue: ProcessQueue;
  inputs: Pick<LintInputs, "readLatex" | "same">;
  /** Whether the index still reads files of the workspace. */
  isReading: () => boolean;
  /** Has the references follow the present texts of the LaTeX files. */
  readOpenLatex: () => void;
  /** One run of Flowmark. */
  lint: (
    documentPath: string,
    text: string,
    options: FlowmarkLintDocumentOptions & { signal: AbortSignal },
  ) => Promise<DocumentLintOutcome>;
  /** Hears of each file whose `problemsOf` changed. */
  problemsChanged: (documentPath: string) => void;
  /** Hears of the files whose result is outdated though their text is the same. */
  outdated: (documentPaths: string[]) => void;
}

export function isLatexFile(documentPath: string): boolean {
  return hasExt(documentPath, LATEX_EXT);
}

export class LatexLint {
  private readonly results = new Map<string, KeptResult>();
  private checking = false;
  private checkAgain = false;

  constructor(private readonly deps: LatexLintDependencies) {}

  /**
   * The lint of the present text of an open file.
   *
   * @param  {boolean}  again  Whether the editor has the lint of this text: a
   *                           run that failed does not start again then
   */
  async diagnostics(
    documentPath: string,
    { priority, again, signal }: { priority: number; again: boolean; signal: AbortSignal },
  ): Promise<DocumentLintDiagnostic[]> {
    this.deps.readOpenLatex();
    const text = this.deps.texts.openText(documentPath)?.text;
    if (text === undefined) {
      return [];
    }
    const kept = this.results.get(documentPath);
    if (
      kept?.text === text &&
      (again || kept.cause === null) &&
      (await this.deps.inputs.same(documentPath, kept.inputs))
    ) {
      return kept.result.diagnostics;
    }
    const { inputs, options } = await this.deps.inputs.readLatex(documentPath);
    signal.throwIfAborted();
    const source = text.toString();
    const outcome =
      options === undefined
        ? undefined
        : await this.deps.queue.enqueue(
            async (turn) =>
              await this.deps.lint(documentPath, source, { ...options, signal: turn.signal }),
            { priority, signal },
          ).result;
    const { diagnostics = [], failure } = outcome ?? {};
    if (this.deps.texts.openText(documentPath)?.text === text) {
      this.results.set(documentPath, {
        text,
        result: { revision: sha256Text(source), lintedAt: new Date().toISOString(), diagnostics },
        inputs,
        cause: failure?.message ?? null,
        current: true,
      });
      this.deps.problemsChanged(documentPath);
      this.check(); // An input can be another one by now.
    }
    return diagnostics;
  }

  /** An editor opened, changed or closed the text of a file. */
  textChanged(documentPath: string): void {
    const kept = this.results.get(documentPath);
    if (kept === undefined) {
      return;
    }
    const text = this.deps.texts.openText(documentPath)?.text;
    const current = kept.text === text;
    if (text === undefined) {
      this.results.delete(documentPath);
    } else if (kept.current === current) {
      return;
    }
    kept.current = current;
    this.deps.problemsChanged(documentPath);
  }

  /** Finds the results whose inputs have another value now. */
  check(): void {
    if (this.deps.isReading() || this.results.size === 0) {
      return; // The end of the reading calls again.
    }
    this.checkAgain = this.checking;
    if (this.checking) {
      return;
    }
    this.checking = true;
    void this.findOutdated().finally(() => {
      this.checking = false;
      if (this.checkAgain) {
        this.check();
      }
    });
  }

  private async findOutdated(): Promise<void> {
    const outdated: string[] = [];
    for (const [documentPath, kept] of this.results) {
      if (kept.current && !(await this.deps.inputs.same(documentPath, kept.inputs))) {
        outdated.push(documentPath);
      }
    }
    if (outdated.length > 0) {
      this.deps.outdated(outdated);
    }
  }

  /** Lets the files be linted again that Flowmark could not lint. */
  forgetFailures(): void {
    for (const [documentPath, { cause }] of this.results) {
      if (cause !== null) {
        this.results.delete(documentPath);
      }
    }
  }

  /** The files that have a result. */
  paths(): string[] {
    return [...this.results.keys()];
  }

  problemsOf(documentPath: string): DocumentProblems | undefined {
    const kept = this.results.get(documentPath);
    return kept && { result: kept.result, current: kept.current, cause: kept.cause };
  }
}
