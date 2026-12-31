/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Renderer-window preload seam provision
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     Importing the production renderer aggregate pulls in
 *                  modules that read the preload bridge at evaluation time
 *                  (render-mermaid registers a config-provider listener on
 *                  window.ipc). Import this module FIRST in specs that import
 *                  the aggregate; it provisions the same seams every renderer
 *                  window provides. It never fabricates behavior — listeners
 *                  are recorded no-ops, and a request for a port to the
 *                  workspace service gets the answer of an application whose
 *                  service stopped: no port. Without an answer the client of
 *                  the window waits, also in the specs that run later.
 *
 * END HEADER
 */

if (window.ipc === undefined) {
  const ipc = {
    on: () => () => {},
    invoke: async () => undefined,
    send: (channel: string, nonce: string) => {
      if (channel === "workspace-service-port") {
        const answer = Object.assign(new window.Event("message"), {
          data: nonce,
          source: window,
          ports: [],
        });
        queueMicrotask(() => {
          window.dispatchEvent(answer);
        });
      }
    },
  };
  Object.defineProperty(window, "ipc", { configurable: true, writable: true, value: ipc });
  Object.defineProperty(globalThis, "ipc", { configurable: true, writable: true, value: ipc });
}
