/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        askTikzFigures
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Asks the owner of the TikZ figures in the workspace
 *                  service. A request that waits when the service process
 *                  ends goes to the next process, which reads the finished
 *                  figures from the cache directory.
 *
 * END HEADER
 */

import type {
  ServiceCommand,
  ServiceMessage,
  ServiceResponse,
} from "@dts/workspace-service/contract";
import { serviceEndedDuring, type WorkspaceServiceClient } from "./workspace-service-client";

export async function askTikzFigures<K extends ServiceCommand<"tikz-figures">>(
  service: Pick<WorkspaceServiceClient, "invoke">,
  message: ServiceMessage<"tikz-figures", K>,
  signal?: AbortSignal,
): Promise<ServiceResponse<"tikz-figures", K>> {
  for (;;) {
    try {
      return await service.invoke("tikz-figures", message, signal);
    } catch (failure) {
      // The service gives no port any longer after repeated ends, and that
      // failure ends this loop.
      if (!serviceEndedDuring(failure)) {
        throw failure;
      }
    }
  }
}
