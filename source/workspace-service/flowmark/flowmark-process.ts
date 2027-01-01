/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FlowmarkProcess
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     One process of `flowmark-server` and the connection to it,
 *                  from its start to its end.
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import { LATEX_EXT } from "@common/util/file-extention-checks";
import {
  describeNotStarted,
  describeOutcome,
  type StartedProcess,
  startProcess,
} from "@dzack/external-process/run-process";
import { hasExt } from "@dzack/pandoc-editor/util/file-extension";
import {
  ConfigurationRequest,
  createProtocolConnection,
  DidCloseTextDocumentNotification,
  DidOpenTextDocumentNotification,
  ExitNotification,
  InitializedNotification,
  InitializeRequest,
  LSPErrorCodes,
  type ProtocolConnection,
  type ProtocolNotificationType,
  type RequestParam,
  ResponseError,
  ShutdownRequest,
} from "vscode-languageserver-protocol/node";
import { OS_PRIORITY } from "../process-queue";
import { FlowmarkFailure } from "./flowmark-failure";

/** What Flowmark reads a document with, in the form of a Flowmark config file. */
export interface FlowmarkSettings {
  lint?: { context: Record<string, unknown> };
  semantic?: boolean;
}

export interface FlowmarkQuestion {
  uri: string;
  /** The text of the document; undefined for a question about its settings alone. */
  text: string | undefined;
  settings: FlowmarkSettings;
}

/** A server that does not end after its `exit` gets a signal. */
const EXIT_GRACE_MS = 5_000;

/** The settings of a request that the server has not asked for yet. */
interface WaitingSettings {
  settings: FlowmarkSettings;
  taken: () => void;
}

export class FlowmarkProcess {
  /** Why the process answers no longer. */
  private failure: FlowmarkFailure | undefined;
  private readonly settings = new Map<string, WaitingSettings>();
  /** The last request for each document that may still wait for its settings. */
  private readonly turns = new Map<string, Promise<void>>();
  private requests = 0;
  private retired = false;
  readonly ended: Promise<void>;

  private constructor(
    command: string,
    private readonly server: StartedProcess,
    private readonly connection: ProtocolConnection,
  ) {
    this.ended = server.outcome.then((outcome) => {
      this.failure = new FlowmarkFailure("flowmark-error", describeOutcome(command, outcome), true);
      connection.dispose(); // Rejects the requests that wait for an answer.
    });
    connection.onRequest(ConfigurationRequest.type, ({ items }) =>
      items.map(({ scopeUri }) => {
        const waiting = this.settings.get(scopeUri ?? "");
        waiting?.taken();
        return waiting?.settings ?? null;
      }),
    );
    connection.listen();
  }

  static async start(
    command: string,
    args: readonly string[],
    env: NodeJS.ProcessEnv,
  ): Promise<FlowmarkProcess> {
    const server = await startProcess({
      command,
      args,
      env,
      osPriority: OS_PRIORITY,
    });
    if (server.ended === "not-started") {
      throw new FlowmarkFailure(
        server.reason === "absent" ? "flowmark-absent" : "flowmark-error",
        describeNotStarted(command, server),
        true,
      );
    }
    const connection = createProtocolConnection(server.stdout, server.stdin, {
      error: (message) => reportError(`[Flowmark] ${message}`),
      warn: (message) => reportError(`[Flowmark] ${message}`),
      info: () => {},
      log: () => {},
    });
    const flowmark = new FlowmarkProcess(command, server, connection);
    await flowmark.answered(
      connection.sendRequest(InitializeRequest.type, {
        processId: process.pid,
        rootUri: null,
        capabilities: { workspace: { configuration: true } },
      }),
    );
    void flowmark.tell(InitializedNotification.type, {});
    return flowmark;
  }

  /**
   * One request about one text. The server takes the text of the document at
   * the request and asks for the settings after that, so the document closes
   * then, and the next request about it can open it with another text.
   */
  async ask<R>(
    { uri, text, settings }: FlowmarkQuestion,
    request: (connection: ProtocolConnection) => Promise<R>,
  ): Promise<R> {
    this.requests += 1;
    const before = this.turns.get(uri);
    const turn = Promise.withResolvers<void>();
    this.turns.set(uri, turn.promise);
    try {
      await before;
      if (this.failure !== undefined) {
        throw this.failure;
      }
      const settingsTaken = Promise.withResolvers<void>();
      this.settings.set(uri, { settings, taken: settingsTaken.resolve });
      if (text !== undefined) {
        const languageId = hasExt(uri, LATEX_EXT) ? "latex" : "markdown";
        void this.tell(DidOpenTextDocumentNotification.type, {
          textDocument: { uri, languageId, version: 0, text },
        });
      }
      const answer = this.answered(request(this.connection));
      try {
        await Promise.race([settingsTaken.promise, answer]);
      } finally {
        this.settings.delete(uri);
        if (text !== undefined) {
          void this.tell(DidCloseTextDocumentNotification.type, {
            textDocument: { uri },
          });
        }
        turn.resolve(); // The document is closed: the next request can open it.
      }
      return await answer;
    } finally {
      turn.resolve();
      if (this.turns.get(uri) === turn.promise) {
        this.turns.delete(uri);
      }
      this.requests -= 1;
      if (this.retired && this.requests === 0) {
        void this.close();
      }
    }
  }

  /** The answer, or the failure in the words of Flowmark. */
  private async answered<R>(answer: Promise<R>): Promise<R> {
    try {
      return await answer;
    } catch (error) {
      if (!this.server.stdin.writable) {
        // The write failed because the server ended, or it reads no more. Its
        // end says why, and can come after the failure of the write.
        this.server.stop();
        await this.ended;
      }
      if (this.failure !== undefined) {
        throw this.failure;
      }
      if (error instanceof ResponseError && error.code !== LSPErrorCodes.RequestCancelled) {
        throw new FlowmarkFailure("flowmark-error", error.message);
      }
      throw error;
    }
  }

  /** The end of the process says why a notification did not reach it. */
  private async tell<P>(
    type: ProtocolNotificationType<P, unknown>,
    params: RequestParam<P>,
  ): Promise<void> {
    try {
      await this.connection.sendNotification(type, params);
    } catch (error) {
      if (this.failure === undefined) {
        reportError("[Flowmark] Could not write to the server", error);
      }
    }
  }

  /** Takes no request any more, and ends after the answers of those that it has. */
  retire(): void {
    this.retired = true;
    if (this.requests === 0) {
      void this.close();
    }
  }

  async close(): Promise<void> {
    this.retired = true;
    const limit = setTimeout(() => {
      this.server.stop();
    }, EXIT_GRACE_MS);
    try {
      await this.connection.sendRequest(ShutdownRequest.type);
      await this.connection.sendNotification(ExitNotification.type);
    } catch {
      // It ended before it answered; `ended` settles either way.
    }
    await this.ended;
    clearTimeout(limit);
  }
}
