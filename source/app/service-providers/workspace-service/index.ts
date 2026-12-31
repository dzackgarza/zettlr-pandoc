/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WorkspaceServiceProvider
 * CVM-Role:        Service Provider
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Runs the workspace service (source/workspace-service) and
 *                  connects each window to it. A window asks for a port and
 *                  gets one end of a new message channel; the service gets
 *                  the other end, so the messages between them do not cross
 *                  the main process (`acquirePort` of Visual Studio Code is
 *                  the same exchange).
 *
 *                  A service process that ends starts again. After five ends
 *                  within three minutes it stays down, as a language server
 *                  does in `vscode-languageclient` (`DefaultErrorHandler`),
 *                  and the author gets a message.
 *
 * END HEADER
 */

import "vscode-jsonrpc/node";
import { trans } from "@common/i18n-main";
import type { StoreWriteFailureHandler } from "@common/modules/persistent-data-container";
import { responseErrorOf } from "@common/workspace-connection/port-connection";
import { mainPortEnd, type PortEnd } from "@common/workspace-connection/port-end";
import { WorkspaceServiceClient } from "@common/workspace-connection/workspace-service-client";
import {
  ConfigNotification,
  LogNotification,
  OpenPathRequest,
  type ServiceEnvironment,
  type ServiceProcessMessage,
  ShutdownRequest,
  StoreWriteFailureNotification,
} from "@dts/workspace-service/host";
import {
  type IpcMainEvent,
  MessageChannelMain,
  type UtilityProcess,
  utilityProcess,
} from "electron";
import path from "path";
import { onSendChannel } from "source/app/util/handle-ipc-channel";
import { openPath } from "source/app/util/open-path";
import type { MessageConnection } from "vscode-jsonrpc";
import type ConfigProvider from "../config";
import type LogProvider from "../log";
import ProviderContract from "../provider-contract";

/** The program of the service: a bundle beside the one of the main process. */
export const BUNDLED_WORKSPACE_SERVICE = path.join(__dirname, "workspace-service.cjs");

const MAX_ENDS = 5;
const ENDS_WINDOW_MS = 3 * 60 * 1000;

export default class WorkspaceServiceProvider extends ProviderContract {
  private readonly client: WorkspaceServiceClient;
  /** The running process. Pending before the first start; rejects once the service stays down. */
  private process = Promise.withResolvers<UtilityProcess>();
  /** The port of the main process to the next service process, taken once. */
  private ownPort = Promise.withResolvers<PortEnd>();
  private connection: MessageConnection | undefined;
  private readonly ends: number[] = [];
  private shuttingDown = false;

  constructor(
    private readonly _logger: LogProvider,
    private readonly _config: ConfigProvider,
    private readonly environment: ServiceEnvironment,
    private readonly onStoreWriteFailure: StoreWriteFailureHandler,
    private readonly showError: (title: string, message: string, contents: string) => void,
    private readonly program = BUNDLED_WORKSPACE_SERVICE,
  ) {
    super();
    // Each promise can reject before something waits for it.
    this.process.promise.catch(() => {});
    this.ownPort.promise.catch(() => {});
    this.client = new WorkspaceServiceClient(
      async () => {
        const end = await this.ownPort.promise;
        this.ownPort = Promise.withResolvers<PortEnd>();
        this.ownPort.promise.catch(() => {});
        return end;
      },
      (connection) => {
        this.prepare(connection);
      },
    );
    this._config.on("update", (option?: string) => {
      // A process that starts later gets the configuration at its start.
      this.connection
        ?.sendNotification(ConfigNotification, {
          option: option ?? null,
          config: this._config.get(),
        })
        .catch((failure) => {
          this._logger.error("[Workspace service] Could not send the configuration", failure);
        });
    });
    onSendChannel("workspace-service-port", (event, nonce) => {
      void this.connectWindow(event, nonce);
    });
  }

  /** Sends one command of the service's contract and gives its answer. */
  get invoke(): WorkspaceServiceClient["invoke"] {
    return this.client.invoke.bind(this.client);
  }

