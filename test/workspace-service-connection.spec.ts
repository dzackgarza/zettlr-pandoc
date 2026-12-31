/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the connection between a window and the service
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A client and a registry talk over a real message channel,
 *                  whose messages the structured clone algorithm copies.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { createPortConnection } from "@common/workspace-connection/port-connection";
import { type PortEnd, pagePortEnd } from "@common/workspace-connection/port-end";
import { WorkspaceServiceClient } from "@common/workspace-connection/workspace-service-client";
import { ServiceRegistry } from "source/workspace-service/service-registry";
import type { Stats } from "source/workspace-service/stats/ipc-contract";

const STATS: Stats = { wordCount: { "2026-12-31": 3 }, charCount: {}, pomodoros: {} };

describe("The connection to the workspace service", function () {
  let registry: ServiceRegistry;
  let serviceEnds: PortEnd[];

  /** Starts a service that has the statistics, and gives a port to it. */
  function start(getData: (signal: AbortSignal) => Stats | Promise<Stats>): PortEnd {
    registry = new ServiceRegistry();
    registry.handle("stats-provider", {
      "get-data": async (_message, { signal }) => await getData(signal),
      "update-counts": () => {
        const failure: NodeJS.ErrnoException = new Error("stats.json: read-only file system");
        failure.code = "EROFS";
        throw failure;
      },
      "increase-pomodoros": () => {},
    });
    const { port1, port2 } = new MessageChannel();
    const end = pagePortEnd(port1);
    serviceEnds.push(end);
    const connection = createPortConnection(end);
    registry.add(connection);
    connection.listen();
    return pagePortEnd(port2);
  }

  beforeEach(function () {
    serviceEnds = [];
  });

  afterEach(function () {
    for (const end of serviceEnds) {
      end.close();
    }
  });

  it("answers a command, also one that has no answer", async function () {
    const client = new WorkspaceServiceClient(async () => start(() => STATS));
    assert.deepEqual(await client.invoke("stats-provider", { command: "get-data" }), STATS);
    assert.equal(
      await client.invoke("stats-provider", { command: "increase-pomodoros" }),
      undefined,
    );
  });

  it("rejects with the message and the code of the failure", async function () {
    const client = new WorkspaceServiceClient(async () => start(() => STATS));
    await assert.rejects(
      client.invoke("stats-provider", {
        command: "update-counts",
        payload: { words: 1, chars: 1 },
      }),
      { message: "stats.json: read-only file system", data: { name: "Error", code: "EROFS" } },
    );
  });

  it("gives the progress of a request to its sender, before the answer", async function () {
    const client = new WorkspaceServiceClient(async () => {
      const end = start(() => STATS);
      registry.handle("search", {
        "full-text-search": ({ payload }, { sendProgress }) => {
          for (const documentPath of Object.keys(payload.unsavedTexts)) {
            sendProgress({
              results: [],
              notSearched: [{ documentPath, kind: "file", cause: "EACCES" }],
              progress: 0.5,
            });
          }
          return { status: "ok" as const, matchCount: 0, truncated: false };
        },
        "plan-replace": () => {
          throw new Error("This spec replaces nothing");
        },
        "search-text": () => {
          throw new Error("This spec searches no single text");
        },
      });
      return end;
    });
    const search = async (documentPaths: string[]): Promise<string[]> => {
      const received: string[] = [];
      const answer = await client.invoke(
        "search",
        {
          command: "full-text-search",
          payload: {
            query: {
              text: "a",
              regex: false,
              matchCase: false,
              wholeWord: false,
              include: "",
              exclude: "",
            },
            unsavedTexts: Object.fromEntries(
              documentPaths.map((documentPath) => [documentPath, ""]),
            ),
          },
        },
        undefined,
        (found) => {
          received.push(...found.notSearched.map(({ documentPath }) => documentPath));
        },
      );
      assert.equal(answer.status, "ok");
      return received;
    };
    // Two requests at once: each gets its own.
    assert.deepEqual(await Promise.all([search(["/a.md", "/b.md"]), search(["/c.md"])]), [
      ["/a.md", "/b.md"],
      ["/c.md"],
    ]);
  });

  it("cancels the work of a request that its sender aborts", async function () {
    const cancelled = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const client = new WorkspaceServiceClient(async () =>
      start(async (signal) => {
        started.resolve();
        await new Promise<void>((resolve) => {
          signal.addEventListener("abort", () => {
            resolve();
          });
        });
        cancelled.resolve();
        return STATS;
      }),
    );
    const controller = new AbortController();
    const answer = client.invoke("stats-provider", { command: "get-data" }, controller.signal);
    await started.promise;
    controller.abort();
    await cancelled.promise;
    await assert.rejects(answer, { name: "AbortError" });
  });

  it("gets the events of the next service process after one ended", async function () {
    const ends: Array<PromiseWithResolvers<PortEnd>> = [
      Promise.withResolvers(),
      Promise.withResolvers(),
    ];
    let taken = 0;
    const client = new WorkspaceServiceClient(async () => await ends[taken++].promise);
    const received: Stats[] = [];
    let next = Promise.withResolvers<void>();
    client.on("stats-updated", (stats) => {
      received.push(stats);
      next.resolve();
    });

    ends[0].resolve(start(async () => await new Promise<Stats>(() => {})));
    await client.connect();
    registry.broadcast("stats-updated", STATS);
    await next.promise;

    let changes = 0;
    client.onChange(["stats-updated"], () => {
      changes += 1;
    });
    const waiting = client.invoke("stats-provider", { command: "get-data" });
    // The end of a process closes its ports.
    serviceEnds[0].close();
    await assert.rejects(waiting);

    next = Promise.withResolvers<void>();
    ends[1].resolve(start(() => STATS));
    await client.connect();
    // An event of the time between is lost, so each copy of the state is out of date.
    assert.equal(changes, 1);
    registry.broadcast("stats-updated", STATS);
    await next.promise;
    assert.deepEqual(received, [STATS, STATS]);
    assert.equal(changes, 2);
  });
});
