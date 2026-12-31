/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        PortTextReader, PortTextWriter, portTransport
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The language server protocol on a port of the workspace service.
 *                  Its messages are strings, and the messages of the application on
 *                  the same port are objects (see port-connection.ts).
 *
 * END HEADER
 */

import type { Transport } from "@codemirror/lsp-client";
import {
  AbstractMessageReader,
  AbstractMessageWriter,
  type DataCallback,
  Disposable,
  type Message,
  type MessageReader,
  type MessageWriter,
  type RequestMessage,
} from "vscode-jsonrpc";
import type { PortEnd } from "./port-end";

/** The side of the server that reads. */
export class PortTextReader extends AbstractMessageReader implements MessageReader {
  constructor(private readonly end: PortEnd) {
    super();
    end.onClose(() => {
      this.fireClose();
    });
  }

  listen(callback: DataCallback): Disposable {
    return Disposable.create(
      this.end.onMessage((data) => {
        if (typeof data === "string") {
          callback(JSON.parse(data) as Message);
        }
      }),
    );
  }
}

/** The side of the server that writes. */
export class PortTextWriter extends AbstractMessageWriter implements MessageWriter {
  constructor(private readonly port: PortEnd) {
    super();
    port.onClose(() => {
      this.fireClose();
    });
  }

  async write(message: Message): Promise<void> {
    this.port.postMessage(JSON.stringify(message));
  }

  /** The port stays open: the messages of the application use it too. */
  end(): void {}
}

/**
 * The side of the client, in the form that `@codemirror/lsp-client` takes. The
 * library refuses each request of the server, so the transport answers the
 * ones of `requests`: requests without parameters whose result is null.
 */
export function portTransport(end: PortEnd, requests: Record<string, () => void> = {}): Transport {
  const answered = (data: string): boolean => {
    const method = Object.keys(requests).find((name) => data.includes(JSON.stringify(name)));
    if (method === undefined) {
      return false;
    }
    const message = JSON.parse(data) as Partial<RequestMessage>;
    if (message.method !== method || message.id === undefined) {
      return false;
    }
    end.postMessage(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: null }));
    requests[method]();
    return true;
  };
  const removals = new Map<(message: string) => void, () => void>();
  return {
    send: (message) => {
      end.postMessage(message);
    },
    subscribe: (handler) => {
      const remove = end.onMessage((data) => {
        if (typeof data === "string" && !answered(data)) {
          handler(data);
        }
      });
      removals.set(handler, remove);
    },
    unsubscribe: (handler) => {
      removals.get(handler)?.();
      removals.delete(handler);
    },
  };
}
