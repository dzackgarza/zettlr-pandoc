/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The problems of the document of an editor
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The problems of a document go from the most severe to the
 *                  least, and those of one severity in the order of the text,
 *                  as in the Problems view of VS Code (`problems.sortOrder`).
 *                  The panel of CodeMirror lists them in the order of the text
 *                  only, so an undefined reference stood after some hundred
 *                  remarks about notation.
 *
 *                  A hint names no fault: it offers a choice, such as a macro
 *                  that also writes a formula, and a document can have one at
 *                  most of its formulas. As in VS Code it is no problem: it is
 *                  not counted, has no mark in the gutter and is no stop of
 *                  "Next problem". The panel has the hints under one row.
 *
 * END HEADER
 */

import { type Diagnostic, forEachDiagnostic, linter, setDiagnosticsEffect } from "@codemirror/lint";
import { type EditorState, type Extension, StateEffect, StateField } from "@codemirror/state";
import {
  activateHover,
  EditorView,
  type Panel,
  runScopeHandlers,
  showPanel,
} from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import { jumpTo } from "../plugins/jump";

/** A diagnostic at the place where the edits since its run moved it. */
interface Finding {
  readonly diagnostic: Diagnostic;
  readonly from: number;
  readonly to: number;
}

const RANK: Record<Diagnostic["severity"], number> = { error: 0, warning: 1, info: 2, hint: 3 };

/** Puts the more severe of two diagnostics first. */
export function bySeverity(a: Diagnostic, b: Diagnostic): number {
  return RANK[a.severity] - RANK[b.severity];
}

export function isHint({ severity }: Diagnostic): boolean {
  return severity === "hint";
}

function findingsOf(state: EditorState): Finding[] {
  const findings: Finding[] = [];
  forEachDiagnostic(state, (diagnostic, from, to) => {
    findings.push({ diagnostic, from, to });
  });
  return findings.sort((a, b) => bySeverity(a.diagnostic, b.diagnostic) || a.from - b.from);
}

function placeOf(state: EditorState, diagnostic: Diagnostic): { from: number; to: number } | null {
  let place: { from: number; to: number } | null = null;
  forEachDiagnostic(state, (candidate, from, to) => {
    if (candidate === diagnostic) {
      place = { from, to };
    }
  });
  return place;
}

const reachProblem = StateEffect.define<number>();

/**
 * The start of the problem that the author went to, until they go elsewhere. A
 * caret that they put at a problem themselves has not been there yet.
 */
const reachedProblem = StateField.define<number | null>({
  create: () => null,
  update(reached, { effects, docChanged, selection }) {
    for (const effect of effects) {
      if (effect.is(reachProblem)) {
        return effect.value;
      }
    }
    return docChanged || selection !== undefined ? null : reached;
  },
});

function goToFinding(view: EditorView, place: { from: number; to: number }): void {
  jumpTo(view, place, place.from, reachProblem.of(place.from));
}

/**
 * Goes to a problem as VS Code does (`markerNavigationService.ts`). From a
 * problem it goes to the one after it in the order of the severity; from
 * another place to the most severe one that the caret is on or before, and
 * from the end to the first of all.
 */
function goToProblem(view: EditorView, forward: boolean): boolean {
  // One stop for each start. Its tooltip has the messages of all.
  const places = new Map<number, Finding>();
  for (const finding of findingsOf(view.state)) {
    if (!isHint(finding.diagnostic) && !places.has(finding.from)) {
      places.set(finding.from, finding);
    }
  }
  const problems = [...places.values()];
  if (problems.length === 0) {
    return false;
  }
  const { head } = view.state.selection.main;
  const reached = view.state.field(reachedProblem);
  const last = problems.findIndex((problem) => problem.from === reached);
  let next: number;
  if (last !== -1) {
    next = last + (forward ? 1 : -1);
  } else {
    const ahead = problems.findIndex((problem) => head <= problem.to);
    const onIt = ahead !== -1 && problems[ahead].from <= head;
    next = ahead === -1 ? (forward ? 0 : -1) : ahead - (forward || onIt ? 0 : 1);
  }
  const problem = problems.at(next % problems.length) ?? problems[0];
  goToFinding(view, problem);
  // The tooltip stays until the author goes on.
  activateHover(view, problem.from, 1, {
    until: ({ docChanged, newSelection: { main } }) =>
      docChanged || !main.empty || main.head !== problem.from,
  });
  return true;
}

