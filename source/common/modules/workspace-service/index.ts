/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        workspaceService
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The connection of this window to the workspace service
 *                  (source/workspace-service). `workspaceService.invoke`
 *                  asks it, and `workspaceService.on` listens for its
 *                  events; both have the types of the contract
 *                  (source/types/workspace-service/contract.ts).
 *
 *                  `windowRegister` imports `vscode-jsonrpc/browser`, which
 *                  gives the library the timers and the text encoding of a
 *                  browser.
 *
 * END HEADER
 */

import { trans } from "@common/i18n-renderer";
import { type PortEnd, pagePortEnd } from "@common/workspace-connection/port-end";
import { WorkspaceServiceClient } from "@common/workspace-connection/workspace-service-client";
import { v4 as uuid4 } from "uuid";

/**
 * Closes the port when the main process tells that the service process at the
 * other side ended. The port itself tells it late: each program that the app
 * started meanwhile holds the pipe of the process open until it ends too.
 */
function endWithProcess(port: MessagePort, nonce: string): void {
  const heard = new AbortController();
  const end = (event: MessageEvent<unknown>): void => {
    const { data } = event;
    if (
      event.source === window &&
      typeof data === "object" &&
      data !== null &&
      "endedPort" in data &&
      data.endedPort === nonce
    ) {
      port.close();
      port.dispatchEvent(new Event("close"));
    }
  };
  window.addEventListener("message", end, { signal: heard.signal });
  port.addEventListener("close", () => heard.abort(), { once: true });
}

/**
 * Asks the main process for a port to the service. The preload script hands
 * the port over with `window.postMessage`, because a port cannot cross the
 * context bridge
 * (https://www.electronjs.org/docs/latest/tutorial/message-ports#communicating-directly-between-the-main-process-and-the-main-world-of-a-context-isolated-page).
 */
async function acquirePort(): Promise<PortEnd> {
  const nonce = uuid4();
  return await new Promise<PortEnd>((resolve, reject) => {
    const receive = (event: MessageEvent<unknown>): void => {
      if (event.source !== window || event.data !== nonce) {
        return;
      }
      window.removeEventListener("message", receive);
      const [port] = event.ports;
      if (port === undefined) {
        reject(
          new Error(
            trans("The workspace service stopped. Restart the application to use it again."),
          ),
        );
        return;
      }
      endWithProcess(port, nonce);
      resolve(pagePortEnd(port));
    };
    window.addEventListener("message", receive);
    window.ipc.send("workspace-service-port", nonce);
  });
}

export const workspaceService = new WorkspaceServiceClient(acquirePort);
