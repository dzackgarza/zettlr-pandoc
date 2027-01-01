/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        AnsweredReferences
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What the language server answers about the references of a
 *                  document, for an editor that has no server. The answers
 *                  come from the table that the server reads, over the
 *                  documents that a test gives.
 *
 * END HEADER
 */

import { type Extension, Text } from "@codemirror/state";
import type { CitationReading } from "@common/language-server/document-references";
import { fileUriOf } from "@common/language-server/file-uri";
import { positionAt } from "@common/language-server/positions";
import { completionsOf } from "@common/modules/language-client/completions";
import type { EditorReferences } from "@common/modules/language-client/document-workspace";
import type {
  DocumentReferenceSnapshot,
  ProjectRootSpec,
} from "@dzack/pandoc-editor/references/types";
import { languageDocument } from "source/common/modules/markdown-editor/plugins/language-document";
import {
  citationCompletion,
  withWorks,
} from "source/workspace-service/language-server/citation-completion";
import {
  referenceCompletion,
  resolveReferenceCompletion,
} from "source/workspace-service/language-server/reference-completion";
import { TextDocument } from "source/workspace-service/language-server/text-document";
import { ReferenceTable } from "source/workspace-service/references/reference-table";

export class AnsweredReferences {
  private readonly table = new ReferenceTable();

  /** @param  {CSLItem[]}  works  The works of the bibliography of each document */
  constructor(
    documents: DocumentReferenceSnapshot[],
    projects: ProjectRootSpec[] = [],
    private readonly works: CSLItem[] = [],
  ) {
    for (const document of documents) {
      this.table.setDocument(document.documentPath, document);
    }
    for (const { rootPath, ...project } of projects) {
      this.table.setProject(rootPath, project);
    }
  }

  private snapshot(documentPath: string): DocumentReferenceSnapshot {
    const snapshot = this.table.snapshots.get(documentPath);
    if (snapshot === undefined) {
      throw new Error(`The test gives no document ${documentPath}`);
    }
    return snapshot;
  }

  /**
   * Without citations, the answer is the one that comes while Pandoc reads
   * them. `labelSuffixes` are those of a citation style that prints labels.
   */
  of(
    documentPath: string,
    citations?: CitationReading[],
    labelSuffixes: ReadonlyMap<string, string> = new Map(),
  ): EditorReferences {
    return {
      ...this.table.shownBy(this.snapshot(documentPath)),
      labelSuffixes,
      citations: citations && new Map(citations.map((citation) => [citation.source, citation])),
    };
  }

  /**
   * The requests of an editor of the document, which has this text. Its other
   * requests get no answer, as when the text changes before one arrives.
   */
  requests(documentPath: string, text: () => Text = () => Text.empty): Extension {
    const unanswered = async (): Promise<undefined> => undefined;
    return languageDocument.of(() => ({
      diagnostics: unanswered,
      excerpt: unanswered,
      headings: unanswered,
      languageTool: unanswered,
      statistics: unanswered,
      tableOfContents: unanswered,
      completions: async (offset) => {
        const document = new TextDocument(fileUriOf(documentPath), 0, text());
        const position = positionAt(document.text, offset);
        const works = await citationCompletion(
          document,
          position,
          { worksOf: async () => this.works },
          "link|title",
        );
        return completionsOf(
          withWorks(referenceCompletion(document, position, this.table, documentPath), works),
          document.text,
          offset,
        );
      },
      resolveCompletion: async (item) => resolveReferenceCompletion(item, this.table),
      referenceDefinition: async (label) => {
        const definition = this.table.definitionOf(label);
        return definition === undefined
          ? null
          : {
              definition,
              projectStatus: this.table.projectStatus(definition.documentPath, documentPath),
            };
      },
    }));
  }
}
