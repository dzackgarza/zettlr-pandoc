/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FormattingFailure
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The data of the error that answers a request for the format
 *                  of a document when Flowmark gave none.
 *
 * END HEADER
 */

import type { FlowmarkLintFailureKind } from "@dts/common/flowmark-lint";
import { z } from "zod";

export interface FormattingFailure {
  kind: FlowmarkLintFailureKind;
}

const failure = z.object({
  message: z.string(),
  data: z.object({
    kind: z.enum([
      "flowmark-absent",
      "flowmark-error",
      "flowmark-timeout",
      "flowmark-invalid-output",
    ]),
  }),
});

/** The failure in the error of a response; undefined for another error. */
export function formattingFailureOf(
  error: unknown,
): { kind: FlowmarkLintFailureKind; message: string } | undefined {
  const { success, data } = failure.safeParse(error);
  return success ? { kind: data.data.kind, message: data.message } : undefined;
}
