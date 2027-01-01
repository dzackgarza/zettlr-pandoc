import { deepStrictEqual, rejects, strictEqual } from "node:assert";
import { PROCESS_PRIORITY, ProcessQueue } from "source/workspace-service/process-queue";

interface Held {
  release: () => void;
  run: (turn: { signal: AbortSignal }) => Promise<string>;
}

/** A task that runs until the test releases it, also after its abort. */
function held(name: string, started: string[]): Held {
  const { promise, resolve } = Promise.withResolvers<void>();
  return {
    release: resolve,
    run: async ({ signal }) => {
      started.push(name);
      await promise;
      signal.throwIfAborted();
      return name;
    },
  };
}

const none = (): AbortSignal => new AbortController().signal;

describe("the process queue of the workspace service", () => {
  it("runs what the author asks for while the workspace has all of its places", async () => {
    const queue = new ProcessQueue({ author: 1, workspace: 1 });
    const started: string[] = [];
    const first = held("running", started);
    const { workspace, visible, explicit } = PROCESS_PRIORITY;
    const running = queue.enqueue(first.run, { priority: workspace, signal: none() });
    const [a, b] = ["a", "b"].map((name) =>
      queue.enqueue(async () => started.push(name), { priority: workspace, signal: none() }),
    );
    const asked = held("asked", started);
    const answer = queue.enqueue(asked.run, { priority: visible, signal: none() });
    await new Promise(setImmediate);
    deepStrictEqual(started, ["running", "asked"]);
    const later = queue.enqueue(async () => started.push("later"), {
      priority: visible,
      signal: none(),
    });
    b.setPriority(explicit); // The author asks for it too.
    asked.release();
    await Promise.all([answer.result, b.result, later.result]);
    deepStrictEqual(started, ["running", "asked", "b", "later"]);
    first.release();
    await Promise.all([running.result, a.result]);
    deepStrictEqual(started, ["running", "asked", "b", "later", "a"]);
    a.setPriority(explicit); // It ended, so nothing moves.
  });

  it("starts nothing for the workspace while the author waits for something", async () => {
    const queue = new ProcessQueue({ author: 1, workspace: 2 });
    const started: string[] = [];
    const { workspace, visible } = PROCESS_PRIORITY;
    const figures = ["figure", "next figure"].map((name) => held(name, started));
    const answers = figures.map(({ run }) =>
      queue.enqueue(run, { priority: visible, signal: none() }),
    );
    const note = queue.enqueue(async () => started.push("note"), {
      priority: workspace,
      signal: none(),
    });
    await new Promise(setImmediate);
    deepStrictEqual(started, ["figure"]);
    figures[0].release();
    await answers[0].result;
    await new Promise(setImmediate);
    deepStrictEqual(started, ["figure", "next figure"]);
    figures[1].release();
    await note.result;
    deepStrictEqual(started, ["figure", "next figure", "note"]);
  });

  it("never starts a task that was aborted while it waited", async () => {
    const queue = new ProcessQueue({ author: 1, workspace: 1 });
    const started: string[] = [];
    const first = held("running", started);
    const running = queue.enqueue(first.run, { priority: 0, signal: none() });
    const edit = new AbortController();
    const outdated = queue.enqueue(async () => started.push("outdated"), {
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
    const queue = new ProcessQueue({ author: 1, workspace: 1 });
    const started: string[] = [];
    const first = held("aborted", started);
    const edit = new AbortController();
    const aborted = queue.enqueue(first.run, { priority: 0, signal: edit.signal });
    const next = queue.enqueue(async () => started.push("next"), {
      priority: 0,
      signal: none(),
    });
    await Promise.resolve();
    edit.abort(new Error("The text changed"));
    await new Promise(setImmediate);
    deepStrictEqual(started, ["aborted"]);
    strictEqual(queue.workspace.pending, 1);
    first.release();
    await rejects(aborted.result, /The text changed/);
    await next.result;
    deepStrictEqual(started, ["aborted", "next"]);
  });
});
