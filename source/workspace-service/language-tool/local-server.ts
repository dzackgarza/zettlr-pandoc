/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LocalLanguageTool
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The HTTP server that LanguageTool has, on this computer. It
 *                  starts with the first check and keeps its rules and the
 *                  sentences that it checked for the next ones. It accepts
 *                  connections from this computer only.
 *
 * END HEADER
 */

import {
  describeNotStarted,
  describeOutcome,
  type StartedProcess,
  startProcess,
} from "@dzack/external-process/run-process";
import { writeFile } from "fs/promises";
import { createServer } from "net";
import { OS_PRIORITY } from "../process-queue";

/**
 * Becomes the server, whose command is that of Homebrew or that of the Linux
 * packages. The server does not see when the app is gone, as it is after a
 * crash. The input of this group of processes ends then, and with it the group.
 */
const SERVER_SCRIPT = `
exec 3<&0
(read -r _ <&3; kill 0) >/dev/null 2>&1 &
exec 3<&- </dev/null
if command -v languagetool-server >/dev/null; then
  exec languagetool-server "$@"
elif command -v languagetool >/dev/null; then
  exec languagetool --http "$@"
fi
echo "It is not on the PATH." >&2
exit 127
`;

/** What the server prints when it answers. */
const STARTED = "Server started";
const START_LIMIT_MS = 60_000;

/** The settings of the server (`languagetool --http --help`). */
const SERVER_SETTINGS = [
  // An edit changes one sentence: the findings of the others are kept.
  "cacheSize=5000",
  "cacheTTLSeconds=3600",
  // The rules of a language, loaded once.
  "pipelineCaching=true",
  "maxPipelinePoolSize=4",
  "pipelineExpireTimeInSeconds=3600",
  "",
].join("\n");

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address === null || typeof address === "string") {
          reject(new Error("The system gave no port."));
        } else {
          resolve(address.port);
        }
      });
    });
  });
}

/** Resolves when the server answers, and rejects when it ended before. */
async function started(server: StartedProcess): Promise<void> {
  const limit = setTimeout(() => {
    server.stop();
  }, START_LIMIT_MS);
  let printed = "";
  const answers = new Promise<void>((resolve) => {
    const read = (chunk: Buffer): void => {
      printed += chunk.toString();
      if (printed.includes(STARTED)) {
        server.stdout.off("data", read);
        server.stdout.resume(); // Nobody reads its log.
        resolve();
      }
    };
    server.stdout.on("data", read);
  });
  const ended = server.outcome.then((outcome) => {
    throw new Error(describeOutcome("languagetool", outcome));
  });
  ended.catch(() => {}); // The end after the start is no failure of the start.
  try {
    await Promise.race([answers, ended]);
  } finally {
    clearTimeout(limit);
  }
}

/** One server, from its start to its end. */
interface ServerRun {
  /** Rejects when the server does not start. */
  url: Promise<string>;
  /** Resolves when the server ended, or did not start. */
  ended: Promise<void>;
  stop: () => void;
}

export class LocalLanguageTool {
  private present: ServerRun | undefined;
  /** Resolves when the servers that were stopped have ended. */
  private stopped: Promise<unknown> = Promise.resolve();

  /**
   * @param  {string}  settingsFile  The file that the server reads its settings from
   */
  constructor(
    private readonly settingsFile: string,
    private readonly env: NodeJS.ProcessEnv,
  ) {}

  /** The address of the server that runs, or of a new one after that one ended. */
  async url(): Promise<string> {
    this.present ??= this.run();
    return await this.present.url;
  }

  /** Ends the server; the next check starts another one. */
  async stop(): Promise<void> {
    if (this.present !== undefined) {
      this.present.stop();
      this.stopped = Promise.all([this.stopped, this.present.ended]);
      this.present = undefined;
    }
    await this.stopped;
  }

  private run(): ServerRun {
    const stop = new AbortController();
    const start = this.start(stop.signal);
    const run: ServerRun = {
      url: start.then(({ url }) => url),
      ended: start
        .then(
          async ({ server }) => {
            await server.outcome;
          },
          () => {}, // `url` has the cause.
        )
        .then(() => {
          if (this.present === run) {
            this.present = undefined;
          }
        }),
      stop: () => {
        stop.abort(new Error("LanguageTool was stopped."));
      },
    };
    return run;
  }

  private async start(stop: AbortSignal): Promise<{ url: string; server: StartedProcess }> {
    const [port] = await Promise.all([freePort(), writeFile(this.settingsFile, SERVER_SETTINGS)]);
    const options = ["--config", this.settingsFile, "--port", String(port)];
    stop.throwIfAborted();
    const server = await startProcess({
      command: "/bin/sh",
      args: ["-c", SERVER_SCRIPT, "sh", ...options],
      env: this.env,
      osPriority: OS_PRIORITY.author,
    });
    if (server.ended !== "not-yet") {
      throw new Error(describeNotStarted("/bin/sh", server));
    }
    if (stop.aborted) {
      server.stop();
    }
    stop.addEventListener("abort", () => {
      server.stop();
    });
    await started(server);
    return { url: `http://localhost:${port}`, server };
  }
}
