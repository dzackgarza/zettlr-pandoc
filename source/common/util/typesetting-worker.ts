/**
 * The window's side of `typeset.worker.ts`.
 */

import type { MathJaxMacros } from "./mathjax-typesetter";
import type {
  TypesetAnswer,
  TypesetEquation,
  TypesetMessage,
  TypesetUrgency,
} from "./typeset-protocol";

interface Request {
  id: number;
  urgency: TypesetUrgency;
  /** Those who wait for the equation. */
  done: Set<() => void>;
}

export class TypesettingWorker {
  private readonly worker: Worker;
  private readonly requests = new Map<string, Request>();
  private readonly keys = new Map<number, string>();
  private lastId = 0;
  private ended = false;

  /** `keep` gets the HTML of each equation that the worker typeset. */
  constructor(
    macros: MathJaxMacros,
    fontURL: string,
    private readonly keep: (key: string, html: string) => void,
  ) {
    this.worker = new Worker(new URL("./typeset.worker.ts", import.meta.url));
    this.worker.addEventListener("message", ({ data }: MessageEvent<TypesetAnswer>) => {
      this.answered(data);
    });
    // The window typesets what a worker that ended had not done.
    this.worker.addEventListener("error", (event) => {
      this.ended = true;
      for (const id of [...this.keys.keys()]) {
        this.answered({ id, html: null });
      }
      reportError(new Error(`The typesetting worker ended: ${event.message}`));
    });
    this.send({ kind: "start", macros, fontURL });
  }

  /**
   * Typesets an equation, and calls `done` in a later turn. `key` names the
   * equation. Returns a function that says that nobody waits any more.
   */
  typeset(
    key: string,
    equation: TypesetEquation,
    urgency: TypesetUrgency,
    done: () => void,
  ): () => void {
    if (this.ended) {
      setTimeout(done);
      return () => {};
    }
    let request = this.requests.get(key);
    const raised = request?.urgency === "ahead" && urgency === "page";
    if (request === undefined) {
      request = { id: ++this.lastId, urgency, done: new Set() };
      this.requests.set(key, request);
      this.keys.set(request.id, key);
    }
    if (raised || request.done.size === 0) {
      request.urgency = urgency;
      this.send({ kind: "typeset", id: request.id, urgency, equation });
    }
    const { done: waiting, id } = request;
    waiting.add(done);
    return () => {
      if (waiting.delete(done) && waiting.size === 0) {
        this.requests.delete(key);
        this.keys.delete(id);
        this.send({ kind: "drop", id });
      }
    };
  }

  private answered({ id, html }: TypesetAnswer): void {
    const key = this.keys.get(id);
    const request = key === undefined ? undefined : this.requests.get(key);
    // Dropped while the worker typeset it.
    if (key === undefined || request === undefined) {
      return;
    }
    this.keys.delete(id);
    this.requests.delete(key);
    if (html !== null) {
      this.keep(key, html);
    }
    const waiting = [...request.done];
    request.done.clear();
    for (const done of waiting) {
      done();
    }
  }

  private send(message: TypesetMessage): void {
    this.worker.postMessage(message);
  }
}
