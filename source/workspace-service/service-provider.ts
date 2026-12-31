/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ServiceProvider, answerShutdown
 * CVM-Role:        Class Contract
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What each provider of the workspace service has. Its
 *                  constructor registers its handlers; the service answers
 *                  no request before each provider booted.
 *
 * END HEADER
 */

import { responseErrorOf } from "@common/workspace-connection/port-connection";
import { ShutdownRequest } from "@dts/workspace-service/host";
import { runEachStep } from "source/app/util/run-each-step";
import type { MessageConnection } from "vscode-jsonrpc";

export interface ServiceProvider {
  boot(): Promise<void>;
  /** Writes what is unwritten and releases what the provider holds. */
  shutdown(): Promise<void>;
}

/**
 * Shuts the providers down in their order when the main process asks for it.
 * The process ends after the answer, so a provider that fails does not keep
 * the ones after it from their last write. The answer has each failure.
 */
export function answerShutdown(
  connection: MessageConnection,
  providers: readonly ServiceProvider[],
): void {
  connection.onRequest(ShutdownRequest, async () => {
    try {
      await runEachStep(providers.map((provider) => async () => await provider.shutdown()));
      return null;
    } catch (failure) {
      throw responseErrorOf(failure);
    }
  });
}
