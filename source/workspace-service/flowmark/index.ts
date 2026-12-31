/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FlowmarkServer
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The client of `flowmark-server`, the language server of
 *                  Flowmark. One process of it answers every lint, every
 *                  format, and the questions for the TeX vocabulary, for the
 *                  keys of a bibliography and for the prose of a text; it
 *                  starts with the first request. The text of a document and
 *                  the settings that Flowmark reads it with cross the protocol.
 *                  A cancelled request ends its work in the server, together
 *                  with the Pandoc process of that work.
 *
 * END HEADER
 */

import { fileUriOf } from "@common/language-server/file-uri";
import { formatDuration } from "@dzack/external-process/run-process";
import {
  type CancellationToken,
  CancellationTokenSource,
  type Diagnostic,
  DocumentDiagnosticReportKind,
  DocumentDiagnosticRequest,
  DocumentFormattingRequest,
  ExecuteCommandRequest,
  type FormattingOptions,
  type TextEdit,
} from "vscode-languageserver-protocol";
import type { ServiceProvider } from "../service-provider";
import { FlowmarkFailure } from "./flowmark-failure";
import { FlowmarkProcess, type FlowmarkSettings } from "./flowmark-process";

export { FlowmarkFailure } from "./flowmark-failure";
export type { FlowmarkSettings } from "./flowmark-process";

export interface FlowmarkCall {
  timeoutMs: number;
  /** An abort ends the work; the call then rejects with the reason. */
  signal?: AbortSignal;
}

/** The text of a document. A text that has no file has the path "". */
export interface FlowmarkText {
  path: string;
  text: string;
}

const SERVER = { command: "flowmark-server", args: ["--stdio"] };
const TEX_VOCABULARY = "flowmark.texVocabulary";
const BIBLIOGRAPHY_KEYS = "flowmark.bibliographyKeys";
const ANNOTATED_TEXT = "flowmark.annotatedText";
const NO_FILE = "untitled:document";

function uriOf(documentPath: string): string {
  return documentPath === "" ? NO_FILE : fileUriOf(documentPath);
}

export class FlowmarkServer implements ServiceProvider {
  private running: Promise<FlowmarkProcess> | undefined;
  private stopped = false;

  constructor(
    private readonly env: NodeJS.ProcessEnv,
    private readonly server: { command: string; args: readonly string[] } = SERVER,
  ) {}

  async boot(): Promise<void> {}

  async shutdown(): Promise<void> {
    this.stopped = true;
    const running = await this.running?.catch(() => undefined);
    await running?.close();
  }

  /** The requests from now on go to the Flowmark that is installed now. */
  restart(): void {
    const { running } = this;
    this.running = undefined;
    running?.then(
      (flowmark) => {
        flowmark.retire();
      },
      () => {}, // Whoever asked for it has the failure.
    );
  }

  async diagnostics(
    { path: documentPath, text }: FlowmarkText,
    settings: FlowmarkSettings,
    call: FlowmarkCall,
  ): Promise<Diagnostic[]> {
    const uri = uriOf(documentPath);
    const report = await this.call(call, async (flowmark, token) => {
      const params = { textDocument: { uri } };
      return await flowmark.ask(
        { uri, text, settings },
        async (server) => await server.sendRequest(DocumentDiagnosticRequest.type, params, token),
      );
    });
    if (report.kind !== DocumentDiagnosticReportKind.Full) {
      throw new FlowmarkFailure("flowmark-invalid-output", "Flowmark gave no full report.");
    }
    return report.items;
  }

  /** The edits that format the text. */
  async format(
    { path: documentPath, text }: FlowmarkText,
    settings: FlowmarkSettings,
    options: FormattingOptions,
    call: FlowmarkCall,
  ): Promise<TextEdit[]> {
    const uri = uriOf(documentPath);
    const edits = await this.call(call, async (flowmark, token) => {
      const params = { textDocument: { uri }, options };
      return await flowmark.ask(
        { uri, text, settings },
        async (server) => await server.sendRequest(DocumentFormattingRequest.type, params, token),
      );
    });
    return edits ?? [];
  }

  /**
   * The text as LanguageTool takes it: what is prose, and what is math or raw
   * TeX with the word that stands for it.
   */
  async annotatedText(
    { path: documentPath, text }: FlowmarkText,
    call: FlowmarkCall,
  ): Promise<unknown> {
    const uri = uriOf(documentPath);
    return await this.call(call, async (flowmark, token) => {
      const params = { command: ANNOTATED_TEXT, arguments: [uri] };
      return await flowmark.ask({ uri, text, settings: {} }, async (server) => {
        const answer: unknown = await server.sendRequest(ExecuteCommandRequest.type, params, token);
        return answer;
      });
    });
  }

  /** The answer of Flowmark's command for the TeX vocabulary of the settings. */
  async texVocabulary(settings: FlowmarkSettings, call: FlowmarkCall): Promise<unknown> {
    const question = { uri: NO_FILE, text: undefined, settings };
    return await this.call(call, async (flowmark, token) => {
      const params = { command: TEX_VOCABULARY, arguments: [NO_FILE] };
      return await flowmark.ask(question, async (server) => {
        const answer: unknown = await server.sendRequest(ExecuteCommandRequest.type, params, token);
        return answer;
      });
    });
  }

  /** The citation keys that the lint finds in a bibliography file. */
  async bibliographyKeys(file: string, call: FlowmarkCall): Promise<string[]> {
    const question = { uri: NO_FILE, text: undefined, settings: {} };
    const keys = await this.call(call, async (flowmark, token) => {
      const params = { command: BIBLIOGRAPHY_KEYS, arguments: [fileUriOf(file)] };
      return await flowmark.ask(question, async (server) => {
        const answer: unknown = await server.sendRequest(ExecuteCommandRequest.type, params, token);
        return answer;
      });
    });
    if (!Array.isArray(keys) || !keys.every((key) => typeof key === "string")) {
      throw new FlowmarkFailure(
        "flowmark-invalid-output",
        `Flowmark gave no list of the keys of ${file}.`,
      );
    }
    return keys;
  }

  /** The time limit counts from here: it includes the start of the server. */
  private async call<R>(
    { timeoutMs, signal }: FlowmarkCall,
    ask: (flowmark: FlowmarkProcess, token: CancellationToken) => Promise<R>,
  ): Promise<R> {
    signal?.throwIfAborted();
    const cancellation = new CancellationTokenSource();
    let timedOut = false;
    const cancel = (): void => {
      cancellation.cancel();
    };
    const limit = setTimeout(() => {
      timedOut = true;
      cancel();
    }, timeoutMs);
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      return await ask(await this.process(), cancellation.token);
    } catch (error) {
      signal?.throwIfAborted();
      if (timedOut) {
        throw new FlowmarkFailure(
          "flowmark-timeout",
          `${this.server.command} did not answer within ${formatDuration(timeoutMs)}`,
        );
      }
      throw error;
    } finally {
      clearTimeout(limit);
      signal?.removeEventListener("abort", cancel);
      cancellation.dispose();
    }
  }

  /** The process that runs, or a new one after that one ended. */
  private async process(): Promise<FlowmarkProcess> {
    if (this.stopped) {
      throw new Error("The application quits.");
    }
    if (this.running === undefined) {
      const { command, args } = this.server;
      const running = FlowmarkProcess.start(command, args, this.env);
      this.running = running;
      const forget = (): void => {
        if (this.running === running) {
          this.running = undefined;
        }
      };
      running.then(async (flowmark) => await flowmark.ended).then(forget, forget);
    }
    return await this.running;
  }
}
