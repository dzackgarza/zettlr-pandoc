/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Find and replace in a document
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The search of @codemirror/search with the panel of every
 *                  editor of the application. The panel has the controls of
 *                  CodeMirror's own panel, which the package does not export,
 *                  and one that CodeMirror lacks: it says how many matches
 *                  the document has and which of them is selected, as the
 *                  find widget of VS Code does. An author who searches for a
 *                  word that the text lacks otherwise gets no answer.
 *
 * END HEADER
 */

import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  SearchQuery,
  search,
  searchPanelOpen,
  selectMatches,
  setSearchQuery,
} from "@codemirror/search";
import {
  type EditorState,
  type Extension,
  type Range,
  RangeSet,
  RangeSetBuilder,
  RangeValue,
  type SelectionRange,
  type StateEffect,
  StateField,
  type Transaction,
} from "@codemirror/state";
import { EditorView, type Panel, runScopeHandlers, type ViewUpdate } from "@codemirror/view";
import { trans } from "@common/i18n-renderer";
import {
  mergeTouching,
  type SourceRange,
} from "@dzack/pandoc-editor/util/incremental-node-decorations";

/** The lines that stay visible above and below a match near an edge. */
const LINES_AROUND_MATCH = 5;

class Match extends RangeValue {}
const match = new Match();

interface Matches {
  query: SearchQuery;
  ranges: RangeSet<Match>;
}

/** The matches of the query between two positions. */
function matchesIn(
  state: EditorState,
  query: SearchQuery,
  from = 0,
  to = state.doc.length,
): Range<Match>[] {
  const ranges: Range<Match>[] = [];
  const cursor = query.getCursor(state, from, to);
  for (let next = cursor.next(); next.done !== true; next = cursor.next()) {
    // A search that folds characters can match a part of one character:
    // CodeMirror neither selects nor replaces such a match.
    if (!("precise" in next.value) || next.value.precise !== false) {
      ranges.push(match.range(next.value.from, next.value.to));
    }
  }
  return ranges;
}

function allMatches(state: EditorState, query: SearchQuery): Matches {
  const builder = new RangeSetBuilder<Match>();
  for (const { from, to, value } of matchesIn(state, query)) {
    builder.add(from, to, value);
  }
  return { query, ranges: builder.finish() };
}

