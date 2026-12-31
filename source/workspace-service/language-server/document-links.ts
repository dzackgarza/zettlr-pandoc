/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DocumentLinks
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The wikilinks of the documents of one client. The server
 *                  keeps what it answered for an open document, so it tells
 *                  the client when a change of the workspace makes that
 *                  answer wrong, and only then.
 *
 * END HEADER
 */

import { fileUriOf } from "@common/language-server/file-uri";
import { rangeAt } from "@common/language-server/positions";
import { DocumentLinkRefresh } from "@common/language-server/refresh";
import type { Connection, DocumentLink } from "vscode-languageserver";
import type { ServiceConfig } from "../service-config";
import type { WorkspaceLinks } from "../workspace-links";
import type { ClientDocuments } from "./document-texts";
import type { TextDocument } from "./text-document";

interface Answer {
  document: TextDocument;
  links: DocumentLink[];
}

function sameTargets(a: readonly DocumentLink[], b: readonly DocumentLink[]): boolean {
  return a.length === b.length && a.every(({ target }, index) => target === b[index].target);
}

export class DocumentLinks {
  /** The last answer for each open document, by its path. */
  private readonly answers = new Map<string, Answer>();

  constructor(
    private readonly connection: Pick<Connection, "sendNotification">,
    private readonly documents: ClientDocuments,
    private readonly links: Pick<WorkspaceLinks, "resolve">,
    private readonly config: Pick<ServiceConfig, "get">,
  ) {}

  /** One link for each wikilink. A link that names no document, or several, has no target. */
  async of(filePath: string): Promise<DocumentLink[]> {
    const document = await this.documents.get(filePath);
    const links = this.read(filePath, document);
    this.answers.set(filePath, { document, links });
    return links;
  }

  /** The names of the workspace or the reading of a link changed. */
  refresh(): void {
    for (const [filePath, { document, links }] of this.answers) {
      if (!this.documents.texts.has(filePath)) {
        this.answers.delete(filePath);
      } else if (!sameTargets(links, this.read(filePath, document))) {
        this.answers.delete(filePath);
        void this.connection.sendNotification(DocumentLinkRefresh, { uri: document.uri });
      }
    }
  }

  private read(filePath: string, document: TextDocument): DocumentLink[] {
    return document.wikilinks(this.config.get("zkn.linkFormat")).map(({ from, to, target }) => {
      const resolution = this.links.resolve(target, filePath);
      return {
        range: rangeAt(document.text, from, to),
        target: resolution.status === "resolved" ? fileUriOf(resolution.path) : undefined,
      };
    });
  }
}
