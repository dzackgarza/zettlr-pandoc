/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        useStatisticsStore
 * CVM-Role:        Model
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This model manages the app statistics
 *
 * END HEADER
 */

import { workspaceService } from "@common/modules/workspace-service";
import { reportError } from "@common/util/error-reporting";
import { DateTime } from "luxon";
import { defineStore } from "pinia";
import { avgAny30Days, last30EntriesByDate, sumAny30Days } from "source/common/util/stats";
import type { Stats } from "source/workspace-service/stats/ipc-contract";
import { computed, ref } from "vue";

/**
 * Generates the past 30 days as ISO dates in the form YYYY-MM-DD
 *
 * @return  {string[]}  The date strings
 */
function generateLast30ISODates(): string[] {
  const dates: string[] = [];

  let currentDate = DateTime.now();

  while (dates.length < 30) {
    dates.push(currentDate.toISODate());
    currentDate = currentDate.minus({ days: 1 });
  }

  return dates;
}

/**
 * Takes a record of date->count assignments, and aligns them to a total of last
 * 30 days, filling dates that do not exist in `record` with zeros. This
 * function is guaranteed to return an array of length 30.
 *
 * @param   {Array<[string, number]>}  record  The record to align
 *
 * @return  {Array<[string, number]>}          The aligned numbers
 */
function alignToLast30CalendarDays(record: Array<[string, number]>): Array<[string, number]> {
  const last30Days = generateLast30ISODates();

  const data: Array<[string, number]> = [];
  for (const iso of last30Days) {
    // The count of a day is the sum of its records; a day without a record sums to zero.
    const count = record
      .filter(([date]) => date === iso)
      .reduce((sum, [, dayCount]) => sum + dayCount, 0);
    data.push([iso, count]);
  }

  // NOTE: At this point, data is still reversed (latest first), but we want to
  // return earliest first.
  data.reverse();
  return data;
}

export const useStatisticsStore = defineStore("statistics", () => {
  const stats = ref<Stats>({
    wordCount: {},
    charCount: {},
    pomodoros: {},
  });

  const avg30DaysWords = computed(() => avgAny30Days(stats.value.wordCount));
  const avg30DaysChars = computed(() => avgAny30Days(stats.value.charCount));
  const sum30DaysWords = computed(() => sumAny30Days(stats.value.wordCount));
  const sum30DaysChars = computed(() => sumAny30Days(stats.value.charCount));

  const todayWords = computed(() => {
    if (last30EntriesByDate(stats.value.wordCount).length === 0) {
      return 0;
    }

    return last30EntriesByDate(stats.value.wordCount)[0][1];
  });

  const todayChars = computed(() => {
    if (last30EntriesByDate(stats.value.charCount).length === 0) {
      return 0;
    }

    return last30EntriesByDate(stats.value.charCount)[0][1];
  });

  const wordsLast30CalendarDays = computed(() => {
    return alignToLast30CalendarDays(last30EntriesByDate(stats.value.wordCount));
  });

  const charsLast30CalendarDays = computed(() => {
    return alignToLast30CalendarDays(last30EntriesByDate(stats.value.charCount));
  });

  // Initial update
  function readStatistics(): void {
    workspaceService
      .invoke("stats-provider", { command: "get-data" })
      .then((data) => {
        stats.value = data;
      })
      .catch((err) => reportError(err));
  }
  readStatistics();
  workspaceService.onReconnect(readStatistics);

  // Listen to subsequent updates
  workspaceService.on("stats-updated", (data) => {
    stats.value = data;
  });

  return {
    stats,
    avg30DaysChars,
    avg30DaysWords,
    sum30DaysChars,
    sum30DaysWords,
    wordsLast30CalendarDays,
    charsLast30CalendarDays,
    todayWords,
    todayChars,
  };
});
