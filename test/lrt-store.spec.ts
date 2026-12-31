/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The list of long running tasks in a window
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     A window asks the main process for the running tasks once
 *                  and follows the broadcasts from then on. The answer and
 *                  the broadcasts take different ways to the window, so a
 *                  broadcast that is newer than the answer can come first,
 *                  and one that is older can come after it.
 *
 * END HEADER
 */

// Must be the first local import: it installs window.ipc before the store
// reads it at its module top level.
import "./document-collaboration-ipc-double";
import { strict as assert } from "assert";
import { createPinia, setActivePinia } from "pinia";
import type { LRT_JSON } from "source/app/service-providers/long-running-tasks/task";
import { TaskStatus, useLRTStore } from "source/pinia/lrt-store";
import { documentCollaborationIpcDouble } from "./document-collaboration-ipc-double";

function task(id: string, info?: string): LRT_JSON {
  return {
    id,
    status: TaskStatus.ongoing,
    startTime: "2026-12-31T00:00:00.000Z",
    title: id,
    info,
    abortable: false,
    interactable: false,
  };
}

function broadcast(command: string, payload: unknown): void {
  documentCollaborationIpcDouble.emit("lrt-provider", { command, payload });
}

describe("the tasks of a window", function () {
  let answer: (tasks: LRT_JSON[]) => void;

  beforeEach(function () {
    documentCollaborationIpcDouble.reset();
    const { promise, resolve } = Promise.withResolvers<LRT_JSON[]>();
    answer = resolve;
    documentCollaborationIpcDouble.setInvokeResponder(async () => await promise);
    setActivePinia(createPinia());
  });

  it("does not list a task that went away before the first answer came", async function () {
    const store = useLRTStore();
    broadcast("delete-task", { id: "short" });
    answer([task("short"), task("long")]);
    await new Promise((resolve) => setTimeout(resolve));
    assert.deepEqual(
      store.tasks.map(({ id }) => id),
      ["long"],
    );
  });

  it("keeps the newer state that a broadcast gave before the first answer", async function () {
    const store = useLRTStore();
    broadcast("new-task", { task: task("late") });
    broadcast("update-task", { task: task("late", "2 of 3") });
    answer([task("early"), task("late", "1 of 3")]);
    await new Promise((resolve) => setTimeout(resolve));
    assert.deepEqual(
      store.tasks.map(({ id, info }) => [id, info]),
      [
        ["early", undefined],
        ["late", "2 of 3"],
      ],
    );
  });

  it("lists a task once whose start is told after the first answer had it", async function () {
    const store = useLRTStore();
    answer([task("lint", "1 of 3")]);
    await new Promise((resolve) => setTimeout(resolve));
    broadcast("new-task", { task: task("lint") });
    assert.deepEqual(
      store.tasks.map(({ id }) => id),
      ["lint"],
    );
    broadcast("delete-task", { id: "lint" });
    assert.deepEqual(store.tasks, []);
  });
});
