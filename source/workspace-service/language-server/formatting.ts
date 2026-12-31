/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        formatDocument
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The edits with which Flowmark formats the text of a
 *                  document. The status bar lists the format while it runs,
 *                  because it can hold a save. A failure of Flowmark is the
 *                  error of the response, with its kind.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-main";
import { pathOfFileUri } from "@common/language-server/file-uri";
import type { FormattingFailure } from "@common/language-server/formatting-failure";
import path from "path";
import {
  type CancellationToken,
  type FormattingOptions,
  LSPErrorCodes,
  ResponseError,
  type TextEdit,
} from "vscode-languageserver";
import { FlowmarkFailure, type FlowmarkServer } from "../flowmark";
import type { MainProcess } from "../main-process";
import type { ServiceConfig } from "../service-config";
import type { TextDocument } from "./text-document";

export interface FormattingDependencies {
  flowmark: Pick<FlowmarkServer, "format">;
  config: Pick<ServiceConfig, "get">;
  main: Pick<MainProcess, "startTask">;
}

export async function formatDocument(
  { uri, text }: TextDocument,
  options: FormattingOptions,
  { flowmark, config, main }: FormattingDependencies,
  token: CancellationToken,
): Promise<TextEdit[]> {
  const filePath = pathOfFileUri(uri);
  const cancelled = new AbortController();
  const listening = token.onCancellationRequested(() => {
    cancelled.abort();
  });
  const task = main.startTask(trans('Formatting "%s"', path.basename(filePath)), "Flowmark");
  try {
    const edits = await flowmark.format(
      { path: filePath, text: text.toString() },
      { semantic: true },
      options,
      { timeoutMs: config.get().editor.formatTimeoutMs, signal: cancelled.signal },
    );
    task.settle();
    return edits;
  } catch (error) {
    if (cancelled.signal.aborted) {
      task.settle();
      throw new ResponseError(LSPErrorCodes.RequestCancelled, "The format was cancelled.");
    }
    if (!(error instanceof FlowmarkFailure)) {
      task.settle(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
    task.settle(error);
    const { kind, message } = error;
    const data: FormattingFailure = { kind };
    throw new ResponseError(LSPErrorCodes.RequestFailed, message, data);
  } finally {
    listening.dispose();
  }
}
