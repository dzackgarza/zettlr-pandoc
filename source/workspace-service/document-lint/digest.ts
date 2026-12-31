/** The digest of a JSON value, as the inputs of a lint result are recorded. */

import { createHash } from "node:crypto";

export function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
