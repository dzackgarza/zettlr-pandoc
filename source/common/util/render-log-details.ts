/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        renderLogDetails
 * CVM-Role:        Utility Function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     The text of what a caller attaches to an entry of the
 *                  log.
 *
 * END HEADER
 */

import { inspect } from "util";

/**
 * The text of the details of one entry. Node's `util.inspect` writes each
 * value: an Error with its stack and its cause, a cycle as `[Circular]`, a
 * bigint, a function, a symbol. A string is its own text.
 *
 * @param   {unknown}  details  What the caller attached
 *
 * @return  {string|null}       The text, or null for no details
 */
export function renderLogDetails(details: unknown): string | null {
  if (details === null || details === undefined || details === "") {
    return null;
  }
  if (typeof details === "string") {
    return details;
  }
  return inspect(details, { depth: 6 });
}
