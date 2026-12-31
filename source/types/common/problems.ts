export type ProblemScope = "workspace" | "all";
export type ProblemSeverity = "error" | "warning" | "info" | "hint";

export interface ProblemFinding {
  severity: ProblemSeverity;
  rule: string;
  source: string;
  message: string;
  line: number;
  column: number;
  from: number;
  to: number;
  fix: { title: string; replacement: string } | null;
}

export interface ProblemDocument {
  path: string;
  name: string;
  state: "current" | "stale";
  sourceHash: string;
  diagnostics: ProblemFinding[];
  counts: Record<ProblemSeverity, number>;
}

/** What the Problems view shows of one document of the workspace. */
export interface ProblemRow {
  path: string;
  name: string;
  /** The last result; null while the document has none. */
  document: ProblemDocument | null;
  /** Why the present text has no result; null when no run failed. */
  cause: string | null;
}

export interface ApplyProblemFixRequest {
  documentPath: string;
  sourceHash: string;
  from: number;
  to: number;
  replacement: string;
}
