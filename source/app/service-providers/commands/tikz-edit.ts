import path from "node:path";
import { trans } from "@common/i18n-main";
import broadcastIpcMessage from "@common/util/broadcast-ipc-message";
import { rawTikzInput } from "@dzack/pandoc-editor/tikz/source-block";
import type { TikzEditEvent, TikzEditOutcome } from "@dzack/pandoc-editor/tikz/types";
import { resolveTikzInput } from "@dzack/tikz-render/tikz-render";
import { app } from "electron";
import { type AppServiceContainer } from "../../app-service-container";
import { canonicalMathJaxMacrosPath } from "../../util/load-mathjax-macros";
import { resolveTikzRenderConfig } from "../../util/resolve-tikz-render-config";
import { TikzEditSessions } from "../../util/tikz-edit-session";
import { createTextFile } from "../fsal/util/write-text-file";
import ZettlrCommand from "./zettlr-command";

export interface TikzEditOpenRequest {
  id: string;
  docPath: string;
  language: "tikz" | "tikzcd";
  source: string;
}

export default class TikzEdit extends ZettlrCommand {
  private readonly sessions = new TikzEditSessions({
    source: (id, source) => {
      broadcastIpcMessage("tikz-edit", { type: "source", id, source } satisfies TikzEditEvent);
    },
    ended: (id, code) => {
      broadcastIpcMessage("tikz-edit", { type: "ended", id, code } satisfies TikzEditEvent);
    },
  });

  constructor(app: AppServiceContainer) {
    super(app);
  }

  close(id: string): void {
    this.sessions.close(id);
  }

  async extract(request: { docPath: string; source: string }): Promise<string | null> {
    if (!path.isAbsolute(request.docPath))
      throw new Error("Save the manuscript before extracting a diagram.");
    const dir = path.dirname(request.docPath);
    const file = await this._app.windows.saveFile(path.join(dir, "diagram.tikz"));
    if (file === undefined) return null;
    if (!/\.(tikz|tikzcd)$/u.test(file)) throw new Error("Choose a .tikz or .tikzcd filename.");
    await createTextFile(file, request.source);
    return path.relative(dir, file).split(path.sep).join("/");
  }

  /** The file that a figure of a document inputs, found as the filter finds it. */
  async inputFile(input: string, docPath: string): Promise<string> {
    const config = await resolveTikzRenderConfig(
      this._app.config.get().tikz,
      app.getPath("home"),
      app.getPath("userData"),
      process.env,
    );
    return await resolveTikzInput(input, docPath, config);
  }

  async open(arg: TikzEditOpenRequest): Promise<TikzEditOutcome> {
    const config = this._app.config.get().tikz;
    const context = {
      editorCommand: config.visualEditorCommand,
      macrosPath: canonicalMathJaxMacrosPath(app.getPath("home")),
      resourcesDirectory: arg.docPath === "" ? "" : path.dirname(arg.docPath),
    };
    const input = rawTikzInput(arg.source);
    if (input !== null && arg.docPath === "") {
      return { outcome: "document-unsaved" };
    }
    const file = input === null ? null : await this.inputFile(input, arg.docPath);
    const outcome =
      file === null
        ? await this.sessions.openSource(arg.id, arg.source, arg.language, context)
        : await this.sessions.openFile(arg.id, file, {
            ...context,
            resourcesDirectory: path.dirname(file),
          });

    if (outcome.outcome === "editor-missing") {
      this._app.windows.showErrorMessage(
        trans("Visual TikZ Editor is not installed"),
        trans(
          "The command %s is not on the PATH of this app. Install Visual TikZ Editor with its installer (just install-desktop).",
          outcome.command,
        ),
      );
    } else if (outcome.outcome === "launch-failed") {
      this._app.windows.showErrorMessage(
        trans("Visual TikZ Editor did not start"),
        trans("The system refused to start the editor: %s", outcome.code),
      );
    }
    return input !== null && outcome.outcome === "opened" ? { outcome: "file-opened" } : outcome;
  }

  async shutdown(): Promise<void> {
    await this.sessions.shutdown();
  }
}
