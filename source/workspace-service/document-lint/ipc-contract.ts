import type { FixAllPlan } from "@dts/common/fix-all";
import type { FlowmarkLintFailureKind } from "@dts/common/flowmark-lint";
import type { ApplyProblemFixRequest } from "@dts/common/problems";
import type { TexCommandVocabulary } from "@dts/common/tex-vocabulary";
import type { DocumentLintDiagnostic } from "source/app/util/document-lint";

/** The lint of one text of a document. */
export interface DocumentLintRecord {
  /** sha256 of the linted text: the document revision the diagnostics are for. */
  revision: string;
  /** ISO 8601 time the Flowmark run finished. */
  lintedAt: string;
  diagnostics: DocumentLintDiagnostic[];
  /** False when Flowmark itself failed; the diagnostics then report that failure. */
  complete: boolean;
}

/** Why a run of a document gave no result. */
export interface DocumentLintFailure {
  /**
   * How the Flowmark process failed; `lint-error` for a run that stopped
   * outside that process; `unreadable` for a document whose file gave no
   * text, so that no run started.
   */
  kind: FlowmarkLintFailureKind | "lint-error" | "unreadable";
  message: string;
  /** ISO 8601 time the run ended. */
  failedAt: string;
}

/** What is known of a document without a run. */
export interface DocumentLintLookup {
  /** The last result; it can be of an earlier text. */
  record?: DocumentLintRecord;
  /** True when the record is that of the present text with the present inputs. */
  current: boolean;
  /** Present when the last run of this text with these inputs gave no result. */
  failure?: DocumentLintFailure;
}

/** The text of a document in an editor. A document that has no file has the path ''. */
export interface DocumentText {
  path: string;
  text: string;
}

export type DocumentLintIPCContract = {
  /** The lint of a text that the author or an agent asks for by name. */
  "lint-text": {
    request: { payload: DocumentText };
    response: DocumentLintRecord;
  };
  /**
   * What is known of each document, without a run. The `revision` of an open
   * document is the sha256 of its text.
   */
  results: {
    request: { payload: Array<{ path: string; revision?: string }> };
    response: DocumentLintLookup[];
  };
  /**
   * The fixes of the documents at `paths`, or of the whole workspace for
   * null. `open` has the text of each document of them that is open.
   */
  "plan-fixes": {
    request: { payload: { paths: string[] | null; open: DocumentText[] } };
    response: FixAllPlan;
  };
  /** Whether the present result of a document has this fix. */
  "has-current-fix": {
    request: { payload: ApplyProblemFixRequest };
    response: boolean;
  };
  /** The author asks again for each lint that failed. */
  retry: {
    request: { payload?: undefined };
    response: undefined;
  };
  /** Another Flowmark is installed. */
  "flowmark-updated": {
    request: { payload?: undefined };
    response: undefined;
  };
  /** Why the workspace is not linted; null while it is. */
  "queue-stopped": {
    request: { payload?: undefined };
    response: string | null;
  };
  /** The TeX commands that the lint knows, for the completion of the editor. */
  "tex-command-vocabulary": {
    request: { payload?: undefined };
    response: TexCommandVocabulary;
  };
};
