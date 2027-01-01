/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ReferenceDefinitionBadgeRenderer
 * CVM-Role:        View
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Decorates every reference definition in the current
 *                  document with a subtle label badge and an always-visible
 *                  citing-count badge (issue #1 Phase 4).
 *
 *                  CONTRACT (locked by test/editor-reference-badges.spec.ts):
 *
 *                  - The definition set is exactly
 *                    documentReferencesField.definitions: the answer of the
 *                    language server for the text of the document. Before
 *                    the first answer nothing renders.
 *                  - Every definition receives one subtle label badge
 *                    (span.reference-definition-badge with
 *                    data-reference-key) whose text is the authored key, and
 *                    one separate always-visible count badge
 *                    (span.reference-count-badge with data-reference-key and
 *                    data-citing-count), INCLUDING when the count is zero.
 *                  - The citing count of a definition is the count of the
 *                    references to its key in all documents of the
 *                    workspace. The badge text is `1 reference` for exactly
 *                    one citing location and `N references` otherwise
 *                    (including `0 references`).
 *                  - Badges present themselves beside the authored source:
 *                    they never replace, hide, or renumber authored text,
 *                    and they never display any computed reference number.
 *                  - Clicking a count badge emits the same signal family as
 *                    Mod-P: it dispatches
 *                    openReferenceSearchEffect.of({ key }) so the shared
 *                    overlay opens populated with that definition's workspace
 *                    citing locations. The assertion target is that emitted
 *                    intent (and the badge's own count), never overlay
 *                    internals.
 *
 *                  IMPLEMENTATION NOTE: the badge DOM is owned by a
 *                  ViewPlugin that synchronizes one badge group per
 *                  definition into its own overlay container (the panel and
 *                  gutter archetype). Inline widget decorations cannot
 *                  satisfy the contract because CodeMirror only materializes
 *                  viewport lines, while the count badges of EVERY
 *                  definition must be present and clickable. Geometry is
 *                  applied in the measure cycle; badge groups whose
 *                  definition line has no layout yet stay unpositioned.
 *
 *                  PLACE: the badges of a line have room in the flow of the
 *                  text. The layer puts an anchor at the end of each line
 *                  of a definition in the viewport, gives the anchor the
 *                  size of the badge groups of that line and puts the
 *                  groups on it. An anchor that has no room after the text
 *                  goes to a row of its own, so no badge covers text. The groups of
 *                  a line take at most its width: a group that does not fit
 *                  after another starts a row of its own on the anchor. A
 *                  renderer that draws the line of a definition itself (the
 *                  header of a fenced div) puts a referenceBadgeAnchor in
 *                  its DOM, and the layer uses that anchor. A line whose
 *                  end another renderer replaced has no anchor; its badges
 *                  are after the end of the line and stay inside the layer,
 *                  so they add no horizontal scroll.
 *
 * END HEADER
 */

import { type EditorState } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { foldedRanges } from "@dzack/pandoc-editor/language";
import { type SourceRange } from "@dzack/pandoc-editor/references/types";
import { documentReferencesField } from "../plugins/document-references-field";
import {
  badgesCarryOffers,
  type ReferenceRenameOffer,
  renameOfferButton,
  renameOffers,
} from "../plugins/reference-rename-offer";
import { openReferenceSearchEffect } from "../plugins/reference-search-effect";

/**
 * One synchronized badge group: the definition it decorates (with its live
 * range) and the group's DOM (label badge plus count badge).
 */
interface BadgeGroup {
  key: string;
  citingCount: number;
  range: SourceRange;
  /** The offer to rename the edited label in its other places. */
  offer: ReferenceRenameOffer | undefined;
  dom: HTMLElement;
}

/** The size of a badge group, with the space before it. */
interface BadgeRoom {
  width: number;
  height: number;
}

/**
 * The measured place of one badge group; null when its line has no layout.
 * `maxWidth` is the width that the group may take: the groups of a narrow
 * line wrap their badges.
 */
interface BadgePlacement {
  group: BadgeGroup;
  position: { left: number; top: number; maxWidth: number } | null;
}

/** The room that the badge groups of one line need on the anchor of the line. */
interface AnchorRoom extends BadgeRoom {
  /** The keys of the definitions of the line, as `lineKeys` joins them. */
  keys: string;
}

interface BadgeMeasure {
  placements: BadgePlacement[];
  rooms: Map<HTMLElement, AnchorRoom>;
}

/** The places of the groups that are on an anchor, and the room that each anchor needs. */
interface AnchorMeasure {
  positions: Map<BadgeGroup, NonNullable<BadgePlacement["position"]>>;
  rooms: Map<HTMLElement, AnchorRoom>;
}

/** The space between the end of a line and its badge group, in pixels. */
const BADGE_GAP = 8;

const ANCHOR_CLASS = "reference-badge-anchor";

/**
 * The places of the badge groups of one line in rows of a given width, and the
 * room that they need: a group that does not fit after the groups before it
 * starts a new row.
 */
function layOutGroups(
  sizes: readonly BadgeRoom[],
  rowWidth: number,
): { places: Array<{ left: number; top: number }>; room: BadgeRoom } {
  const places: Array<{ left: number; top: number }> = [];
  const room: BadgeRoom = { width: 0, height: 0 };
  let left = 0;
  let top = 0;
  for (const size of sizes) {
    const width = Math.ceil(size.width) + BADGE_GAP;
    if (left > 0 && left + width > rowWidth) {
      left = 0;
      top = room.height;
    }
    places.push({ left, top });
    left += width;
    room.width = Math.max(room.width, left);
    room.height = Math.max(room.height, top + Math.ceil(size.height));
  }
  return { places, room };
}

// The editor of each anchor: a widget learns of its removal with its DOM
// only.
const anchorViews = new WeakMap<Element, EditorView>();

/**
 * The room of the badges of one definition in the DOM of a renderer that
 * draws the line of that definition itself. The badge layer gives the
 * element the size of the badge group of the definition on that line and
 * puts the group on it.
 */
export function referenceBadgeAnchor(view: EditorView): HTMLElement {
  const anchor = createAnchor();
  anchorViews.set(anchor, view);
  view.plugin(badgePlugin)?.requestPlacement();
  return anchor;
}

function createAnchor(): HTMLElement {
  const anchor = document.createElement("span");
  anchor.classList.add(ANCHOR_CLASS);
  anchor.setAttribute("aria-hidden", "true");
  return anchor;
}

function setAnchorRoom(anchor: HTMLElement, room: BadgeRoom): boolean {
  const width = `${room.width}px`;
  const height = `${room.height}px`;
  if (anchor.style.width === width && anchor.style.height === height) {
    return false;
  }
  anchor.style.width = width;
  anchor.style.height = height;
  return true;
}

/** The identity of the definitions of one line: a key holds no line break. */
function lineKeys(keys: string[]): string {
  return keys.join("\n");
}

/**
 * An anchor that wrapped to the start of a row has no text before it: it is
 * at the left edge of the content box of its parent.
 */
function startsRow(anchor: HTMLElement, place: DOMRect): boolean {
  const parent = anchor.parentElement;
  if (parent === null) {
    return false;
  }
  const style = getComputedStyle(parent);
  const contentLeft =
    parent.getBoundingClientRect().left +
    Number.parseFloat(style.paddingLeft) +
    Number.parseFloat(style.borderLeftWidth);
  return place.left - contentLeft < 1;
}

/** The width of the content box of the parent of an anchor: the room of its rows. */
function rowRoom(anchor: HTMLElement): number {
  const parent = anchor.parentElement;
  if (parent === null) {
    return 0;
  }
  const style = getComputedStyle(parent);
  return (
    parent.clientWidth -
    Number.parseFloat(style.paddingLeft) -
    Number.parseFloat(style.paddingRight)
  );
}

/**
 * The anchor at the end of the line of a definition. A new element of the
 * same line starts with the room that the layer measured last, so the text
 * of the line does not move when the editor draws the line again.
 */
class BadgeAnchorWidget extends WidgetType {
  constructor(readonly keys: string) {
    super();
  }

  eq(other: BadgeAnchorWidget): boolean {
    return other.keys === this.keys;
  }

  toDOM(view: EditorView): HTMLElement {
    const anchor = createAnchor();
    const room = view.plugin(badgePlugin)?.roomOf(this.keys);
    if (room !== undefined) {
      setAnchorRoom(anchor, room);
    }
    return anchor;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

/**
 * Tells the badge layer that the editor removed the DOM of a renderer, so
 * the badges that were on an anchor in it get the place of their line.
 */
export function referenceBadgeAnchorsRemoved(dom: HTMLElement): void {
  for (const anchor of dom.querySelectorAll(`.${ANCHOR_CLASS}`)) {
    anchorViews.get(anchor)?.plugin(badgePlugin)?.requestPlacement();
  }
}

/**
 * Builds the DOM of one badge group: the subtle label badge showing the
 * authored key, the always-visible, clickable citing-count badge, and the
 * button of the offer to rename the label.
 */
function buildBadgeGroup(
  view: EditorView,
  key: string,
  citingCount: number,
  offer: ReferenceRenameOffer | undefined,
): HTMLElement {
  const group = document.createElement("span");
  group.classList.add("reference-badge-group");

  const label = document.createElement("span");
  label.classList.add("reference-definition-badge");
  label.dataset.referenceKey = key;
  label.textContent = key;
  group.appendChild(label);

  const count = document.createElement("span");
  count.classList.add("reference-count-badge");
  count.dataset.referenceKey = key;
  count.dataset.citingCount = String(citingCount);
  count.textContent = citingCount === 1 ? "1 reference" : `${citingCount} references`;
  count.addEventListener("click", () => {
    // The same signal family as Mod-P, keyed to this definition: App.vue
    // opens the shared overlay over the provider's freshly fetched merged
    // snapshot — the single owner of the citing-locations fact (issue #46).
    view.dispatch({
      effects: openReferenceSearchEffect.of({ key }),
    });
  });
  group.appendChild(count);

  if (offer !== undefined) {
    group.appendChild(renameOfferButton(view, offer));
  }

  return group;
}

class ReferenceDefinitionBadges {
  private readonly container: HTMLElement;
  private groups: BadgeGroup[];
  /** The anchors at the ends of the lines of the definitions in the viewport. */
  anchors: DecorationSet;
  /** The room that the line of each definition has, by `lineKeys`. */
  private rooms: Map<string, BadgeRoom>;
  /** Whether `rooms` holds the lines of the present definitions. */
  private roomsKnown = false;
  /** The greatest width that each group got last. */
  private readonly maxWidths = new WeakMap<HTMLElement, number>();
  private readonly measureReq: {
    read: () => BadgeMeasure;
    write: (measure: BadgeMeasure) => void;
  };

  constructor(private readonly view: EditorView) {
    this.container = document.createElement("div");
    this.container.classList.add("reference-definition-badge-layer");
    this.container.setAttribute("aria-hidden", "true");
    view.scrollDOM.appendChild(this.container);
    this.groups = [];
    this.rooms = new Map();
    this.measureReq = {
      read: () => this.measurePositions(),
      write: (measure) => this.applyPositions(measure),
    };
    this.sync(view.state);
    this.anchors = this.buildAnchors();
    view.requestMeasure(this.measureReq);
  }

  update(update: ViewUpdate): void {
    const shown = update.startState.field(documentReferencesField, false)?.definitions;
    const definitions = update.state.field(documentReferencesField, false)?.definitions;
    const definitionsChanged =
      shown !== definitions || renameOffers(update.startState) !== renameOffers(update.state);
    if (definitionsChanged) {
      this.sync(update.state);
    }

    if (definitionsChanged || update.docChanged || update.viewportChanged) {
      this.anchors = this.buildAnchors();
    }

    // Each update can move the end of a line: a renderer shows the source of a
    // label when the caret comes into its line, and hides it again. The measure
    // runs once in a frame, for the anchors on the screen.
    update.view.requestMeasure(this.measureReq);
  }

  /** The room that the line of these definitions had at the last measure. */
  roomOf(keys: string): BadgeRoom | undefined {
    return this.rooms.get(keys);
  }

  destroy(): void {
    this.container.remove();
  }

  /** Measures the places of the badge groups again in the next measure cycle. */
  requestPlacement(): void {
    this.view.requestMeasure(this.measureReq);
  }

  /**
   * One badge group for each definition, in the order of the text. A group
   * whose key, count and offer are the same keeps its DOM and takes its new
   * place.
   */
  private sync(state: EditorState): void {
    // A table cell subview carries no references.
    const definitions = state.field(documentReferencesField, false)?.definitions ?? [];
    const offers = renameOffers(state);
    this.groups = definitions.map(({ key, citations, range }, index) => {
      const shown = this.groups.at(index);
      const offer = offers.find((candidate) => candidate.range.from === range.from);
      const dom =
        shown?.key === key &&
        shown.citingCount === citations &&
        shown.offer?.oldKey === offer?.oldKey &&
        shown.offer?.newKey === offer?.newKey
          ? shown.dom
          : buildBadgeGroup(this.view, key, citations, offer);
      return { key, citingCount: citations, range, offer, dom };
    });
    const dom = this.groups.map((group) => group.dom);
    if (
      dom.length !== this.container.childElementCount ||
      dom.some((element, index) => this.container.children[index] !== element)
    ) {
      this.container.replaceChildren(...dom);
      this.roomsKnown = false;
    }
  }

  /** The groups of the lines that end from `from` to `to`, by the end of the line. */
  private groupsByLineEnd(from: number, to: number): Map<number, BadgeGroup[]> {
    const { doc } = this.view.state;
    const lines = new Map<number, BadgeGroup[]>();
    for (const group of this.groups) {
      if (group.range.to < from || group.range.to > to) {
        continue;
      }
      const end = doc.lineAt(group.range.to).to;
      const groups = lines.get(end);
      if (groups === undefined) {
        lines.set(end, [group]);
      } else {
        groups.push(group);
      }
    }
    return lines;
  }

  /** One anchor at the end of each line in the viewport that holds a definition. */
  private buildAnchors(): DecorationSet {
    const { from, to } = this.view.viewport;
    return Decoration.set(
      [...this.groupsByLineEnd(from, to)]
        .sort(([a], [b]) => a - b)
        .map(([end, groups]) => {
          const widget = new BadgeAnchorWidget(lineKeys(groups.map(({ key }) => key)));
          return Decoration.widget({ widget, side: 1 }).range(end);
        }),
    );
  }

  /**
   * The rooms of the lines of all definitions, before the page shows them. A
   * line that comes into the page has the room of its badges at once, and the
   * lines below it do not move after they were drawn.
   */
  private measureRooms(): void {
    const rowWidth = this.view.contentDOM.clientWidth;
    this.rooms = new Map(
      [...this.groupsByLineEnd(0, this.view.state.doc.length).values()].map((groups) => {
        const sizes = groups.map((group) => group.dom.getBoundingClientRect());
        return [lineKeys(groups.map(({ key }) => key)), layOutGroups(sizes, rowWidth).room];
      }),
    );
    this.roomsKnown = true;
  }

  /**
   * The badge groups of a line are on the anchor of the line, one after the
   * other. Reads the DOM only, so the write phase can call it.
   */
  private measureAnchors(): AnchorMeasure {
    const base = this.container.getBoundingClientRect();
    const { doc } = this.view.state;
    const { from, to } = this.view.viewport;

    // The anchors that renderers drew, by the start of the line they are on,
    // with the groups of that line.
    const anchors = new Map<number, { element: HTMLElement; groups: BadgeGroup[] }>();
    for (const element of this.view.contentDOM.querySelectorAll<HTMLElement>(`.${ANCHOR_CLASS}`)) {
      anchors.set(doc.lineAt(this.view.posAtDOM(element)).from, { element, groups: [] });
    }
    for (const group of this.groups) {
      if (group.range.to >= from && group.range.to <= to) {
        anchors.get(doc.lineAt(group.range.to).from)?.groups.push(group);
      }
    }

    const positions: AnchorMeasure["positions"] = new Map();
    const rooms: AnchorMeasure["rooms"] = new Map();
    for (const { element, groups } of anchors.values()) {
      if (groups.length === 0) {
        continue;
      }
      const rowWidth = rowRoom(element);
      const place = element.getBoundingClientRect();
      // Text before the anchor gets a space; the edge of a row does not.
      const gap = startsRow(element, place) ? 0 : BADGE_GAP;
      const { places, room } = layOutGroups(
        groups.map((group) => group.dom.getBoundingClientRect()),
        rowWidth,
      );
      for (const [index, group] of groups.entries()) {
        positions.set(group, {
          left: place.left - base.left + places[index].left + gap,
          top: place.top - base.top + places[index].top,
          maxWidth: Math.max(0, rowWidth - BADGE_GAP),
        });
      }
      rooms.set(element, { keys: lineKeys(groups.map(({ key }) => key)), ...room });
    }
    return { positions, rooms };
  }

  /**
   * Measure phase: the groups on an anchor have the place of the anchor. A
   * line whose anchor is not drawn has its groups after its end. Lines
   * without layout (outside the viewport) yield null.
   */
  private measurePositions(): BadgeMeasure {
    const base = this.container.getBoundingClientRect();
    const { doc } = this.view.state;
    const { from, to } = this.view.viewport;
    if (!this.roomsKnown) {
      this.measureRooms();
    }
    const { positions, rooms } = this.measureAnchors();

    const placements = this.groups.map((group) => {
      if (group.range.to < from || group.range.to > to) {
        return { group, position: null };
      }
      const position = positions.get(group);
      if (position !== undefined) {
        return { group, position };
      }

      if (this.isFolded(group)) {
        // The end of the line has the place of the fold, on the line of another
        // definition or of none.
        return { group, position: null };
      }

      const line = doc.lineAt(group.range.to);
      const size = group.dom.getBoundingClientRect();
      const coords = this.view.coordsAtPos(line.to, -1);
      if (coords === null) {
        return { group, position: null };
      }

      // The group stays inside the layer: a group past the right edge would
      // make the editor scroll horizontally.
      const left = Math.min(coords.right - base.left + BADGE_GAP, base.width - size.width);
      return {
        group,
        position: { left: Math.max(0, left), top: coords.top - base.top, maxWidth: base.width },
      };
    });
    return { placements, rooms };
  }

  private isFolded({ range }: BadgeGroup): boolean {
    let folded = false;
    foldedRanges(this.view.state).between(range.from, range.to, (from, to) => {
      if (from <= range.from && range.to <= to) {
        folded = true;
        return false;
      }
    });
    return folded;
  }

  /**
   * Write phase: gives each group its greatest width and each anchor the room
   * of its groups, positions every badge group, and hides the groups whose
   * line has no layout. New rooms move the text around them, so the places
   * are measured again after it. The editor measures a limited number of
   * times for one change of the view, so one write settles all the sizes: a
   * new greatest width can wrap the badges of a group, and the rooms are read
   * after it.
   */
  private applyPositions(measure: BadgeMeasure): void {
    let { placements, rooms } = measure;
    let settled = true;
    if (this.limitWidths(placements)) {
      const anchored = this.measureAnchors();
      rooms = anchored.rooms;
      // The place of a group without an anchor needs the layout of the editor,
      // which the write phase cannot read.
      settled = placements.every(
        ({ group, position }) => position === null || anchored.positions.has(group),
      );
      placements = placements.map(({ group, position }) => ({
        group,
        position: anchored.positions.get(group) ?? position,
      }));
    }

    for (const [anchor, room] of rooms) {
      this.rooms.set(room.keys, { width: room.width, height: room.height });
      if (setAnchorRoom(anchor, room)) {
        settled = false;
      }
    }

    for (const { group, position } of placements) {
      if (position === null) {
        // A group that is not shown is still laid out: it goes back to the
        // corner of the layer, where it adds no scroll width.
        group.dom.classList.remove("positioned");
        group.dom.style.removeProperty("left");
        group.dom.style.removeProperty("top");
        continue;
      }

      group.dom.classList.add("positioned");
      group.dom.style.left = `${position.left}px`;
      group.dom.style.top = `${position.top}px`;
    }

    if (!settled) {
      this.view.requestMeasure(this.measureReq);
    }
  }

  /** Gives each placed group its greatest width. Whether one of them changed. */
  private limitWidths(placements: BadgePlacement[]): boolean {
    let changed = false;
    for (const { group, position } of placements) {
      if (position === null) {
        // The width of its last place can be wider than the editor is now. The
        // theme keeps a group without a place inside the layer.
        this.maxWidths.delete(group.dom);
        group.dom.style.removeProperty("max-width");
        continue;
      }
      // The number itself, not the style: the browser rounds the style, and a
      // width with many decimals would differ from it at every measure.
      if (this.maxWidths.get(group.dom) !== position.maxWidth) {
        this.maxWidths.set(group.dom, position.maxWidth);
        group.dom.style.maxWidth = `${position.maxWidth}px`;
        changed = true;
      }
    }
    return changed;
  }
}

const badgePlugin = ViewPlugin.fromClass(ReferenceDefinitionBadges, {
  decorations: (plugin) => plugin.anchors,
});

/**
 * Base styling for the badges: the label badge is subtle, the count badge is
 * always visible and clickable, and neither ever displays a computed number
 * for the reference itself.
 */
const badgeTheme = EditorView.baseTheme({
  ".reference-definition-badge-layer": {
    position: "absolute",
    inset: "0",
    zIndex: "2",
    pointerEvents: "none",
  },
  // A group without a place is laid out and not shown: the layer reads the
  // size of each group before it gives the group its place.
  ".reference-badge-group": {
    position: "absolute",
    left: "0",
    top: "0",
    display: "inline-flex",
    // A group narrower than its badges (`maxWidth`, a narrow line) puts the
    // count under the key, and a key longer than the line breaks in its badge.
    flexWrap: "wrap",
    gap: "0.35em",
    visibility: "hidden",
    // The size of a group does not depend on its place: without this a group
    // near the right edge of the layer would wrap its badges there. Neither
    // does a group without a place reach past the layer, where it would give
    // the editor a horizontal scroll.
    width: "max-content",
    maxWidth: "100%",
  },
  ".reference-badge-group.positioned": {
    visibility: "visible",
  },
  [`.${ANCHOR_CLASS}`]: {
    display: "inline-block",
    verticalAlign: "middle",
  },
  ".reference-definition-badge, .reference-count-badge": {
    display: "inline-block",
    padding: "0 0.35em",
    borderRadius: "3px",
    fontSize: "75%",
  },
  ".reference-definition-badge": {
    maxWidth: "100%",
    overflowWrap: "anywhere",
  },
  ".reference-count-badge": {
    whiteSpace: "nowrap",
    cursor: "pointer",
    pointerEvents: "auto",
  },
  "&light .reference-definition-badge": {
    backgroundColor: "rgba(120, 120, 120, 0.08)",
    border: "1px solid rgba(120, 120, 120, 0.22)",
    color: "#777777",
  },
  "&dark .reference-definition-badge": {
    backgroundColor: "rgba(200, 200, 200, 0.1)",
    border: "1px solid rgba(200, 200, 200, 0.22)",
    color: "#999999",
  },
  "&light .reference-count-badge": {
    backgroundColor: "rgba(28, 120, 176, 0.1)",
    border: "1px solid rgba(28, 120, 176, 0.3)",
    color: "#1c5f8a",
  },
  "&dark .reference-count-badge": {
    backgroundColor: "rgba(93, 173, 226, 0.15)",
    border: "1px solid rgba(93, 173, 226, 0.35)",
    color: "#9ecbe8",
  },
});

export const renderReferenceDefinitions = [badgePlugin, badgeTheme, badgesCarryOffers.of(true)];
