/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        citedKeys
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The keys that a citation names: labels of cross-references
 *                  and keys of a bibliography.
 *
 * END HEADER
 */

import type { EditorState } from "@codemirror/state";
import { citationKeyRanges, nodeToCiteItem } from "@dzack/pandoc-editor/parser/citation-parser";
import { semanticTerm } from "@dzack/pandoc-editor/references/semantic-term";
import {
  type ReferenceFamily,
  referenceFamilyOf,
  type SourceRange,
} from "@dzack/pandoc-editor/references/types";
import type { SyntaxNode } from "@lezer/common";

export interface CitedKey {
  key: string;
  /** The family of a label. Undefined for the key of a bibliography. */
  family: ReferenceFamily | undefined;
  /** The place of the `@key` or `@{key}` token in the text. */
  range: SourceRange;
}

/**
 * The keys of a Citation node, in the order of the text. A term names the
 * label that declares it.
 */
export function citedKeys(state: EditorState, citation: SyntaxNode): CitedKey[] {
  const raw = state.sliceDoc(citation.from, citation.to);
  const term = semanticTerm(raw);
  const ranges = citationKeyRanges(citation, raw, citation.from);
  return nodeToCiteItem(citation, raw, citation.from).items.map((item, index) => {
    const key = term?.owner ?? item.id;
    return { key, family: referenceFamilyOf(key), range: ranges[index] };
  });
}
