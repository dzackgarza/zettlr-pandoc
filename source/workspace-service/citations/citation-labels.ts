/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        CitationLabels
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The alphabetic labels of cited works, as the PDF prints
 *                  them. LaTeX and biber make them, and
 *                  `filters/citation-labels.lua` of ~/.pandoc gives them to
 *                  Pandoc. An export runs that filter, and so does this class
 *                  for the editor. The app has no rule for a label.
 *
 * END HEADER
 */

import { requireSuccess, runProcess } from "@dzack/external-process/run-process";
import { LRUCache } from "lru-cache";
import path from "path";
import { z } from "zod";
import { PROCESS_PRIORITY, type ProcessQueue } from "../process-queue";

/** The label of each work by its key. It is empty where LaTeX gave none. */
export type WorkLabels = ReadonlyMap<string, string>;

/** The works that one document cites, and where they are. */
export interface CitedWorks {
  style: string;
  libraries: string[];
  works: string[];
}

interface LabelRun {
  labels?: WorkLabels;
  ended: Promise<WorkLabels>;
  stop: AbortController;
}

const printedWorks = z.array(z.object({ id: z.string(), "citation-label": z.string().optional() }));

export class CitationLabels {
  private runs = new LRUCache<string, LabelRun>({ max: 256 });
  private readonly endListeners: Array<() => void> = [];

  /**
   * @param  home    The home directory of the author, which has `.pandoc`
   * @param  onFail  Gets the cause when LaTeX gave no labels, and undefined when it did
   */
  constructor(
    private readonly processes: ProcessQueue,
    private readonly home: string,
    private readonly onFail: (cause: string | undefined) => void,
  ) {}

  /** The filter, and the folder of the LaTeX styles from which it takes the options. */
  get filter(): string {
    return path.join(this.home, ".pandoc", "filters", "citation-labels.lua");
  }

  get styles(): string {
    return path.join(this.home, ".pandoc", "styles");
  }

  /** A library or a style changed: LaTeX decides each label again. */
  clear(): void {
    this.runs = new LRUCache({ max: 256 });
  }

  /** Runs the listener when a run ended, so `known` can have another answer. */
  onEnd(listener: () => void): void {
    this.endListeners.push(listener);
  }

  /** The labels, or undefined while LaTeX makes them. */
  known(cited: CitedWorks): WorkLabels | undefined {
    return this.run(cited).labels;
  }

  async of(cited: CitedWorks): Promise<WorkLabels> {
    const { ended, stop } = this.run(cited);
    try {
      return await ended;
    } catch (failure) {
      if (stop.signal.aborted) {
        return await this.of(cited);
      }
      throw failure;
    }
  }

  /** Stops the run for these works: the document cites others now. */
  drop(cited: CitedWorks): void {
    const run = this.runs.get(JSON.stringify(cited));
    if (run !== undefined && run.labels === undefined) {
      run.stop.abort();
    }
  }

  private run(cited: CitedWorks): LabelRun {
    const { runs } = this;
    const id = JSON.stringify(cited);
    const before = runs.get(id);
    if (before !== undefined) {
      return before;
    }
    if (cited.works.length === 0) {
      const labels: WorkLabels = new Map();
      return { labels, ended: Promise.resolve(labels), stop: new AbortController() };
    }
    const stop = new AbortController();
    const ended = this.print(cited, stop.signal).catch((failure: Error) => {
      if (stop.signal.aborted) {
        runs.delete(id);
        throw failure;
      }
      this.onFail(failure.message);
      return new Map(cited.works.map((work) => [work, ""]));
    });
    const run: LabelRun = { ended, stop };
    runs.set(id, run);
    const tell = (): void => {
      for (const listener of this.endListeners) {
        listener();
      }
    };
    ended.then((labels) => {
      run.labels = labels;
      tell();
    }, tell);
    return run;
  }

  private async print(
    { style, libraries, works }: CitedWorks,
    signal: AbortSignal,
  ): Promise<WorkLabels> {
    const { result } = this.processes.enqueue(
      async (turn) =>
        await runProcess({
          command: "pandoc",
          args: [
            "--from=markdown",
            "--to=csljson",
            `--csl=${style}`,
            ...libraries.map((library) => `--bibliography=${library}`),
            `--lua-filter=${this.filter}`,
          ],
          env: process.env,
          input: works.map((work) => `[@{${work}}]`).join("\n\n"),
          timeLimitMs: "none",
          waitForGroup: false,
          ...turn,
        }),
      { priority: PROCESS_PRIORITY.edited, signal },
    );
    const outcome = await result;
    const printed = printedWorks.parse(JSON.parse(requireSuccess("pandoc", outcome)));
    const missed = printed.some((work) => work["citation-label"] === undefined);
    this.onFail(missed && "stderr" in outcome ? outcome.stderr.trim() : undefined);
    return new Map(printed.map((work) => [work.id, work["citation-label"] ?? ""]));
  }
}
