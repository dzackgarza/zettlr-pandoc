/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        locateOption
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The option of the configuration at a dotted path.
 *
 * END HEADER
 */

import type { ConfigJsonValue } from "./config-validation";

export type ConfigRecord = { [key: string]: ConfigJsonValue };

function isConfigRecord(value: ConfigJsonValue): value is ConfigRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Finds the object that holds the option at a dotted path, and the option's
 * key in that object.
 *
 * @throws {Error} If the configuration has no option at that path.
 */
export function locateOption(
  config: ConfigRecord,
  option: string,
): { holder: ConfigRecord; key: string } {
  const segments = option.split(".");
  const key = segments.pop();
  let holder: ConfigJsonValue = config;
  for (const segment of segments) {
    holder = isConfigRecord(holder) ? holder[segment] : undefined;
  }
  if (key === undefined || !isConfigRecord(holder) || !(key in holder)) {
    throw new Error(`The configuration has no option "${option}".`);
  }
  return { holder, key };
}
