import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import type { TikzRenderResult } from "@dzack/tikz-render/tikz-render";
import { renderTikz } from "@dzack/tikz-render/tikz-render";
import { app } from "electron";
import { type AppServiceContainer } from "../../app-service-container";
import { resolveTikzRenderConfig } from "../../util/resolve-tikz-render-config";
import ZettlrCommand from "./zettlr-command";

export default class TikzRender extends ZettlrCommand {
  constructor(app: AppServiceContainer) {
    super(app);
  }

  async run(evt: string, arg: TikzRenderRequest): Promise<TikzRenderResult> {
    const config = this._app.config.get().tikz;

    return await renderTikz(
      arg,
      resolveTikzRenderConfig(
        config.dataDir,
        config.figuresDir,
        app.getPath("home"),
        app.getPath("userData"),
        process.env,
      ),
      "preview",
    );
  }
}
