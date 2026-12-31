import { sendIPCMessage } from "@common/util/broadcast-ipc-message";
import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import type { InputLookup, TikzRenderResult } from "@dzack/tikz-render/tikz-render";
import { renderTikz } from "@dzack/tikz-render/tikz-render";
import { app, type WebContents } from "electron";
import { type AppServiceContainer } from "../../app-service-container";
import { resolveTikzRenderConfig } from "../../util/resolve-tikz-render-config";
import { TikzInputWatches } from "../../util/tikz-input-watches";
import ZettlrCommand from "./zettlr-command";

export type PreviewRequest = TikzRenderRequest & { previewId?: string };

interface Preview {
  stop?: () => void;
}

export default class TikzRender extends ZettlrCommand {
  private readonly inputs = new TikzInputWatches((error) =>
    this._app.log.error(error.message, error),
  );
  private readonly previews = new Map<WebContents, Map<string, Preview>>();
  constructor(app: AppServiceContainer) {
    super(app);
  }

  private forWindow(sender: WebContents): Map<string, Preview> {
    const existing = this.previews.get(sender);
    if (existing !== undefined) return existing;
    const previews = new Map<string, Preview>();
    this.previews.set(sender, previews);
    const clear = () => {
      for (const preview of previews.values()) preview.stop?.();
      previews.clear();
    };
    sender.on("did-navigate", clear);
    sender.on("render-process-gone", clear);
    sender.once("destroyed", () => {
      clear();
      this.previews.delete(sender);
    });
    return previews;
  }

  close(sender: WebContents | undefined, id: string): void {
    if (sender === undefined) return;
    const previews = this.previews.get(sender);
    previews?.get(id)?.stop?.();
    previews?.delete(id);
  }

  async shutdown(): Promise<void> {
    for (const previews of this.previews.values()) {
      for (const preview of previews.values()) preview.stop?.();
      previews.clear();
    }
    this.previews.clear();
  }

  private observe(sender: WebContents, id: string): (lookups: readonly InputLookup[]) => void {
    const previews = this.forWindow(sender);
    this.close(sender, id);
    const preview: Preview = {};
    previews.set(id, preview);
    return (lookups) => {
      // The widget may have closed or started a new render during compilation.
      if (previews.get(id) !== preview) return;
      preview.stop = this.inputs.observe(lookups, () => {
        previews.delete(id);
        sendIPCMessage(sender, "tikz-input-changed", id);
      });
    };
  }

  async run(sender: WebContents | undefined, arg: PreviewRequest): Promise<TikzRenderResult> {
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
      sender !== undefined && arg.previewId !== undefined
        ? this.observe(sender, arg.previewId)
        : undefined,
    );
  }
}
