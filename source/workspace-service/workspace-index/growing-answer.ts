/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Answers while the workspace is read
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A question about all files of the open paths, such as which
 *                  definitions match a typed text, can come while the index
 *                  still reads them. The sender then gets what is found so
 *                  far, and a new answer for each batch of files that changes
 *                  it. Visual Studio Code adds the results of a search in the
 *                  same way. Only the last answer, which has every file, can
 *                  say that there is nothing.
 *
 *                  A batch costs what its own files cost: an index of a large
 *                  workspace has hundreds of them.
 *
 *                  A question about names alone has its answer long before the
 *                  files are read: the walk of the folders finds the names, and
 *                  reading takes many times as long (`byName`).
 *
 * END HEADER
 */

import type { RequestContext } from "../service-registry";
import type { WorkspaceIndex } from ".";

export interface GrowingAnswer<T> {
  /** The answer from the files that are read. */
  whole: () => T;
  /** `answer` with the files at `paths`, which were read after it; undefined for no change. */
  extended: (answer: T, paths: ReadonlySet<string>) => T | undefined;
  /** Whether a file counts as soon as its name is known, before it is read. */
  byName?: boolean;
}

export async function answerAsRead<T>(
  index: Pick<WorkspaceIndex, "isReading" | "whileReading">,
  { whole, extended, byName = false }: GrowingAnswer<T>,
  { signal, sendProgress }: RequestContext<T>,
): Promise<T> {
  if (index.isReading()) {
    let answer = whole();
    sendProgress(answer);
    const extend = (paths: readonly string[]): void => {
      const next = extended(answer, new Set(paths));
      if (next !== undefined) {
        answer = next;
        sendProgress(answer);
      }
    };
    await index.whileReading(
      (events) => {
        extend(events.map((event) => ("path" in event ? event.path : event.descriptor.path)));
      },
      signal,
      byName ? extend : undefined,
    );
  }
  return whole();
}
