/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        invokeWorkspaceService
 * CVM-Role:        Test
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Sends one command to the workspace service from a page of
 *                  the running application. The page gets a port of its own,
 *                  as each window does, and closes it after the answer.
 *
 * END HEADER
 */

import { setTimeout as delay } from "node:timers/promises";
import type {
  ServiceChannel,
  ServiceCommand,
  ServiceMessage,
  ServiceResponse,
} from "@dts/workspace-service/contract";
import type { Page } from "playwright-core";

interface RpcAnswer {
  jsonrpc: "2.0";
  id?: number;
  result?: [unknown];
  error?: { message: string };
}

export async function invokeWorkspaceService<C extends ServiceChannel, K extends ServiceCommand<C>>(
  page: Page,
  channel: C,
  message: ServiceMessage<C, K>,
): Promise<ServiceResponse<C, K>> {
  const answer = await page.evaluate(
    async ([method, param]) => {
      const nonce = crypto.randomUUID();
      const port = await new Promise<MessagePort>((resolve) => {
        const received = new AbortController();
        // The listener has no name: tsx wraps a named function in a helper
        // that the page does not have.
        window.addEventListener(
          "message",
          (event: MessageEvent<unknown>) => {
            if (event.data === nonce) {
              received.abort();
              resolve(event.ports[0]);
            }
          },
          { signal: received.signal },
        );
        window.ipc.send("workspace-service-port", nonce);
      });
      try {
        return await new Promise<RpcAnswer>((resolve) => {
          // The port also delivers the events of the service.
          port.onmessage = (event: MessageEvent<RpcAnswer>) => {
            if (event.data.id === 1) {
              resolve(event.data);
            }
          };
          // A request without a progress token, as `invoke` sends one that
          // reports no progress.
          port.postMessage({ jsonrpc: "2.0", id: 1, method, params: [param, null] });
        });
      } finally {
        port.close();
      }
    },
    [channel, message] as const,
  );
  if (answer.result === undefined) {
    throw new Error(answer.error?.message ?? "The workspace service gave no answer.");
  }
  return answer.result[0] as ServiceResponse<C, K>;
}

/** Waits until the index has a folder as a Project, or as no Project. */
export async function waitForProjectState(
  page: Page,
  directoryPath: string,
  shouldBeProject: boolean,
): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const descriptor = await invokeWorkspaceService(page, "workspace-index", {
      command: "get-descriptor",
      payload: directoryPath,
    });
    if (
      descriptor.type === "directory" &&
      (descriptor.settings.project !== null) === shouldBeProject
    ) {
      return;
    }
    await delay(100);
  }
  throw new Error(
    `The index did not have ${directoryPath} as ${shouldBeProject ? "a" : "no"} Project`,
  );
}
