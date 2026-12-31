/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Types of a new file
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The type of the document that each item of File → New file…
 *                  makes, by the shortcut name that the item sends.
 *
 * END HEADER
 */

import { DocumentType } from "@dts/common/documents";
import type { WindowShortcutName } from "@dts/common/shortcut-names";

export const NEW_FILE_TYPES = {
  "new-file": DocumentType.Markdown,
  "new-tex-file": DocumentType.LaTeX,
  "new-yaml-file": DocumentType.YAML,
  "new-json-file": DocumentType.JSON,
} as const satisfies Partial<Record<WindowShortcutName, DocumentType>>;

export type NewFileShortcutName = keyof typeof NEW_FILE_TYPES;
