/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DocumentReferencesAnswers
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What one client shows of the references and citations
 *                  of its open documents. An answer about a document looks up
 *                  the labels that the document names and nothing else. The
 *                  client hears of a document again only when its answer
 *                  changes for another reason than its text.
 *
 * END HEADER
 */

import type { DocumentReferences } from "@common/language-server/document-references";
import { rangeAt } from "@common/language-server/positions";
import { DocumentReferencesRefresh } from "@common/language-server/refresh";
import type { Connection } from "vscode-languageserver";
import type { DocumentBibliographies } from "../citations/document-bibliographies";
import type { MainProcess } from "../main-process";
import type { WorkspaceReferences } from "../references";
import type { CitationReadings } from "../references/pandoc-citations";
import type { ServiceConfig } from "../service-config";
import type { ClientDocuments } from "./document-texts";
import type { TextDocument } from "./text-document";

/** A run of Pandoc over citations of a document. */
interface CitationRun {
  sources: ReadonlySet<string>;
  abort: AbortController;
}

export class DocumentReferencesAnswers {
  /** The last answer for each open document and the numbers of its headings, as JSON, by its path. */
  private readonly answers = new Map<string, { document: TextDocument; json: string }>();
  private readonly runs = new Map<string, CitationRun>();
  /** Why Pandoc did not read the citations of a text. A later text starts it again. */
  private readonly failures = new WeakMap<TextDocument, string>();

  constructor(
    private readonly connection: Pick<Connection, "sendNotification">,
    private readonly documents: ClientDocuments,
    private readonly references: Pick<WorkspaceReferences, "shownBy" | "headingNumbers">,
    private readonly citations: Pick<CitationReadings, "known" | "read">,
    private readonly bibliographies: Pick<DocumentBibliographies, "labelsOf">,
    private readonly config: Pick<ServiceConfig, "get">,
    private readonly main: Pick<MainProcess, "error">,
  ) {}

  async of(filePath: string): Promise<DocumentReferences> {
    const document = await this.documents.get(filePath);
    const labels = await this.bibliographies.labelsOf(document);
    this.readCitations(filePath, document);
    const answer = this.read(document, labels);
    this.answers.set(filePath, { document, json: this.shown(filePath, answer) });
    return answer;
  }

  /** The references of the workspace, the reading of a link or the library changed. */
  refresh(): void {
    for (const filePath of this.answers.keys()) {
      this.refreshOne(filePath);
    }
  }

  private refreshOne(filePath: string): void {
    this.sendIfChanged(filePath).catch((error: Error) => {
      this.main.error(`Could not read the references of ${filePath} again`, error);
    });
  }

  private async sendIfChanged(filePath: string): Promise<void> {
    const answer = this.answers.get(filePath);
    // The client asks again by itself after a change of the text.
    if (answer === undefined || this.documents.texts.get(filePath)?.document !== answer.document) {
      this.answers.delete(filePath);
      return;
    }
    const labels = await this.bibliographies.labelsOf(answer.document);
    // The client can have asked again meanwhile.
    if (
      this.answers.get(filePath) === answer &&
      answer.json !== this.shown(filePath, this.read(answer.document, labels))
    ) {
      this.answers.delete(filePath);
      void this.connection.sendNotification(DocumentReferencesRefresh, {
        uri: answer.document.uri,
      });
    }
  }

  /** The outline of the client shows the numbers of the headings. */
  private shown(filePath: string, answer: DocumentReferences): string {
    return JSON.stringify([answer, this.references.headingNumbers(filePath)]);
  }

  private read(
    document: TextDocument,
    labels: ReadonlyMap<string, string> | undefined,
  ): DocumentReferences {
    const linkFormat = this.config.get("zkn.linkFormat");
    const { definitions, numbers, terms, misnamed } = this.references.shownBy(
      document.references(linkFormat),
    );
    const { citations, unread } = this.citations.known(document.citationSources(linkFormat));
    return {
      definitions: definitions.map(({ key, range, citations: count }) => ({
        key,
        range: rangeAt(document.text, range.from, range.to),
        citations: count,
      })),
      numbers: [...numbers],
      terms: [...terms],
      misnamed: [...misnamed],
      ...(labels !== undefined && { labels: [...labels] }),
      ...(unread.length > 0
        ? { citationError: this.failures.get(document) }
        : labels !== undefined && { citations }),
    };
  }

  /** Has Pandoc read the citations of the text that it did not read before. */
  private readCitations(filePath: string, document: TextDocument): void {
    const sources = document.citationSources(this.config.get("zkn.linkFormat"));
    const { unread } = this.citations.known(sources);
    const running = this.runs.get(filePath);
    if (running !== undefined) {
      if (unread.length > 0 && unread.every((source) => running.sources.has(source))) {
        return;
      }
      running.abort.abort();
      this.runs.delete(filePath);
    }
    if (unread.length === 0 || this.failures.has(document)) {
      return;
    }
    const run: CitationRun = { sources: new Set(unread), abort: new AbortController() };
    this.runs.set(filePath, run);
    this.citations.read(unread, run.abort.signal).then(
      () => {
        this.runEnded(filePath, run);
      },
      (error: Error) => {
        if (this.runs.get(filePath) === run) {
          this.failures.set(document, error.message);
          this.main.error(`Pandoc could not read the citations of ${filePath}`, error);
        }
        this.runEnded(filePath, run);
      },
    );
  }

  private runEnded(filePath: string, run: CitationRun): void {
    if (this.runs.get(filePath) === run) {
      this.runs.delete(filePath);
      this.refreshOne(filePath);
    }
  }

  close(): void {
    for (const { abort } of this.runs.values()) {
      abort.abort();
    }
    this.runs.clear();
  }
}
