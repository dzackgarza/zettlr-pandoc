/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        updateFlowmark
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Maintain the Flowmark tool. An editable installation stays
 *                  on its checkout: uv only brings the commands and the
 *                  dependencies of the tool up to date with that checkout.
 *
 * END HEADER
 */

import {
  type FlowmarkProcessResult,
  flowmarkToolPython,
  readFlowmarkInstallation,
  runFlowmarkProcess,
} from "./flowmark-runtime";

// `just install-flowmark` installs the same source for CI and the test lanes.
const FLOWMARK_SOURCE = "flowmark @ git+https://github.com/dzackgarza/pandoc-flowmark@main";

type UpdateResult =
  { ok: true; source: "editable" | "main" } | Extract<FlowmarkProcessResult, { ok: false }>;

export async function updateFlowmark(
  run = runFlowmarkProcess,
  locate = flowmarkToolPython,
): Promise<UpdateResult> {
  try {
    const installed = await readFlowmarkInstallation(await locate(), run);
    const editable = installed?.editable === true;
    const result = await run({
      command: "uv",
      argv: editable
        ? ["tool", "upgrade", "flowmark"]
        : ["tool", "install", "--upgrade", FLOWMARK_SOURCE],
      timeoutMs: 300_000,
    });
    return result.ok ? { ok: true, source: editable ? "editable" : "main" } : result;
  } catch (error) {
    return { ok: false, kind: "flowmark-error", message: String(error) };
  }
}
