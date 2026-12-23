import {
  renderTikz,
  type TikzRenderRequest,
  type TikzRenderResult,
} from "@dzack/tikz-render/tikz-render";
import { app } from "electron";
import { type AppServiceContainer } from "../../app-service-container";
import { resolveTikzRenderConfig } from "../../util/resolve-tikz-render-config";
import { tikzInputFile } from "../../util/tikz-input-file";
import ZettlrCommand from "./zettlr-command";

export default class TikzRender extends ZettlrCommand {
  constructor(app: AppServiceContainer) {
    super(app);
  }

  async run(evt: string, arg: TikzRenderRequest): Promise<TikzRenderResult> {
    const config = this._app.config.get().tikz;

    return await renderTikz(
      { ...arg, inputFile: tikzInputFile(arg.source, arg.docPath) },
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
