/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        A real preload-bridge double for the collaboration store
 * CVM-Role:        Test
 * License:         GNU GPL v3
 *
 * Description:     source/pinia/document-collaboration-store.ts reads
 *                  window.ipc at module-evaluation time, so window.ipc must
 *                  already be a working transport before that module is
 *                  first imported anywhere in this process. This module has
 *                  no imports of its own, so importing it FIRST (before the
 *                  store) installs window.ipc synchronously, ahead of the
 *                  store's own top-level read of it.
 *
 *                  It is not a mock of the IPC contract: `on` really queues
 *                  listeners per channel, `emit` really invokes them, and
 *                  `invoke` really counts calls and awaits a caller-supplied
 *                  responder. It is the renderer side of the same seam
 *                  collaboration-test-authority.ts is the main-process side
 *                  of: the smallest complete implementation of the preload
 *                  bridge, not a behavior stand-in for it.
 *
 * END HEADER
 */

type IpcListener = (event: unknown, payload: unknown) => void;

/**
 * The renderer sends collaboration work over two shapes of channel: the
 * `documents-provider` multiplexer, where the operation is a `command`
 * field (only the session read, get-collaboration-session, still goes over
 * it), and a typed operation channel per operation, where the channel name
 * IS the operation and the whole message is the payload (every annotation
 * and review mutation — see DocumentIpcHandlers). Both reach the responder
 * here, and both are counted under the operation's own name.
 */
interface InvokeMessage {
  command: string;
  payload?: unknown;
}

const listenersByChannel = new Map<string, IpcListener[]>();
const invokeCallCountByCommand = new Map<string, number>();

let invokeResponder: (message: InvokeMessage) => Promise<unknown> = async () => undefined;
const servicePorts: EventTarget[] = [];

/** Answers a request to the service, and can send parts of the work before the answer. */
type ServiceResponder = (
  channel: string,
  message: InvokeMessage,
  sendProgress: (value: unknown) => void,
) => Promise<unknown>;

let serviceResponder: ServiceResponder = async () => undefined;

export const documentCollaborationIpcDouble = {
  /** The `send` of the preload bridge, for a spec that installs a bridge of its own. */
  send: (channel: string, nonce?: unknown): void => {
    if (channel === "workspace-service-port") {
      handOverServicePort(nonce);
    }
  },
  /** Install what `workspaceService.invoke` resolves to. */
  setServiceResponder(responder: ServiceResponder): void {
    serviceResponder = responder;
  },

  /** Sends one event of the workspace service to each open port. */
  emitServiceEvent(event: string, ...params: unknown[]): void {
    for (const port of servicePorts) {
      deliver(port, { jsonrpc: "2.0", method: event, params });
    }
  },

  /**
   * Closes each open port, as the end of the service process does: the
   * client of the window then asks the bridge that is installed now for a
   * port. For a spec with a service of its own.
   */
  endService(): void {
    for (const port of servicePorts.splice(0)) {
      port.dispatchEvent(new Event("close"));
    }
  },

  /** Simulate a main-process broadcast reaching every renderer listener. */
  emit(channel: string, payload: unknown): void {
    for (const listener of listenersByChannel.get(channel) ?? []) {
      listener(undefined, payload);
    }
  },
  /** How many times `invoke` named one operation, by command or channel. */
  invokeCallCount(command: string): number {
    return invokeCallCountByCommand.get(command) ?? 0;
  },
  /** Install what an `invoke` resolves to. */
  setInvokeResponder(responder: (message: InvokeMessage) => Promise<unknown>): void {
    invokeResponder = responder;
  },
  /**
   * Drop every registered listener and call count. Each test creates its own
   * Pinia store, which registers its own 'documents-update' listener onto
   * this module-level double; without a reset between tests, an earlier
   * test's store would still be listening (and being counted) during a
   * later one.
   */
  reset(): void {
    listenersByChannel.clear();
    invokeCallCountByCommand.clear();
    invokeResponder = async () => undefined;
    serviceResponder = async () => undefined;
  },
};

/** Hands the page a port to the service double, as the preload script does. */
function handOverServicePort(nonce: unknown): void {
  const port = new EventTarget();
  servicePorts.push(port);
  Object.assign(port, {
    start: () => {},
    close: () => {},
    postMessage: (request: {
      id?: number | string;
      method: string;
      params: [InvokeMessage, number | null];
    }) => {
      if (request.id === undefined) {
        return; // The cancellation of a request
      }
      const [message, token] = request.params;
      const sendProgress = (value: unknown): void => {
        deliver(port, { jsonrpc: "2.0", method: "$/progress", params: { token, value } });
      };
      serviceResponder(request.method, message, sendProgress).then(
        (answer) => {
          deliver(port, { jsonrpc: "2.0", id: request.id, result: [answer] });
        },
        (failure: Error) => {
          const error = { code: -32603, message: failure.message };
          deliver(port, { jsonrpc: "2.0", id: request.id, error });
        },
      );
    },
  });
  queueMicrotask(() => {
    const event = new window.Event("message");
    Object.assign(event, { data: nonce, source: window, ports: [port] });
    window.dispatchEvent(event);
  });
}

function deliver(port: EventTarget, data: unknown): void {
  port.dispatchEvent(Object.assign(new Event("message"), { data }));
}

const ipcTransport = {
  on(channel: string, listener: IpcListener): () => void {
    const list = listenersByChannel.get(channel) ?? [];
    list.push(listener);
    listenersByChannel.set(channel, list);
    return () => {
      const idx = list.indexOf(listener);
      if (idx >= 0) {
        list.splice(idx, 1);
      }
    };
  },
  invoke: async (channel: string, message: InvokeMessage): Promise<unknown> => {
    const operation = channel === "documents-provider" ? message.command : channel;
    const request =
      channel === "documents-provider" ? message : { command: channel, payload: message };
    invokeCallCountByCommand.set(operation, (invokeCallCountByCommand.get(operation) ?? 0) + 1);
    return await invokeResponder(request);
  },
  send: documentCollaborationIpcDouble.send,
};

// The transport implements the channels this store uses, not every overload
// of the typed ZettlrIpcInvoke, so it is installed as a property value.
Object.defineProperty(window, "ipc", { configurable: true, writable: true, value: ipcTransport });

export {};
