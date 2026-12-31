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
  ServiceProgress,
  ServiceResponse,
} from "@dts/workspace-service/contract";
import {
  CancellationTokenSource,
  ConnectionError,
  ConnectionErrors,
  ErrorCodes,
  type MessageConnection,
  ParameterStructures,
  ProgressType,
  ResponseError,
} from "vscode-jsonrpc";
import { createPortConnection } from "./port-connection";
import type { PortEnd } from "./port-end";

/**
 * Whether a request failed because the service process ended before it
 * answered. The next process can answer the same request.
 */
function serviceEndedDuring(failure: unknown): boolean {
  return (
    (failure instanceof ResponseError && failure.code === ErrorCodes.PendingResponseRejected) ||
    (failure instanceof ConnectionError && failure.code === ConnectionErrors.Closed)
  );
}

/**
 * Sends a command whose answer is the same from each service process. When
 * the process ends before it answers, the next one gets the command. The
 * service gives no port any longer after repeated ends, and that failure
 * reaches the caller.
 */
export async function askWorkspaceService<C extends ServiceChannel, K extends ServiceCommand<C>>(
  service: Pick<WorkspaceServiceClient, "invoke">,
  channel: C,
  message: ServiceMessage<C, K>,
  signal?: AbortSignal,
): Promise<ServiceResponse<C, K>> {
  for (;;) {
    try {
      return await service.invoke(channel, message, signal);
    } catch (failure) {
      if (!serviceEndedDuring(failure)) {
        throw failure;
      }
    }
  }
}

export class WorkspaceServiceClient {
  private connection: Promise<MessageConnection> | undefined;
  private readonly listeners: { [E in ServiceEvent]: Set<ServiceEventListener<E>> } = {
    "citeproc-database-updated": new Set(),
    "citeproc-problems": new Set(),
    "dictionary-provider": new Set(),
    "stats-updated": new Set(),
    "tikz-figures-invalidated": new Set(),
    "folders-changed": new Set(),
    "projects-changed": new Set(),
    "listing-changed": new Set(),
    "fsal-ignore-rules": new Set(),
    "workspace-indexed": new Set(),
    "workspace-links-changed": new Set(),
    "workspace-tags-changed": new Set(),
    "colored-tags-updated": new Set(),
  };
  private readonly reconnectListeners = new Set<() => void>();
  /** The token of the last request that listens to its progress. */
  private lastProgressToken = 0;

  private readonly endListeners = new Set<() => void>();

  /** The port of the open connection. */
  private port: PortEnd | undefined;
  private readonly portListeners = new Set<(end: PortEnd) => void>();
  private readonly refusalListeners = new Set<(failure: unknown) => void>();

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
   * `onProgress` gets what the service sends before the answer.
   */
  async invoke<C extends ServiceChannel, K extends ServiceCommand<C>>(
    channel: C,
    message: ServiceMessage<C, K>,
    signal?: AbortSignal,
    onProgress?: (value: ServiceProgress<C, K>) => void,
  ): Promise<ServiceResponse<C, K>> {
    const connection = await this.connect();
    signal?.throwIfAborted();
    const cancellation = new CancellationTokenSource();
    const cancel = (): void => {
      cancellation.cancel();
    };
    signal?.addEventListener("abort", cancel, { once: true });
    const progress = onProgress === undefined ? null : ++this.lastProgressToken;
    const progressListener =
      progress === null
        ? undefined
        : connection.onProgress(
            new ProgressType<ServiceProgress<C, K>>(),
            progress,
            (value: ServiceProgress<C, K>) => {
              if (signal?.aborted !== true) {
                onProgress?.(value);
              }
            },
          );
    try {
      // JSON-RPC has no answer `undefined`, so an answer is an array of one.
      const [answer] = await connection.sendRequest<[ServiceResponse<C, K>]>(
        channel,
        ParameterStructures.byPosition,
        message,
        progress,
        cancellation.token,
      );
      signal?.throwIfAborted(); // The service answered before it saw the cancellation.
      return answer;
    } catch (failure) {
      signal?.throwIfAborted();
      throw failure;
    } finally {
      signal?.removeEventListener("abort", cancel);
      progressListener?.dispose();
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
   * Calls the listener each time a copy of the service's state is out of date:
   * at each of these events, and at the end of each service process, because an
   * event that the next one sends before this client has its port never arrives.
   * A request from the listener goes to the next process. Returns the removal
   * of the listener.
   */
  onChange(events: readonly ServiceEvent[], listener: () => void): () => void {
    const removals = [
      ...events.map((event) => this.on(event, () => listener())),
      this.onEnd(listener),
    ];
    return () => {
      for (const remove of removals) {
        remove();
      }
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

  /**
   * Calls the listener each time the client is connected again after a service
   * process ended: the events of the time between never arrive, so whoever
   * takes the state from the arguments of an event reads it again. Returns the
   * removal of the listener. A listener that reads no arguments uses `onChange`.
   */
  onReconnect(listener: () => void): () => void {
    this.reconnectListeners.add(listener);
    return () => {
      this.reconnectListeners.delete(listener);
    };
  }

  /**
   * Gives the listener the port to the service, and the port of each next
   * service process. The language server protocol runs on this port beside the
   * messages of this client. `onRefusal` gets the cause when there is no
   * process to connect to; a later request can start one.
   */
  onPort(listener: (end: PortEnd) => void, onRefusal: (failure: unknown) => void): void {
    this.portListeners.add(listener);
    this.refusalListeners.add(onRefusal);
    if (this.port !== undefined) {
      listener(this.port);
      return;
    }
    this.connect().catch((failure) => {
      reportError("[Workspace service] No connection for the language server protocol", failure);
    });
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
      for (const listener of this.refusalListeners) {
        listener(failure);
      }
      throw failure;
    }
    const connection = createPortConnection(end);
    this.prepare(connection);
    for (const event of Object.keys(this.listeners) as ServiceEvent[]) {
      this.receive(connection, event);
    }
    connection.onClose(() => {
      // Rejects the requests that wait for an answer.
      connection.dispose();
      this.connection = undefined;
      this.port = undefined;
      if (
        this.portListeners.size > 0 ||
        Object.values(this.listeners).some((listeners) => listeners.size > 0)
      ) {
        this.connect().then(
          () => {
            for (const listener of this.reconnectListeners) {
              listener();
            }
          },
          (failure) => {
            reportError("[Workspace service] No connection to the next process", failure);
          },
        );
      }
      for (const listener of this.endListeners) {
        listener();
      }
    });
    connection.listen();
    this.port = end;
    for (const listener of this.portListeners) {
      listener(end);
    }
    return connection;
  }
}
