/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The refresh notifications
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The notifications by which the server says that an
 *                  answer that it gave about a document is out of date for
 *                  another reason than a change of the text of that
 *                  document. The client asks again. The standard has such
 *                  messages for a few requests only, as requests to the
 *                  client.
 *
 * END HEADER
 */

import { NotificationType, type TextDocumentIdentifier } from "vscode-languageserver-protocol";

/** The links of the document resolve to other files. */
export const DocumentLinkRefresh = new NotificationType<TextDocumentIdentifier>(
  "zettlr/documentLink/refresh",
);

/** The labels, numbers or citations that the document shows are others. */
export const DocumentReferencesRefresh = new NotificationType<TextDocumentIdentifier>(
  "zettlr/documentReferences/refresh",
);
