import { deepStrictEqual, rejects, strictEqual } from "node:assert";
import PQueue from "p-queue";
import { enqueueProcess, PROCESS_PRIORITY } from "source/workspace-service/process-queue";

interface Held {
  release: () => void;
  run: (signal: AbortSignal) => Promise<string>;
}

/** A task that runs until the test releases it, also after its abort. */
function held(name: string, started: string[]): Held {
  const { promise, resolve } = Promise.withResolvers<void>();
  return {
    release: resolve,
    run: async (signal) => {
      started.push(name);
      await promise;
      signal.throwIfAborted();
      return name;
    },
  };
}

const none = (): AbortSignal => new AbortController().signal;

describe("the process queue of the workspace service", () => {
  it("runs a request of the author before the tasks that waited longer", async () => {
    const queue = new PQueue({ concurrency: 1 });
    const started: string[] = [];
    const first = held("running", started);
    const running = enqueueProcess(queue, first.run, { priority: 0, signal: none() });
    const waiting = ["a", "b"].map((name) =>
      enqueueProcess(queue, async () => started.push(name), {
        priority: PROCESS_PRIORITY.workspace,
        signal: none(),
      }),
    );
    const asked = enqueueProcess(queue, async () => started.push("asked"), {
      priority: PROCESS_PRIORITY.explicit,
      signal: none(),
    });
    waiting[1].setPriority(PROCESS_PRIORITY.edited);
    first.release();
    await Promise.all([running.result, asked.result, ...waiting.map((task) => task.result)]);
    deepStrictEqual(started, ["running", "asked", "b", "a"]);
    waiting[0].setPriority(PROCESS_PRIORITY.explicit); // It ended, so nothing moves.
  });

  it("never starts a task that was aborted while it waited", async () => {
    const queue = new PQueue({ concurrency: 1 });
    const started: string[] = [];
    const first = held("running", started);
    const running = enqueueProcess(queue, first.run, { priority: 0, signal: none() });
    const edit = new AbortController();
    const outdated = enqueueProcess(queue, async () => started.push("outdated"), {
      priority: 0,
      signal: edit.signal,
    });
    edit.abort(new Error("The text changed"));
    await rejects(outdated.result, /The text changed/);
    outdated.setPriority(PROCESS_PRIORITY.explicit);
    first.release();
    await running.result;
    deepStrictEqual(started, ["running"]);
  });

  it("gives the place of an aborted program away when the program ended", async () => {
    const queue = new PQueue({ concurrency: 1 });
    const started: string[] = [];
    const first = held("aborted", started);
    const edit = new AbortController();
    const aborted = enqueueProcess(queue, first.run, { priority: 0, signal: edit.signal });
    const next = enqueueProcess(queue, async () => started.push("next"), {
      priority: 0,
      signal: none(),
    });
    await Promise.resolve();
    edit.abort(new Error("The text changed"));
    await new Promise(setImmediate);
    deepStrictEqual(started, ["aborted"]);
    strictEqual(queue.pending, 1);
    first.release();
    await rejects(aborted.result, /The text changed/);
    await next.result;
    deepStrictEqual(started, ["aborted", "next"]);
  });
});
