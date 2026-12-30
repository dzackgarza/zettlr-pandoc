/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        TagClassesPlugin
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file contains a small plugin that applies a class of
 *                  the format `cm-zkn-tag-<tagName>` to each visible tag inside
 *                  a Markdown document.
 *
 * END HEADER
 */

import { type Extension, type Range } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import cssSafeString from "@dzack/pandoc-editor/util/css-safe-string";
import {
  syntaxTreeChanged,
  visitVisibleSyntaxNodes,
} from "@dzack/pandoc-editor/util/visible-syntax-nodes";

/**
 * This function returns a decoration set that wraps any found ZknTag with a
 * class that represents it: cm-zkn-tag-<tagName>. NOTE: This is purely
 * aesthetic and the plugin only looks at visible ranges.
 *
 * @param   {EditorView}                view        The view
 * @param   {Map<string, Decoration>}   tagCache    The tagCache for faster lookup
 *
 * @return  {DecorationSet}                         The built set
 */
function retrieveTagClasses(view: EditorView, tagCache: Map<string, Decoration>): DecorationSet {
  const decoRanges: Array<Range<Decoration>> = [];
  visitVisibleSyntaxNodes(view, (node) => {
    if (node.name !== "ZknTag") {
      return;
    }

    const mark = node.node.getChild("ZknTagMark");

    if (mark === null) {
      return false;
    }

    const tagName = view.state.sliceDoc(mark.to, node.to);
    const cssSafeTagName = cssSafeString(tagName);
    const cssClass = `cm-zkn-tag-${cssSafeTagName}`;

    const deco = tagCache.get(cssClass) ?? Decoration.mark({ class: cssClass });
    if (!tagCache.has(cssClass)) {
      tagCache.set(cssClass, deco);
    }

    decoRanges.push(deco.range(node.from, node.to));
  });

  return Decoration.set(decoRanges, true);
}

const tagClassesPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    tagDecorationCache: Map<string, Decoration>;

    constructor(view: EditorView) {
      this.tagDecorationCache = new Map();
      this.decorations = retrieveTagClasses(view, this.tagDecorationCache);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged || syntaxTreeChanged(update)) {
        this.decorations = retrieveTagClasses(update.view, this.tagDecorationCache);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  },
);

export function tagClasses(): Extension[] {
  return [tagClassesPlugin];
}
