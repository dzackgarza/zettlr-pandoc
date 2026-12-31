/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        cancellable
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Runs the work of a request that a client can cancel. The
 *                  signal of the work aborts also when the client goes, whom
 *                  nobody can answer any more. A failure of the work is the
 *                  error of the response, in its own words.
 *
 * END HEADER
 */

import { type CancellationToken, LSPErrorCodes, ResponseError } from "vscode-languageserver";

export async function cancellable<Result>(
  { token, gone }: { token: CancellationToken; gone: AbortSignal },
  work: (signal: AbortSignal) => Promise<Result>,
): Promise<Result> {
  const cancelled = new AbortController();
  if (token.isCancellationRequested) {
    cancelled.abort();
  }
  const listening = token.onCancellationRequested(() => {
    cancelled.abort();
  });
  const signal = AbortSignal.any([cancelled.signal, gone]);
  try {
    return await work(signal);
  } catch (error) {
    if (signal.aborted) {
      throw new ResponseError(LSPErrorCodes.RequestCancelled, "The request was cancelled.");
    }
    if (error instanceof ResponseError || !(error instanceof Error)) {
      throw error;
    }
    throw new ResponseError(LSPErrorCodes.RequestFailed, error.message);
  } finally {
    listening.dispose();
  }
}
