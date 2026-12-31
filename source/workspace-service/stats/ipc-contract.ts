/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:    Stats Provider IPC Contract
 * CVM-Role:    Types
 * Maintainer:  D. Zack Garza
 * License:     GNU GPL v3
 *
 * Description:     The contract of the statistics, owned here beside its
 *                  handlers.
 *
 * END HEADER
 */

// This is the data exposed publicly
export type Stats = {
  wordCount: Record<string, number>; // All words for the graph
  charCount: Record<string, number>; // All characters for the graph
  pomodoros: Record<string, number>; // All pomodoros ever completed
};

export type StatsProviderIPCContract = {
  "get-data": {
    request: { payload?: undefined };
    response: Stats;
  };
  /** Adds the words and characters that a save wrote to the counts of today. */
  "update-counts": {
    request: { payload: { words: number; chars: number } };
    response: undefined;
  };
  /** Adds one completed pomodoro to the count of today. */
  "increase-pomodoros": {
    request: { payload?: undefined };
    response: undefined;
  };
};
