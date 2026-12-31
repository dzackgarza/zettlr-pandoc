export interface TikzRenderRequest {
  source: string;
  kind: "raw" | "fence";
  language: "tikz" | "tikzcd";
  docPath: string;
  /** The TeX definitions of the document that the figure uses. */
  definitions?: string;
  cachePolicy?: "use" | "refresh";
}

export interface TikzCompileError {
  line: number;
  message: string;
  sourceLine: string;
}

export type TikzRenderResult =
  | {
      ok: true;
      html: string;
      svg: string;
      texFontSizePt: number;
    }
  | { ok: false; kind: "missing-tools"; missing: string[] }
  | {
      ok: false;
      kind: "toolchain-probe-failed";
      tool: string;
      cause: string;
      code?: string;
    }
  | { ok: false; kind: "compile-error"; errors: TikzCompileError[]; log: string }
  | { ok: false; kind: "pandoc-error"; log: string }
  | { ok: false; kind: "render-terminated"; signal: string; log: string }
  | { ok: false; kind: "render-timeout"; timeoutMs: number; log: string };

export type TikzEditOpenOutcome =
  | { outcome: "opened"; id: string }
  | { outcome: "editor-missing"; command: string }
  | { outcome: "launch-failed"; code: string };

export type TikzEditOutcome =
  TikzEditOpenOutcome | { outcome: "file-opened" } | { outcome: "document-unsaved" };

export type TikzEditEvent =
  | { type: "source"; id: string; source: string }
  | { type: "ended"; id: string; code: number | null };