export const nextProblem = (view: EditorView): boolean => goToProblem(view, true);
export const previousProblem = (view: EditorView): boolean => goToProblem(view, false);

const showProblems = StateEffect.define<boolean>();

const problemsPanelField = StateField.define<boolean>({
  create: () => false,
  update: (open, { effects }) =>
    effects.reduce((value, effect) => (effect.is(showProblems) ? effect.value : value), open),
  provide: (field) => showPanel.from(field, (open) => (open ? problemsPanel : null)),
});

function closeProblemsPanel(view: EditorView): void {
  view.dispatch({ effects: showProblems.of(false) });
  view.focus();
}

/** Opens the panel with the problems of the document, or closes it. */
export function toggleProblemsPanel(view: EditorView): boolean {
  if (view.state.field(problemsPanelField)) {
    closeProblemsPanel(view);
  } else {
    view.dispatch({ effects: showProblems.of(true) });
  }
  return true;
}

function element<Name extends keyof HTMLElementTagNameMap>(
  name: Name,
  className: string,
  ...children: (string | Node)[]
): HTMLElementTagNameMap[Name] {
  const created = document.createElement(name);
  created.className = className;
  created.append(...children);
  return created;
}

function button(className: string, label: string, onclick: () => void): HTMLButtonElement {
  return Object.assign(element("button", className, label), { type: "button", onclick });
}

function problemsPanel(view: EditorView): Panel {
  let findings: Finding[] = [];
  let chosen: Diagnostic | undefined;
  let hintsShown = false;

  const list = element("ul", "cm-problems-list");
  list.tabIndex = 0;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", trans("Problems"));

  const choose = (diagnostic: Diagnostic): void => {
    const place = placeOf(view.state, diagnostic);
    if (place === null) {
      return;
    }
    chosen = diagnostic;
    render();
    goToFinding(view, place);
  };

  const actionsOf = (diagnostic: Diagnostic): HTMLElement =>
    element(
      "div",
      "cm-problem-actions",
      ...(diagnostic.actions ?? []).map(({ name, apply }) =>
        button("cm-diagnosticAction", name, () => {
          const place = placeOf(view.state, diagnostic);
          if (place !== null) {
            apply(view, place.from, place.to);
          }
        }),
      ),
    );

  const row = ({ diagnostic, from }: Finding): HTMLLIElement => {
    const { severity, message, source } = diagnostic;
    const selected = diagnostic === chosen;
    const line = trans("Line %s", view.state.doc.lineAt(from).number);
    const item = element(
      "li",
      `cm-problem cm-problem-${severity}`,
      element("strong", "cm-problem-severity", trans(severity)),
      element("span", "cm-problem-message", message),
      element("small", "cm-problem-place", source === undefined ? line : `${line} · ${source}`),
      ...(selected && diagnostic.actions?.length ? [actionsOf(diagnostic)] : []),
    );
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", String(selected));
    item.addEventListener("click", ({ target }) => {
      if (!(target instanceof HTMLButtonElement)) {
        choose(diagnostic);
      }
    });
    return item;
  };

  const shown = (): Finding[] =>
    hintsShown ? findings : findings.filter(({ diagnostic }) => !isHint(diagnostic));

  const render = (): void => {
    const rows = shown().map(row);
    const hints = findings.filter(({ diagnostic }) => isHint(diagnostic)).length;
    const problems = findings.length - hints;
    const { scrollTop } = list;
    if (problems === 0) {
      rows.unshift(element("li", "cm-problems-none", trans("No problems")));
    }
    if (hints > 0) {
      const toggle = button("cm-problems-hints", trans("%s suggestions", hints), () => {
        hintsShown = !hintsShown;
        render();
        list.focus();
      });
      toggle.setAttribute("aria-expanded", String(hintsShown));
      const heading = element("li", "", toggle);
      heading.setAttribute("role", "presentation");
      rows.splice(Math.max(problems, 1), 0, heading);
    }
    list.replaceChildren(...rows);
    list.scrollTop = scrollTop;
    list.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  };

  const read = (state: EditorState): void => {
    findings = findingsOf(state);
    // A new run finds the same fault as a new object.
    const last = chosen;
    chosen = findings.find(
      ({ diagnostic }) =>
        diagnostic === last ||
        (last !== undefined &&
          diagnostic.message === last.message &&
          diagnostic.source === last.source &&
          diagnostic.from === last.from),
    )?.diagnostic;
    render();
  };

  const move = (step: number): void => {
    const rows = shown();
    const at = rows.findIndex(({ diagnostic }) => diagnostic === chosen);
    const next = rows[Math.min(Math.max(at + step, 0), rows.length - 1)];
    if (next !== undefined) {
      choose(next.diagnostic);
    }
  };

  list.addEventListener("keydown", (event) => {
    const { key, target, ctrlKey, metaKey, altKey } = event;
    if (ctrlKey || metaKey || altKey) {
      return;
    }
    if (key === "ArrowDown") {
      move(1);
    } else if (key === "ArrowUp") {
      move(-1);
    } else if (key === "Home") {
      move(-Infinity);
    } else if (key === "End") {
      move(Infinity);
    } else if (key === "Enter" && target === list) {
      view.focus();
    } else {
      return;
    }
    event.preventDefault();
  });

  const close = button("cm-problems-close", "×", () => closeProblemsPanel(view));
  close.setAttribute("aria-label", trans("Close"));
  const dom = element("div", "cm-problems", list, close);
  dom.addEventListener("keydown", (event) => {
    if (event.defaultPrevented) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeProblemsPanel(view);
    } else if (runScopeHandlers(view, event, "problems-panel")) {
      event.preventDefault();
    }
  });
  read(view.state);

  return {
    dom,
    mount: () => list.focus(),
    update({ transactions, state }) {
      // Only an answer of a linter changes the list, so a key does no work.
      if (transactions.some(({ effects }) => effects.some((e) => e.is(setDiagnosticsEffect)))) {
        read(state);
      }
    },
  };
}

