/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        referenceCompletion, resolveReferenceCompletion
 * CVM-Role:        Service
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Completes a cross-reference with the labels that the
 *                  documents of the workspace define. The excerpt of a
 *                  definition comes with the resolve request, since an editor
 *                  shows the one of the selected item only.
 *
 * END HEADER
 */

import { citationStart, wikilinkStart } from "@common/language-server/completion-start";
import { offsetAt, positionAt } from "@common/language-server/positions";
import type { ReferenceCompletionData } from "@common/language-server/reference-completion";
import type { CompletionInsertionAffordance } from "@dzack/pandoc-editor/references/project-reference-status";
import { referenceExcerpt } from "@dzack/pandoc-editor/references/reference-excerpt";
import { referenceFamilyDisplayName } from "@dzack/pandoc-editor/references/types";
import {
  type CompletionItem,
  type CompletionList,
  MarkupKind,
  type Position,
} from "vscode-languageserver-protocol";
import type { ReferenceTable } from "../references/reference-table";
import type { TextDocument } from "./text-document";

/**
 * The place of the labels of a document in the list: those of the document
 * itself first, then those of its Project, and last those that no export of
 * it resolves.
 */
const RANKS: Record<CompletionInsertionAffordance["kind"], number> = {
  insert: 1,
  "insert-with-append": 2,
  "insert-with-export-warning": 2,
  "disabled-another-project": 3,
};

export function referenceCompletion(
  { text }: Pick<TextDocument, "text">,
  position: Position,
  references: Pick<ReferenceTable, "snapshots" | "insertionAffordance">,
  activePath: string,
): CompletionList | null {
  const offset = offsetAt(text, position);
  const line = text.lineAt(offset);
  const lineBefore = line.text.slice(0, offset - line.from);
  const start = citationStart(lineBefore);
  if (start === null || wikilinkStart(lineBefore) !== null) {
    return null;
  }
  const itemsOf = (documentPath: string): CompletionItem[] => {
    const definitions = references.snapshots.get(documentPath)?.definitions ?? [];
    if (definitions.length === 0) {
      return [];
    }
    const affordance: CompletionInsertionAffordance = references.insertionAffordance(
      documentPath,
      activePath,
    );
    const rank = documentPath === activePath ? 0 : RANKS[affordance.kind];
    return definitions.map(({ key, family, title }, index) => {
      const type = referenceFamilyDisplayName(family);
      const data: ReferenceCompletionData = { documentPath, index, affordance };
      return {
        label: key,
        detail: title === undefined ? type : `${type} — ${title}`,
        sortText: `${rank} ${key}`,
        data,
      };
    });
  };
  return {
    isIncomplete: false,
    itemDefaults: {
      editRange: { start: positionAt(text, line.from + start), end: position },
    },
    items: [...references.snapshots.keys()].flatMap(itemsOf),
  };
}

/** The item with the excerpt of its definition, unless the document changed since the answer. */
export function resolveReferenceCompletion(
  item: CompletionItem,
  references: Pick<ReferenceTable, "snapshots">,
): CompletionItem {
  const { documentPath, index }: ReferenceCompletionData = item.data;
  const definition = references.snapshots.get(documentPath)?.definitions.at(index);
  return definition?.key === item.label
    ? {
        ...item,
        data: { ...item.data, texDefinitions: definition.texDefinitions },
        documentation: { kind: MarkupKind.Markdown, value: referenceExcerpt(definition) },
      }
    : item;
}
