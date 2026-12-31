/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        updateFlowmark
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Maintain the managed Flowmark tool and preserve editable installs.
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
    if (installed?.editable) return { ok: true, source: "editable" };
    const result = await run({
      command: "uv",
      argv: ["tool", "install", "--upgrade", FLOWMARK_SOURCE],
      timeoutMs: 300_000,
    });
    return result.ok ? { ok: true, source: "main" } : result;
  } catch (error) {
    return { ok: false, kind: "flowmark-error", message: String(error) };
  }
}
