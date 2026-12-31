/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ReferenceTable
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The documents that define each cross-reference label, those
 *                  that refer to it, and the Projects that give the labels
 *                  their numbers. A document that changes replaces its own
 *                  part; the table looks a label up when someone asks for it
 *                  and keeps no resolution. It imports nothing of Node, since
 *                  the visual tests put it in a page.
 *
 * END HEADER
 */

import type { ShownReferences } from "@common/language-server/document-references";
import {
  type CompletionInsertionAffordance,
  completionAffordanceFor,
  computeAppendAndContinuePlan,
  computeProjectReferenceStatus,
} from "@dzack/pandoc-editor/references/project-reference-status";
import {
  documentNumbers,
  familyOrdinals,
} from "@dzack/pandoc-editor/references/reference-numbering";
import type {
  DocumentReferenceSnapshot,
  MisnamedLabel,
  ProjectReferenceStatus,
  ProjectRootSpec,
  ReferenceDefinition,
  ReferenceOccurrence,
} from "@dzack/pandoc-editor/references/types";

function sameDefinitions(
  a: readonly ReferenceDefinition[],
  b: readonly ReferenceDefinition[],
): boolean {
  return (
    a.length === b.length &&
    a.every(
      ({ key, terms }, index) =>
        key === b[index].key && JSON.stringify(terms) === JSON.stringify(b[index].terms),
    )
  );
}

function sameMisnamed(a: readonly MisnamedLabel[], b: readonly MisnamedLabel[]): boolean {
  return (
    a.length === b.length &&
    a.every(({ key, corrected }, index) => key === b[index].key && corrected === b[index].corrected)
  );
}

/** Puts a document in the lists of the labels that it names now, and out of those from before. */
function moveSite(
  sites: Map<string, string[]>,
  documentPath: string,
  before: readonly { key: string }[],
  now: readonly { key: string }[],
): void {
  for (const { key } of before) {
    const others = (sites.get(key) ?? []).filter((site) => site !== documentPath);
    if (others.length === 0) {
      sites.delete(key);
    } else {
      sites.set(key, others);
    }
  }
  for (const { key } of now) {
    sites.set(key, [...(sites.get(key) ?? []), documentPath]);
  }
}

/** The keys that a document refers to, those with an unknown prefix among them. */
function citedKeys(snapshot: DocumentReferenceSnapshot | undefined): { key: string }[] {
  return snapshot === undefined
    ? []
    : [...snapshot.occurrences, ...snapshot.unknownPrefixes.map((key) => ({ key }))];
}

function countOf(keys: readonly { key: string }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { key } of keys) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function sameCounts(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
  return a.size === b.size && [...a].every(([key, count]) => b.get(key) === count);
}

export class ReferenceTable {
  /** The documents that define each label; one that defines it twice is there twice. */
  readonly sites = new Map<string, string[]>();
  /** The documents with a block that has each label, whose prefix no reference finds. */
  readonly misnamed = new Map<string, string[]>();
  /** What the text of each document defines and refers to. */
  readonly snapshots = new Map<string, DocumentReferenceSnapshot>();
  /** The count of the references of each document to each label. */
  private readonly citing = new Map<string, Map<string, number>>();
  private readonly roots = new Map<string, ProjectRootSpec>();
  /** Undefined after a change of the definitions or the Projects. */
  private numbersOfDocuments: Map<string, string> | undefined;

  /**
   * Takes what the text of a document defines and refers to now; undefined
   * when there is no such document. The answer says which part differs from
   * before; a label that only moved in its text is no difference.
   */
  setDocument(
    documentPath: string,
    snapshot: DocumentReferenceSnapshot | undefined,
  ): { definitions: boolean; citations: boolean } {
    const previous = this.snapshots.get(documentPath);
    if (snapshot === undefined) {
      this.snapshots.delete(documentPath);
    } else {
      this.snapshots.set(documentPath, snapshot);
    }

    const definitions =
      !sameDefinitions(previous?.definitions ?? [], snapshot?.definitions ?? []) ||
      !sameMisnamed(previous?.misnamed ?? [], snapshot?.misnamed ?? []);
    if (definitions) {
      this.numbersOfDocuments = undefined;
      moveSite(this.sites, documentPath, previous?.definitions ?? [], snapshot?.definitions ?? []);
      moveSite(this.misnamed, documentPath, previous?.misnamed ?? [], snapshot?.misnamed ?? []);
    }

    const cited = countOf(citedKeys(previous));
    const cites = countOf(citedKeys(snapshot));
    const citations = !sameCounts(cited, cites);
    if (citations) {
      for (const key of cited.keys()) {
        const documents = this.citing.get(key);
        documents?.delete(documentPath);
        if (documents?.size === 0) {
          this.citing.delete(key);
        }
      }
      for (const [key, count] of cites) {
        let documents = this.citing.get(key);
        if (documents === undefined) {
          documents = new Map();
          this.citing.set(key, documents);
        }
        documents.set(documentPath, count);
      }
    }
    return { definitions, citations };
  }

