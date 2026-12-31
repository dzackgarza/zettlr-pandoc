/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        problemList
 * CVM-Role:        Utility function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The rows of the Problems view: one flat list with the
 *                  title of each group before its rows. The view draws the
 *                  rows in its visible part only, as the Problems panel of
 *                  Visual Studio Code does, because a long document can have
 *                  tens of thousands of findings.
 *
 * END HEADER
 */

import type {
  ProblemDocument,
  ProblemFinding,
  ProblemRow,
  ProblemSeverity,
} from "@dts/common/problems";

/** With more documents than this, each group of findings is closed at first. */
const OPEN_DOCUMENTS = 30;

const WEIGHT: Record<ProblemSeverity, number> = {
  info: 0,
  warning: 1,
  error: 2,
};

export type ProblemListRow = { key: string } & (
  | {
      kind: "group";
      group: "findings" | "failed" | "pending";
      title: string;
      detail: string;
      open: boolean;
    }
  | {
      kind: "finding";
      group: string;
      document: ProblemDocument;
      finding: ProblemFinding;
    }
  | { kind: "retry" }
  | { kind: "failed"; document: ProblemRow }
  | { kind: "pending"; document: ProblemRow }
);

export interface ProblemListSource {
  documents: ProblemDocument[];
  /** The documents whose present text has no result, each with the cause. */
  failed: ProblemRow[];
  /** The documents that wait for their first result. */
  pending: ProblemRow[];
  grouping: "document" | "rule";
  minimumSeverity: ProblemSeverity;
  /** The groups that the author opened or closed, by the key of their row. */
  toggled: ReadonlySet<string>;
}

interface FindingGroup {
  key: string;
  title: string;
  detail: string;
  findings: { document: ProblemDocument; finding: ProblemFinding }[];
}

function byDocument(
  documents: ProblemDocument[],
  isShown: (finding: ProblemFinding) => boolean,
): FindingGroup[] {
  return documents.map((document) => {
    const { error, warning, info } = document.counts;
    const stale = document.state === "stale" ? " · Stale" : "";
    return {
      key: `document:${document.path}`,
      title: document.name,
      detail: `${error} errors · ${warning} warnings · ${info} info${stale}`,
      findings: document.diagnostics.filter(isShown).map((finding) => ({ document, finding })),
    };
  });
}

function byRule(
  documents: ProblemDocument[],
  isShown: (finding: ProblemFinding) => boolean,
): FindingGroup[] {
  const groups = new Map<string, FindingGroup["findings"]>();
  for (const document of documents) {
    for (const finding of document.diagnostics.filter(isShown)) {
      const findings = groups.get(finding.rule) ?? [];
      findings.push({ document, finding });
      groups.set(finding.rule, findings);
    }
  }
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([rule, findings]) => ({
      key: `rule:${rule}`,
      title: rule,
      detail: String(findings.length),
      findings,
    }));
}

export function problemList(source: ProblemListSource): ProblemListRow[] {
  const { documents, failed, pending, grouping, minimumSeverity, toggled } = source;
  const isShown = ({ severity }: ProblemFinding): boolean =>
    WEIGHT[severity] >= WEIGHT[minimumSeverity];
  const groups = (grouping === "document" ? byDocument : byRule)(documents, isShown).filter(
    ({ findings }) => findings.length > 0,
  );
  const openAtFirst = grouping === "rule" || groups.length <= OPEN_DOCUMENTS;

  const list: ProblemListRow[] = [];
  for (const { key, title, detail, findings } of groups) {
    const open = openAtFirst !== toggled.has(key);
    list.push({ key, kind: "group", group: "findings", title, detail, open });
    if (open) {
      for (const [index, entry] of findings.entries()) {
        list.push({
          key: `${key}:${index}`,
          kind: "finding",
          group: key,
          ...entry,
        });
      }
    }
  }
  if (failed.length > 0) {
    const open = !toggled.has("failed");
    const title = `${failed.length} not linted`;
    list.push({
      key: "failed",
      kind: "group",
      group: "failed",
      title,
      detail: "",
      open,
    });
    if (open) {
      list.push({ key: "retry", kind: "retry" });
      for (const document of failed) {
        list.push({ key: `failed:${document.path}`, kind: "failed", document });
      }
    }
  }
  if (pending.length > 0) {
    const open = !toggled.has("pending");
    const title = `${pending.length} pending`;
    list.push({
      key: "pending",
      kind: "group",
      group: "pending",
      title,
      detail: "",
      open,
    });
    if (open) {
      for (const document of pending) {
        list.push({
          key: `pending:${document.path}`,
          kind: "pending",
          document,
        });
      }
    }
  }
  return list;
}
