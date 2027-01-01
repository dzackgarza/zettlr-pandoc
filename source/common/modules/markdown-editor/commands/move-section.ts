/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Table of Contents Commands
 * CVM-Role:        Extension
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Commands to modify a document and its table of contents.
 *
 * END HEADER
 */

import { EditorSelection, type StateCommand } from "@codemirror/state";
import type { ToCEntry } from "../util/table-of-contents";

/**
 * The place of each heading in the outline: the texts of the headings above it
 * and its own, and its number among equal ones, as the element of an outline in
 * VS Code has (`TreeElement.findId`). It names the heading also in the table of
 * a later text, where the heading can have another line and another identifier.
 */
function outlinePlaces(toc: readonly ToCEntry[]): string[] {
  const above: Array<{ level: number; place: string }> = [];
  const places = new Set<string>();
  return toc.map(({ level, text }) => {
    while (above.length > 0 && above[above.length - 1].level >= level) {
      above.pop();
    }
    const name = JSON.stringify([above[above.length - 1]?.place ?? "", text]);
    let place = name;
    for (let number = 1; places.has(place); number++) {
      place = `${name}_${number}`;
    }
    places.add(place);
    above.push({ level, place });
    return place;
  });
}

/**
 * Finds a heading of a table in the table of a later text.
 *
 * @param   {ToCEntry[]}  earlier  The table that has the heading
 * @param   {number}      index    Its index there; the length stands for the end
 * @param   {ToCEntry[]}  toc      The table of the later text
 *
 * @return  {number}               Its index there, -1 when the text lacks it
 */
export function sameHeading(
  earlier: readonly ToCEntry[],
  index: number,
  toc: readonly ToCEntry[],
): number {
  if (index === earlier.length) {
    return toc.length;
  }
  const place = outlinePlaces(toc).indexOf(outlinePlaces(earlier)[index]);
  if (place !== -1) {
    return place;
  }
  // The heading has another parent now: its text names it when no other has it.
  const { text } = earlier[index];
  const same = toc.filter((entry) => entry.text === text);
  return same.length === 1 ? toc.indexOf(same[0]) : -1;
}

/** A move of a section in the outline, whose table can be older than the text. */
export interface SectionMove {
  /** The table that the outline showed. */
  toc: readonly ToCEntry[];
  /** The index of the section. */
  section: number;
  /** The index of the entry that comes after the section then, the length for the end. */
  landing: number;
}

/** The end of the section of an entry, with its subsections: an index of the table. */
function sectionEnd(toc: readonly ToCEntry[], index: number): number {
  const next = toc.findIndex((entry, idx) => idx > index && entry.level <= toc[index].level);
  return next === -1 ? toc.length : next;
}

/**
 * Where a section lands that the author drops on another one. It moves with
 * everything below its heading and lands between whole sections, as a subtree
 * of Org mode does: each of the others keeps its parent.
 *
 * @param   {ToCEntry[]}  toc      The table of contents
 * @param   {number}      section  The index of the section that moves
 * @param   {number}      target   The index of the section under the pointer
 * @param   {boolean}     before   Whether it lands before the target, not after it
 *
 * @return  {number|undefined}     The index of the entry that comes after the
 *                                 section then, the length of the table for the
 *                                 end; undefined where the section does not move
 */
export function sectionLanding(
  toc: readonly ToCEntry[],
  section: number,
  target: number,
  before: boolean,
): number | undefined {
  const end = sectionEnd(toc, section);
  if (target >= section && target < end) {
    return undefined;
  }
  // A deeper entry after the section would become a part of it.
  let landing = before ? target : sectionEnd(toc, target);
  while (landing < toc.length && toc[landing].level > toc[section].level) {
    landing++;
  }
  return landing >= section && landing <= end ? undefined : landing;
}

/**
 * This function returns a StateCommand which can be used to
 * move a table of contents section.
 *
 * @param   {ToCEntry[]}    toc   The table of contents
 * @param   {number}        from  The start line number of the section
 * @param   {number}        to    The line of the heading that comes after the section
 *                                then, -1 for the end of the document
 *
 * @return  {StateCommand}        A StateCommand which moves the section.
 */
export function moveSection(toc: ToCEntry[], from: number, to: number): StateCommand {
  return ({ state, dispatch }) => {
    const index = toc.findIndex((e) => e.line === from);
    if (index === -1) {
      return false;
    }

    const entry = toc[index];
    const entryEndPos = toc[sectionEnd(toc, index)]?.pos ?? state.doc.length;
    const targetPos = to === -1 ? state.doc.length : state.doc.line(to).from;
    if (targetPos >= entry.pos && targetPos <= entryEndPos) {
      return false;
    }

    const sectionText = state.doc.slice(entry.pos, entryEndPos);
    let linesBefore = "";
    if (to === -1) {
      // if we are moving to the end of the document,
      // but not a new line, we need to add two new
      // lines before the section
      const lastLine = state.doc.line(state.doc.lines);
      const prevLine = state.doc.line(Math.max(1, lastLine.number - 1));
      if (lastLine.text.trim() !== "") {
        linesBefore = "\n\n";
        // if the last line is new, but the previous one is not,
        // we need to add one new line before the section
      } else if (prevLine.text.trim() !== "") {
        linesBefore = "\n";
      }
    }

    const sectionLastLine = sectionText.line(sectionText.lines);
    const sectionPrevLine = sectionText.line(Math.max(1, sectionText.lines - 1));
    let linesAfter = "";
    // if the section we are moving does not end
    // in a new line, we need to add two new lines
    // after the section
    if (sectionLastLine.text.trim() !== "") {
      linesAfter = "\n\n";
      // if the section ends in a new line, but the previous one
      // is not a new line, then we need to add one new line
      // after the section
    } else if (sectionPrevLine.text.trim() !== "") {
      linesAfter = "\n";
    }

    const changes = state.changes([
      { from: entry.pos, to: entryEndPos },
      { from: targetPos, insert: linesBefore + sectionText.toString() + linesAfter },
    ]);

    // A caret in the section moves with its text, and another one stays at its text.
    const start = changes.mapPos(targetPos, -1) + linesBefore.length;
    const moved = (pos: number): number =>
      pos >= entry.pos && (pos < entryEndPos || entryEndPos === state.doc.length)
        ? start + pos - entry.pos
        : changes.mapPos(pos, pos < targetPos ? -1 : 1);
    const { ranges, mainIndex } = state.selection;
    const selection = EditorSelection.create(
      ranges.map(({ anchor, head }) => EditorSelection.range(moved(anchor), moved(head))),
      mainIndex,
    );

    dispatch(state.update({ changes, selection, userEvent: "move.section" }));
    return true;
  };
}
