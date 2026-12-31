/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        PortEnd, mainPortEnd, pagePortEnd
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     One end of a message port, the same for each process. A
 *                  window has a `MessagePort` of the DOM. The main process
 *                  and a utility process have Electron's `MessagePortMain`,
 *                  an event emitter whose listener gets the data and the
 *                  transferred ports of a message
 *                  (https://www.electronjs.org/docs/latest/api/message-port-main).
 *
 * END HEADER
 */

import type { MessagePortMain } from "electron";

export interface PortEnd {
  /** Sends a value that the structured clone algorithm takes. */
  postMessage(message: unknown): void;
  /** Adds a listener for the data of each message. Returns its removal. */
  onMessage(listener: (data: unknown) => void): () => void;
  /** Adds a listener for the end of the other side: it closed, or its process ended. */
  onClose(listener: () => void): void;
  /** Starts the delivery; the messages before it wait in the port. */
  start(): void;
  close(): void;
}

/** The end of the main process or of a utility process. */
export function mainPortEnd(port: MessagePortMain): PortEnd {
  return {
    postMessage: (message) => {
      port.postMessage(message);
    },
    onMessage: (listener) => {
      const receive = (event: { data: unknown }): void => {
        listener(event.data);
      };
      port.on("message", receive);
      return () => {
        port.off("message", receive);
      };
    },
    onClose: (listener) => {
      port.once("close", listener);
    },
    start: () => {
      port.start();
    },
    close: () => {
      port.close();
    },
  };
}

/** The end of a window. */
export function pagePortEnd(port: MessagePort): PortEnd {
  return {
    postMessage: (message) => {
      port.postMessage(message);
    },
    onMessage: (listener) => {
      const receive = (event: MessageEvent<unknown>): void => {
        listener(event.data);
      };
      port.addEventListener("message", receive);
      return () => {
        port.removeEventListener("message", receive);
      };
    },
    onClose: (listener) => {
      port.addEventListener("close", listener, { once: true });
    },
    start: () => {
      port.start();
    },
    close: () => {
      port.close();
    },
  };
}
