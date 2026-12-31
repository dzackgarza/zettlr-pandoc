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
 *                  are recorded no-ops.
 *
 * END HEADER
 */

import {
  answerCitationRequest,
  type CitationProviderRequest,
  isCitationRequest,
} from "./citation-widget-test-helper";

if (window.ipc === undefined) {
  const ipc = {
    on: () => () => {},
    invoke: async (channel: string, message?: CitationProviderRequest) =>
      isCitationRequest(channel, message) ? answerCitationRequest(message) : undefined,
    send: () => {},
  };
  Object.defineProperty(window, "ipc", { configurable: true, writable: true, value: ipc });
  Object.defineProperty(globalThis, "ipc", { configurable: true, writable: true, value: ipc });
}