/** Whether a match of the query can reach over the end of a line. */
function spansLines(query: SearchQuery): boolean {
  // CodeMirror reads a document line by line for each other expression.
  return query.regexp
    ? /\\[sWDnr]|\n|\r|\[\^/.test(query.search)
    : /[\n\r]/.test(query.literal ? query.search : query.search.replace(/\\n/g, "\n"));
}

/**
 * The matches after a change of the text. A change can only make or remove a
 * match on the lines that it touches, so no other line is read again.
 */
function matchesAfterChange({ query, ranges }: Matches, transaction: Transaction): Matches {
  const { state, changes } = transaction;
  if (spansLines(query)) {
    return allMatches(state, query);
  }
  const touched: SourceRange[] = [];
  changes.iterChangedRanges((_fromBefore, _toBefore, from, to) => {
    touched.push({ from: state.doc.lineAt(from).from, to: state.doc.lineAt(to).to });
  });
  const lines = mergeTouching(touched);
  return {
    query,
    ranges: ranges.map(changes).update({
      filterRanges: lines,
      filter: () => false,
      add: lines.flatMap(({ from, to }) => matchesIn(state, query, from, to)),
    }),
  };
}

/** Whether two queries differ in the replacement text at most. */
function findsTheSame(a: SearchQuery, b: SearchQuery): boolean {
  return (
    a.search === b.search &&
    a.literal === b.literal &&
    a.regexp === b.regexp &&
    a.caseSensitive === b.caseSensitive &&
    a.wholeWord === b.wholeWord
  );
}

/** The matches in the document while its search panel is open. */
const matchesField = StateField.define<Matches | null>({
  create: () => null,
  update(matches, transaction) {
    if (!searchPanelOpen(transaction.state)) {
      return null;
    }
    const query = getSearchQuery(transaction.state);
    if (!query.valid) {
      return null;
    }
    if (matches === null || !findsTheSame(matches.query, query)) {
      return allMatches(transaction.state, query);
    }
    return transaction.docChanged ? matchesAfterChange(matches, transaction) : matches;
  },
});

/** Which match the selection is, counted from 1; undefined for none. */
function selectedMatch({ ranges }: Matches, { from, to }: SelectionRange): number | undefined {
  let selected = false;
  ranges.between(from, to, (matchFrom, matchTo) => {
    selected ||= matchFrom === from && matchTo === to;
  });
  if (!selected) {
    return undefined;
  }
  let position = 1;
  ranges.between(0, from, (matchFrom) => {
    if (matchFrom < from) {
      position++;
    }
  });
  return position;
}

/** What the panel says about the matches of its query. */
function describeMatches(state: EditorState): string {
  const query = getSearchQuery(state);
  if (query.search === "") {
    return "";
  }
  const matches = state.field(matchesField);
  if (matches === null) {
    return trans("Invalid regular expression");
  }
  if (matches.ranges.size === 0) {
    return trans("No results");
  }
  return trans(
    "%s of %s",
    selectedMatch(matches, state.selection.main) ?? "?",
    matches.ranges.size,
  );
}

/** What CodeMirror announces to a screen reader after "Replace all". */
function replacementReport(update: ViewUpdate): string | undefined {
  return update.transactions
    .filter((transaction) => transaction.isUserEvent("input.replace.all"))
    .flatMap((transaction) => transaction.effects)
    .find((effect): effect is StateEffect<string> => effect.is(EditorView.announce))?.value;
}

type Child = string | Node;

function element<Name extends keyof HTMLElementTagNameMap>(
  name: Name,
  properties: Partial<HTMLElementTagNameMap[Name]>,
  ...children: Child[]
): HTMLElementTagNameMap[Name] {
  const created = Object.assign(document.createElement(name), properties);
  created.append(...children);
  return created;
}

function button(name: string, label: string, onclick: () => void): HTMLButtonElement {
  return element("button", { type: "button", name, className: "cm-button", onclick }, label);
}

function textField(name: string, label: string): HTMLInputElement {
  const field = element("input", { type: "text", name, className: "cm-textfield" });
  field.placeholder = label;
  field.setAttribute("aria-label", label);
  return field;
}

function checkbox(name: string): HTMLInputElement {
  return element("input", { type: "checkbox", name });
}

/** An option with its name. Chromium focuses the box after a click on the name. */
function option(field: HTMLInputElement, name: string): HTMLLabelElement {
  const onclick = (event: MouseEvent): void => {
    if (event.target !== field) {
      event.preventDefault();
      field.click();
    }
  };
  return element("label", { onclick }, field, name);
}

function searchPanel(view: EditorView): Panel {
  const searchField = textField("search", trans("Find"));
  // CodeMirror focuses the field with this attribute when Find is called.
  searchField.setAttribute("main-field", "true");
  const replaceField = textField("replace", trans("Replace"));
  const caseField = checkbox("case");
  const regexpField = checkbox("re");
  const wordField = checkbox("word");
  const status = element("span", { className: "cm-search-status" });
  status.setAttribute("role", "status");

  const show = (query: SearchQuery): void => {
    searchField.value = query.search;
    replaceField.value = query.replace;
    caseField.checked = query.caseSensitive;
    regexpField.checked = query.regexp;
    wordField.checked = query.wholeWord;
  };
  const report = (state: EditorState, replaced?: string): void => {
    const text = replaced ?? describeMatches(state);
    if (status.textContent !== text) {
      status.textContent = text;
    }
    const matches = state.field(matchesField);
    const missed =
      replaced === undefined &&
      searchField.value !== "" &&
      (matches === null || matches.ranges.size === 0);
    status.classList.toggle("no-results", missed);
  };
  const commit = (): void => {
    const query = new SearchQuery({
      search: searchField.value,
      caseSensitive: caseField.checked,
      regexp: regexpField.checked,
      wholeWord: wordField.checked,
      replace: replaceField.value,
    });
    if (!query.eq(getSearchQuery(view.state))) {
      view.dispatch({ effects: setSearchQuery.of(query) });
    }
  };

  const close = button("close", "×", () => closeSearchPanel(view));
  close.className = "";
  close.setAttribute("aria-label", trans("Close"));
  const dom = element(
    "div",
    { className: "cm-search", oninput: commit, onchange: commit },
    searchField,
    button("next", trans("next"), () => findNext(view)),
    button("prev", trans("previous"), () => findPrevious(view)),
    button("select", trans("all"), () => {
      // As in VS Code, so that the next letters replace the selected matches.
      selectMatches(view);
      view.focus();
    }),
    option(caseField, trans("match case")),
    option(regexpField, trans("regexp")),
    option(wordField, trans("by word")),
    // Its length changes with each search, so no control stands after it.
    status,
    ...(view.state.readOnly
      ? []
      : [
          element("br", {}),
          replaceField,
          button("replace", trans("replace"), () => replaceNext(view)),
          button("replaceAll", trans("replace all"), () => replaceAll(view)),
        ]),
    close,
  );
  // A press on a control leaves the keyboard in the field or in the text that
  // the author writes in (`registerKeyboardPlace`). If it is at neither, the
  // next letters are for the search.
  const writingPlaces: Array<Element | null> = [view.contentDOM, searchField, replaceField];
  dom.addEventListener("mousedown", () => {
    if (!writingPlaces.includes(view.root.activeElement)) {
      searchField.focus();
    }
  });
  dom.addEventListener("keydown", (event) => {
    if (runScopeHandlers(view, event, "search-panel")) {
      event.preventDefault();
    } else if (event.key === "Enter" && event.target === searchField) {
      event.preventDefault();
      (event.shiftKey ? findPrevious : findNext)(view);
    } else if (event.key === "Enter" && event.target === replaceField) {
      event.preventDefault();
      replaceNext(view);
    }
  });
  show(getSearchQuery(view.state));

  return {
    dom,
    top: true,
    mount() {
      report(view.state);
      searchField.focus();
      searchField.select();
    },
    update(update) {
      const query = getSearchQuery(update.state);
      const queryChanged = !query.eq(getSearchQuery(update.startState));
      if (queryChanged) {
        show(query);
      }
      const replaced = replacementReport(update);
      if (replaced !== undefined || queryChanged || update.docChanged || update.selectionSet) {
        report(update.state, replaced);
      }
    },
  };
}

/**
 * Shows a match as VS Code does: one that is out of view comes to the middle,
 * with the text around it, and one in view stays where it is.
 */
function scrollToMatch(range: SelectionRange, view: EditorView): StateEffect<unknown> {
  const place = view.coordsAtPos(range.from);
  const visible = view.scrollDOM.getBoundingClientRect();
  return place !== null && place.top >= visible.top && place.bottom <= visible.bottom
    ? EditorView.scrollIntoView(range, {
        y: "nearest",
        yMargin: LINES_AROUND_MATCH * view.defaultLineHeight,
      })
    : EditorView.scrollIntoView(range, { y: "center" });
}

/** The search of a document, for every editor of the application. */
export function documentSearch(): Extension {
  return [search({ top: true, createPanel: searchPanel, scrollToMatch }), matchesField];
}

/**
 * Opens the panel for a replacement. As in VS Code, the replacement field gets
 * the focus when there is something to replace: the selected text, or the
 * text of the search field that the author comes from.
 */
export function openReplacePanel(view: EditorView): boolean {
  const field = (name: string): HTMLInputElement | null =>
    view.dom.querySelector(`.cm-panel.cm-search input[name="${name}"]`);
  const searched =
    !view.state.selection.main.empty ||
    field("search")?.ownerDocument.activeElement === field("search");
  openSearchPanel(view);
  if (searched && field("search")?.value !== "") {
    field("replace")?.select();
    field("replace")?.focus();
  }
  return true;
}
