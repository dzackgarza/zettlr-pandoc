/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        openWindowWorkspaceService
 * CVM-Role:        Test
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A workspace service for a spec that runs the modules of a
 *                  window. The spec registers the handlers, and the window
 *                  gets its port in the way of the application
 *                  (source/common/modules/preload/index.ts).
 *
 * END HEADER
 */

import { createPortConnection } from "@common/workspace-connection/port-connection";
import { type PortEnd, pagePortEnd } from "@common/workspace-connection/port-end";
import { ServiceRegistry } from "source/workspace-service/service-registry";

export interface WindowWorkspaceService {
  /** The service process that runs now. */
  registry: ServiceRegistry;
  /** Answers the message of a window that asks for a port. */
  givePort: (nonce: string) => void;
  /** Ends the service process: each window loses its connection. */
  end: () => void;
  /** Ends the service process and starts no other: an open port holds the test run. */
  close: () => void;
}

/** @param  {Function}  register  Registers the handlers on each service process */
export function openWindowWorkspaceService(
  register: (registry: ServiceRegistry) => void,
): WindowWorkspaceService {
  let registry = new ServiceRegistry();
  register(registry);
  const ends: PortEnd[] = [];
  let closed = false;
  const closeEnds = (): void => {
    for (const end of ends.splice(0)) {
      end.close();
    }
  };
  return {
    get registry() {
      return registry;
    },
    givePort: (nonce) => {
      if (closed) {
        return;
      }
      const { port1, port2 } = new MessageChannel();
      const end = pagePortEnd(port1);
      ends.push(end);
      const connection = createPortConnection(end);
      registry.add(connection);
      connection.listen();
      const event = Object.assign(new window.Event("message"), {
        data: nonce,
        source: window,
        ports: [port2],
      });
      queueMicrotask(() => {
        window.dispatchEvent(event);
      });
    },
    end: () => {
      registry = new ServiceRegistry();
      register(registry);
      closeEnds();
    },
    close: () => {
      closed = true;
      closeEnds();
    },
  };
}
