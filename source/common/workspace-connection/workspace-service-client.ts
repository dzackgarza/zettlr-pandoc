/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WorkspaceServiceClient
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The side of the workspace service's port that asks: a
 *                  window, or the main process. A request goes out once the
 *                  service listens. When the service process ends, each
 *                  request that waits for it rejects, and the client takes a
 *                  port of the next process.
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import type {
  ServiceChannel,
  ServiceCommand,
  ServiceEvent,
  ServiceEventListener,
  ServiceMessage,
  ServiceResponse,
} from "@dts/workspace-service/contract";
import {
  CancellationTokenSource,
  ConnectionError,
  ConnectionErrors,
  ErrorCodes,
  type MessageConnection,
  ParameterStructures,
  ResponseError,
} from "vscode-jsonrpc";
import { createPortConnection } from "./port-connection";
import type { PortEnd } from "./port-end";

/**
 * Whether a request failed because the service process ended before it
 * answered. The next process can answer the same request.
 */
export function serviceEndedDuring(failure: unknown): boolean {
  return (
    (failure instanceof ResponseError && failure.code === ErrorCodes.PendingResponseRejected) ||
    (failure instanceof ConnectionError && failure.code === ConnectionErrors.Closed)
  );
}

export class WorkspaceServiceClient {
  private connection: Promise<MessageConnection> | undefined;
  private readonly listeners: { [E in ServiceEvent]: Set<ServiceEventListener<E>> } = {
    "dictionary-provider": new Set(),
    "stats-updated": new Set(),
    "tikz-figures-invalidated": new Set(),
  };

  private readonly endListeners = new Set<() => void>();

  /**
   * @param  {Function}  acquire  Gives a port to a running service process
   * @param  {Function}  prepare  Adds further handlers to each new connection
   */
  constructor(
    private readonly acquire: () => Promise<PortEnd>,
    private readonly prepare: (connection: MessageConnection) => void = () => {},
  ) {}

  /**
   * Sends one command and gives its answer. An aborted `signal` cancels the
   * work of the service, and the call rejects with the reason of the signal.
   */
  async invoke<C extends ServiceChannel, K extends ServiceCommand<C>>(
    channel: C,
    message: ServiceMessage<C, K>,
    signal?: AbortSignal,
  ): Promise<ServiceResponse<C, K>> {
    const connection = await this.connect();
    signal?.throwIfAborted();
    const cancellation = new CancellationTokenSource();
    const cancel = (): void => {
      cancellation.cancel();
    };
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      // JSON-RPC has no answer `undefined`, so an answer is an array of one.
      const [answer] = await connection.sendRequest<[ServiceResponse<C, K>]>(
        channel,
        ParameterStructures.byPosition,
        message,
        cancellation.token,
      );
      signal?.throwIfAborted(); // The service answered before it saw the cancellation.
      return answer;
    } catch (failure) {
      signal?.throwIfAborted();
      throw failure;
    } finally {
      signal?.removeEventListener("abort", cancel);
      cancellation.dispose();
    }
  }

  /** Listens for one event of the service. Returns the removal of the listener. */
  on<E extends ServiceEvent>(event: E, listener: ServiceEventListener<E>): () => void {
    this.listeners[event].add(listener);
    this.connect().catch((failure) => {
      reportError(`[Workspace service] No connection for the event ${event}`, failure);
    });
    return () => {
      this.listeners[event].delete(listener);
    };
  }

  /**
   * Calls the listener each time the service process ended. What the ended
   * process announced is void: the next one knows nothing of it.
   */
  onEnd(listener: () => void): () => void {
    this.endListeners.add(listener);
    return () => {
      this.endListeners.delete(listener);
    };
  }

  /** Gives each event of a connection to the listeners of this client. */
  private receive<E extends ServiceEvent>(connection: MessageConnection, event: E): void {
    connection.onNotification(event, (...args: Parameters<ServiceEventListener<E>>) => {
      for (const listener of this.listeners[event]) {
        listener(...args);
      }
    });
  }

  /** The open connection, or a new one when there is none. */
  async connect(): Promise<MessageConnection> {
    this.connection ??= this.open();
    return await this.connection;
  }

  private async open(): Promise<MessageConnection> {
    let end: PortEnd;
    try {
      end = await this.acquire();
    } catch (failure) {
      this.connection = undefined;
      throw failure;
    }
    const connection = createPortConnection(end);
    this.prepare(connection);
    this.receive(connection, "dictionary-provider");
    this.receive(connection, "stats-updated");
    this.receive(connection, "tikz-figures-invalidated");
    connection.onClose(() => {
      // Rejects the requests that wait for an answer.
      connection.dispose();
      this.connection = undefined;
      if (Object.values(this.listeners).some((listeners) => listeners.size > 0)) {
        this.connect().catch((failure) => {
          reportError("[Workspace service] No connection to the next process", failure);
        });
      }
      for (const listener of this.endListeners) {
        listener();
      }
    });
    connection.listen();
    return connection;
  }
}
