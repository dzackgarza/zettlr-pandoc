/**
 * Bundles a page of the editor for a probe in a browser window, with the worker
 * that typesets its equations beside it. The app gets both from webpack, which
 * also writes the address of a worker relative to the page.
 */

import { execFile } from "child_process";
import path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

const WORKER = "typeset.worker.ts";

export async function bundleForBrowser(
  entry: string,
  outputFile: string,
  options: readonly string[] = [],
): Promise<void> {
  const root = process.cwd();
  const bundle = async (from: string, to: string): Promise<void> => {
    await execFileAsync(path.join(root, "node_modules/.bin/esbuild"), [
      path.join(root, from),
      "--bundle",
      "--platform=browser",
      "--format=iife",
      "--define:import.meta.url=document.baseURI",
      ...options,
      `--tsconfig=${path.join(root, "tsconfig.json")}`,
      `--outfile=${to}`,
    ]);
  };
  await Promise.all([
    bundle(entry, outputFile),
    bundle(`source/common/util/${WORKER}`, path.join(path.dirname(outputFile), WORKER)),
  ]);
}
