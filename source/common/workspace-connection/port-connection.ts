/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        createPortConnection, responseErrorOf
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A JSON-RPC connection of `vscode-jsonrpc` over one end of
 *                  a message port. A port delivers whole messages, so a
 *                  message of the connection crosses it as an object, with
 *                  the structured clone algorithm and no text encoding.
 *
 *                  Two protocols share the port: the requests and events of
 *                  the application, whose messages are objects, and the
 *                  language server protocol, whose messages are strings
 *                  (`@codemirror/lsp-client` writes them as text). A reader
 *                  takes the messages of its own protocol only.
 *
 *                  The reader and the writer that `vscode-jsonrpc/node` has
 *                  for a port do not fit `MessagePortMain`: that one gives
 *                  its listener an event with the data and the ports, and
 *                  delivers nothing before `start()`.
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import {
  AbstractMessageReader,
  AbstractMessageWriter,
  createMessageConnection,
  type DataCallback,
  Disposable,
  ErrorCodes,
  type Message,
  type MessageConnection,
  type MessageReader,
  type MessageWriter,
  ResponseError,
} from "vscode-jsonrpc";
import type { PortEnd } from "./port-end";

/** An object with the version member that each JSON-RPC message has. */
function isRpcMessage(data: unknown): data is Message {
  return typeof data === "object" && data !== null && "jsonrpc" in data;
}

class PortObjectReader extends AbstractMessageReader implements MessageReader {
  constructor(private readonly end: PortEnd) {
    super();
    end.onClose(() => {
      this.fireClose();
    });
  }

  listen(callback: DataCallback): Disposable {
    const stop = this.end.onMessage((data) => {
      if (isRpcMessage(data)) {
        callback(data);
      }
    });
    this.end.start();
    return Disposable.create(stop);
  }
}

class PortObjectWriter extends AbstractMessageWriter implements MessageWriter {
  constructor(private readonly port: PortEnd) {
    super();
    port.onClose(() => {
      this.fireClose();
    });
  }

  async write(message: Message): Promise<void> {
    // A value that cannot be cloned throws here, and the request that holds
    // it rejects with that cause.
    this.port.postMessage(message);
  }

  end(): void {
    this.port.close();
  }
}

/** The connection over `end`. The caller adds its handlers and then calls `listen`. */
export function createPortConnection(end: PortEnd): MessageConnection {
  return createMessageConnection(new PortObjectReader(end), new PortObjectWriter(end), {
    error: (message) => reportError(`[Workspace connection] ${message}`),
    warn: (message) => reportError(`[Workspace connection] ${message}`),
    info: () => {},
    log: () => {},
  });
}

/** The fields of an error that cross a port beside its message. */
export interface ErrorOrigin {
  name: string;
  code?: string;
}

/**
 * The answer to a request whose handler failed. `vscode-jsonrpc` puts a
 * sentence of its own around the message of any other error, and the window
 * shows the message to the author.
 */
export function responseErrorOf(failure: unknown): ResponseError<ErrorOrigin> {
  if (!(failure instanceof Error)) {
    return new ResponseError(ErrorCodes.InternalError, String(failure));
  }
  const { code }: NodeJS.ErrnoException = failure;
  return new ResponseError(ErrorCodes.InternalError, failure.message, {
    name: failure.name,
    ...(code === undefined ? {} : { code }),
  });
}