  /** Takes the files of the Project in a folder. Returns whether they differ from before. */
  setProject(rootPath: string, files: string[] | undefined): boolean {
    const previous = this.roots.get(rootPath);
    if (JSON.stringify(previous?.files) === JSON.stringify(files)) {
      return false;
    }
    if (files === undefined) {
      this.roots.delete(rootPath);
    } else {
      this.roots.set(rootPath, { rootPath, files });
    }
    this.numbersOfDocuments = undefined;
    return true;
  }

  /** The definition of a label that has exactly one. */
  definitionOf(label: string): ReferenceDefinition | undefined {
    const sites = this.sites.get(label);
    return sites?.length === 1
      ? this.snapshots.get(sites[0])?.definitions.find(({ key }) => key === label)
      : undefined;
  }

  /** The number of the references to a label in all documents. */
  citationCount(label: string): number {
    return [...(this.citing.get(label)?.values() ?? [])].reduce((sum, count) => sum + count, 0);
  }

  /** The documents that define one of these labels or refer to it. */
  documentsNaming(labels: string[]): string[] {
    return [
      ...new Set(
        labels.flatMap((label) => [
          ...(this.sites.get(label) ?? []),
          ...(this.citing.get(label)?.keys() ?? []),
        ]),
      ),
    ];
  }

  /** Each definition, in the order of the documents. */
  definitions(): ReferenceDefinition[] {
    return [...this.snapshots.values()].flatMap(({ definitions }) => definitions);
  }

  /** The references to a label, in the order of the documents. */
  occurrencesOf(label: string): ReferenceOccurrence[] {
    const documents = this.citing.get(label);
    return documents === undefined
      ? []
      : [...this.snapshots.values()]
          .filter(({ documentPath }) => documents.has(documentPath))
          .flatMap(({ occurrences }) => occurrences.filter(({ key }) => key === label));
  }

  /** The number of each of these labels that has exactly one definition. */
  numbersOf(labels: Iterable<string>): Map<string, string> {
    const ordinals = new Map<string, Map<string, number>>();
    const numbers = new Map<string, string>();
    for (const label of labels) {
      const documentPath = this.definitionOf(label)?.documentPath;
      if (documentPath === undefined) {
        continue;
      }
      let inDocument = ordinals.get(documentPath);
      if (inDocument === undefined) {
        const definitions = this.snapshots.get(documentPath)?.definitions ?? [];
        inDocument = familyOrdinals(
          definitions.filter(({ key }) => this.sites.get(key)?.length === 1),
        );
        ordinals.set(documentPath, inDocument);
      }
      numbers.set(label, `${this.documentNumber(documentPath)}.${inDocument.get(label)}`);
    }
    return numbers;
  }

  private documentNumber(documentPath: string): string | undefined {
    if (this.numbersOfDocuments === undefined) {
      const documents = new Set(
        [...this.sites.values()].flatMap((sites) => (sites.length === 1 ? sites : [])),
      );
      this.numbersOfDocuments = documentNumbers(documents, [...this.roots.values()]);
    }
    return this.numbersOfDocuments.get(documentPath);
  }

  projectStatus(definitionPath: string, activePath: string): ProjectReferenceStatus {
    return computeProjectReferenceStatus(definitionPath, activePath, [...this.roots.values()]);
  }

  /** What the insertion of a label of one document into another one does. */
  insertionAffordance(definitionPath: string, activePath: string): CompletionInsertionAffordance {
    return completionAffordanceFor(
      this.projectStatus(definitionPath, activePath),
      computeAppendAndContinuePlan(definitionPath, activePath, [...this.roots.values()]),
    );
  }

  /** What an editor shows of the references of a text. */
  shownBy({
    definitions,
    occurrences,
    unknownPrefixes,
  }: DocumentReferenceSnapshot): ShownReferences {
    const labels = new Set(occurrences.map(({ key }) => key));
    const terms = new Map<string, string>();
    for (const label of labels) {
      const forms = this.definitionOf(label)?.terms ?? [];
      const selectors = countOf(forms.map(({ selector }) => ({ key: selector })));
      for (const { selector, display } of forms) {
        if (selectors.get(selector) === 1) {
          terms.set(`${label}/${selector}`, display);
        }
      }
    }
    return {
      definitions: definitions.map(({ key, range }) => ({
        key,
        range,
        citations: this.citationCount(key),
      })),
      numbers: this.numbersOf(labels),
      terms,
      misnamed: new Map(
        unknownPrefixes.flatMap((label) => {
          const [site] = this.misnamed.get(label) ?? [];
          const block = this.snapshots.get(site)?.misnamed.find(({ key }) => key === label);
          return block === undefined ? [] : [[label, block.corrected] as const];
        }),
      ),
    };
  }
}
