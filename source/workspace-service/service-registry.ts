/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ServiceRegistry
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The connections of the workspace service, one for each
 *                  window and one for the main process. A provider registers
 *                  the handlers of its channel once, and each connection has
 *                  them.
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import { responseErrorOf } from "@common/workspace-connection/port-connection";
import type {
  ServiceChannel,
  ServiceCommand,
  ServiceEvent,
  ServiceEventContracts,
  ServiceMessage,
  ServiceProgress,
  ServiceResponse,
} from "@dts/workspace-service/contract";
import type { Answer } from "source/app/util/handle-ipc-channel";
import {
  type CancellationToken,
  type MessageConnection,
  ParameterStructures,
  type ProgressToken,
  ProgressType,
} from "vscode-jsonrpc";

/** What a handler gets beside the message. */
export interface RequestContext<P = never> {
  /** Aborted when the sender cancels the request, and when its connection closes. */
  signal: AbortSignal;
  /** Sends a part of the work to the sender, before the answer. */
  sendProgress: (value: P) => void;
}

/**
 * The handlers of a channel: one for each command of its contract. A map
 * without a command of the contract, or with a handler whose answer is not
 * the response of its command, does not compile.
 */
export type ServiceHandlers<C extends ServiceChannel> = {
  [K in ServiceCommand<C>]: (
    message: ServiceMessage<C, K>,
    context: RequestContext<ServiceProgress<C, K>>,
  ) => Answer<ServiceResponse<C, K>> | Promise<Answer<ServiceResponse<C, K>>>;
};

function answer<C extends ServiceChannel, K extends ServiceCommand<C>>(
  channel: C,
  handlers: ServiceHandlers<C>,
  message: ServiceMessage<C, K>,
  context: RequestContext<ServiceProgress<C, K>>,
): Answer<ServiceResponse<C, K>> | Promise<Answer<ServiceResponse<C, K>>> {
  const command: K = message.command;
  if (!Object.hasOwn(handlers, command)) {
    throw new Error(`The channel ${channel} has no command ${String(command)}.`);
  }
  return handlers[command](message, context);
}

export class ServiceRegistry {
  private readonly connections = new Set<MessageConnection>();
  private readonly registrations: Array<(connection: MessageConnection) => void> = [];

  /** Registers the handlers of a channel on each connection, open or to come. */
  handle<C extends ServiceChannel>(channel: C, handlers: ServiceHandlers<C>): void {
    const register = (connection: MessageConnection): void => {
      connection.onRequest(
        channel,
        async (
          message: ServiceMessage<C, ServiceCommand<C>>,
          progress: ProgressToken | null,
          token: CancellationToken,
        ) => {
          const request = new AbortController();
          const abort = (): void => {
            request.abort();
          };
          token.onCancellationRequested(abort);
          const closing = connection.onClose(abort);
          const sendProgress = (value: ServiceProgress<C, ServiceCommand<C>>): void => {
            if (progress !== null) {
              connection.sendProgress(new ProgressType(), progress, value).catch((failure) => {
                reportError(`[Workspace service] Could not send progress on ${channel}`, failure);
              });
            }
          };
          try {
            const context = { signal: request.signal, sendProgress };
            return [await answer(channel, handlers, message, context)];
          } catch (failure) {
            throw responseErrorOf(failure);
          } finally {
            closing.dispose();
          }
        },
      );
    };
    this.registrations.push(register);
    for (const connection of this.connections) {
      register(connection);
    }
  }

  /** Takes a connection. It has the handlers of each channel when this returns. */
  add(connection: MessageConnection): void {
    this.connections.add(connection);
    for (const register of this.registrations) {
      register(connection);
    }
    connection.onClose(() => {
      this.connections.delete(connection);
      connection.dispose();
    });
  }

  /** Sends an event to each window and to the main process. */
  broadcast<E extends ServiceEvent>(event: E, ...args: ServiceEventContracts[E]): void {
    for (const connection of this.connections) {
      connection
        .sendNotification(event, ParameterStructures.byPosition, ...args)
        .catch((failure) => {
          reportError(`[Workspace service] Could not send the event ${event}`, failure);
        });
    }
  }
}
