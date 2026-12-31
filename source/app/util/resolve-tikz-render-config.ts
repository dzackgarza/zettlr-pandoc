import {
  resolveTikzDataDir,
  resolveTikzTemplatePath,
  type TikzRenderConfig,
} from "@dzack/tikz-render/tikz-render";
import type { ConfigOptions } from "@providers/config/get-config-template";
import path from "path";
import { resolveCentralFiguresDirectory } from "./central-figures-store";

/**
 * The time that the app gives one TikZ render. A figure of a document
 * compiles in seconds; a render that takes this long has a TeX loop that does
 * not end.
 */
const TIKZ_RENDER_TIMEOUT_MS = 30_000;

export async function resolveTikzRenderConfig(
  settings: Pick<ConfigOptions["tikz"], "dataDir" | "figuresDir">,
  homeDirectory: string,
  userDataDirectory: string,
  env: NodeJS.ProcessEnv,
): Promise<TikzRenderConfig> {
  return {
    tikzAssetDir: await resolveTikzDataDir(settings.dataDir, homeDirectory),
    templatePath: await resolveTikzTemplatePath(homeDirectory),
    figuresSourceDir: resolveCentralFiguresDirectory(settings.figuresDir, homeDirectory, env),
    cacheDir: path.join(userDataDirectory, "tikz-cache"),
    timeoutMs: TIKZ_RENDER_TIMEOUT_MS,
    env,
  };
}