const problemsTheme = EditorView.baseTheme({
  // The mark of a hint in VS Code: dots under the start of the text.
  ".cm-lintRange-hint": {
    backgroundImage: "none",
    position: "relative",
    "&::after": {
      content: '""',
      position: "absolute",
      left: 0,
      bottom: 0,
      width: "11px",
      height: "2px",
      opacity: 0.45,
      pointerEvents: "none",
      backgroundImage: "radial-gradient(circle, currentColor 1px, transparent 1.2px)",
      backgroundSize: "4px 2px",
    },
  },
  // A tooltip with some messages shows the actions of the chosen one.
  ".cm-tooltip-lint .cm-diagnostic:not(:only-child)": {
    "&:not(:focus-within) .cm-diagnosticAction": { display: "none" },
  },
  ".cm-problem-choose": { cursor: "pointer", outline: "none" },
  ".cm-tooltip-lint .cm-diagnostic:not(:only-child) .cm-problem-choose::after": {
    content: '" ▸"',
    opacity: 0.6,
  },
  ".cm-tooltip-lint .cm-diagnostic:focus-within .cm-problem-choose::after": {
    content: '" ▾"',
  },
  ".cm-problems": { position: "relative", fontSize: "13px" },
  ".cm-problems-list": {
    maxHeight: "11em",
    overflowY: "auto",
    margin: 0,
    padding: "2px 24px 2px 0",
    listStyle: "none",
    outlineOffset: "-1px",
  },
  ".cm-problem": { padding: "2px 8px", borderLeft: "4px solid transparent", cursor: "pointer" },
  ".cm-problem[aria-selected=true]": { backgroundColor: "rgba(127, 127, 127, 0.25)" },
  ".cm-problem-severity": { marginRight: "0.5em" },
  ".cm-problem-place": { marginLeft: "0.75em", opacity: 0.7 },
  ".cm-problem-error": { borderLeftColor: "#d11" },
  ".cm-problem-error .cm-problem-severity": { color: "var(--chrome-danger-text)" },
  ".cm-problem-warning": { borderLeftColor: "orange" },
  ".cm-problem-info": { borderLeftColor: "#999" },
  ".cm-problems-none": { padding: "2px 12px" },
  ".cm-problems-hints": {
    padding: "2px 12px",
    border: "none",
    background: "none",
    color: "inherit",
    font: "inherit",
    cursor: "pointer",
    "&::before": { content: '"▸ "' },
    "&[aria-expanded=true]::before": { content: '"▾ "' },
  },
  ".cm-problems-close": {
    position: "absolute",
    top: "0",
    right: "4px",
    border: "none",
    background: "none",
    color: "inherit",
    font: "inherit",
    cursor: "pointer",
  },
});

/** The panel with the problems of a document, and the looks of its marks. */
export function documentProblems(): Extension {
  return [
    reachedProblem,
    problemsPanelField,
    problemsTheme,
    linter(null, { tooltipFilter: (diagnostics) => [...diagnostics].sort(bySeverity) }),
  ];
}
