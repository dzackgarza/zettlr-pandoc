/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FlowmarkFailure
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Why Flowmark gave no answer: it is not installed, it refused
 *                  the document or stopped, or its time was over.
 *
 * END HEADER
 */

import type { FlowmarkLintFailureKind } from "@dts/common/flowmark-lint";

export class FlowmarkFailure extends Error {
  constructor(
    readonly kind: FlowmarkLintFailureKind,
    message: string,
    /**
     * Whether the program itself ended, or did not start. Such a failure says
     * nothing of the document that was asked about.
     */
    readonly ofProgram = false,
  ) {
    super(message);
  }
}