  /** Listens for one event of the service. */
  get on(): WorkspaceServiceClient["on"] {
    return this.client.on.bind(this.client);
  }

  async boot(): Promise<void> {
    this._logger.verbose("Workspace service provider booting up ...");
    this.start();
    await this.client.connect();
  }

  /** Lets the providers of the service write their files, and ends the process. */
  async shutdown(): Promise<void> {
    this._logger.verbose("Workspace service provider shutting down ...");
    this.shuttingDown = true;
    if (this.connection === undefined) {
      return; // The service is down, or never started.
    }
    const child = await this.process.promise;
    const ended = new Promise<void>((resolve) => {
      child.once("exit", () => {
        resolve();
      });
    });
    try {
      // A process that ends by itself has no answer to give.
      await Promise.race([this.connection.sendRequest(ShutdownRequest), ended]);
    } finally {
      child.kill();
      await ended;
    }
  }

  private start(): void {
    const child = utilityProcess.fork(this.program, [], {
      serviceName: "Zettlr workspace service",
      stdio: ["ignore", "inherit", "pipe"],
    });
    // What Node writes before it ends a process is the only statement of the
    // cause that a failed process leaves.
    let errorOutput = "";
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (text: string) => {
      process.stderr.write(text);
      errorOutput = (errorOutput + text).slice(-10_000);
    });
    child.once("exit", (code) => {
      this.connection = undefined;
      if (!this.shuttingDown) {
        this.ended(code, errorOutput);
      }
    });
    const { port1, port2 } = new MessageChannelMain();
    const message: ServiceProcessMessage = {
      type: "start",
      environment: this.environment,
      config: this._config.get(),
    };
    child.postMessage(message, [port2]);
    this.process.resolve(child);
    this.ownPort.resolve(mainPortEnd(port1));
  }

  /** The process ended without a request to end. */
  private ended(code: number, errorOutput: string): void {
    this._logger.error(
      `[Workspace service] The process ended with the exit code ${code}.`,
      errorOutput,
    );
    this.process = Promise.withResolvers<UtilityProcess>();
    this.process.promise.catch(() => {});
    const now = Date.now();
    this.ends.push(now);
    if (this.ends.length > MAX_ENDS) {
      this.ends.shift();
    }
    if (this.ends.length < MAX_ENDS || now - this.ends[0] > ENDS_WINDOW_MS) {
      this.start();
      return;
    }
    const failure = new Error(
      trans("The workspace service stopped. Restart the application to use it again."),
    );
    this.process.reject(failure);
    this.ownPort.reject(failure);
    this.showError(trans("The workspace service stopped"), failure.message, errorOutput);
  }

  /** The handlers of the messages that only the main process gets. */
  private prepare(connection: MessageConnection): void {
    this.connection = connection;
    connection.onNotification(LogNotification, ({ level, message, details }) => {
      this._logger[level](message, details);
    });
    connection.onNotification(StoreWriteFailureNotification, ({ filePath, message, errno }) => {
      const failure: NodeJS.ErrnoException = new Error(message);
      failure.errno = errno ?? undefined;
      this.onStoreWriteFailure(filePath, failure);
    });
    connection.onRequest(OpenPathRequest, async ({ path: target }) => {
      try {
        await openPath(target);
        return null;
      } catch (failure) {
        throw responseErrorOf(failure);
      }
    });
  }

  /**
   * Gives a window a port to the service. The answer without a port tells
   * the window that the service stays down.
   */
  private async connectWindow(event: IpcMainEvent, nonce: string): Promise<void> {
    const child = await this.process.promise.catch(() => undefined);
    if (event.sender.isDestroyed()) {
      return;
    }
    if (child === undefined) {
      event.sender.postMessage("workspace-service-port", nonce);
      return;
    }
    const { port1, port2 } = new MessageChannelMain();
    const message: ServiceProcessMessage = { type: "connect" };
    child.postMessage(message, [port2]);
    event.sender.postMessage("workspace-service-port", nonce, [port1]);
  }
}
