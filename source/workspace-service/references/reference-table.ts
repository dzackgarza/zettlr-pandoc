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

import {
  type DefinitionMatches,
  type DefinitionQuery,
  isCurrentProjectDefinition,
  type ShownReferences,
} from "@common/language-server/document-references";
import { DefinitionSearch } from "@common/util/definition-search";
import { numberingScheme } from "@dzack/pandoc-editor/references/numbering-scheme";
import {
  type CompletionInsertionAffordance,
  completionAffordanceFor,
  computeAppendAndContinuePlan,
  computeProjectReferenceStatus,
  containingRoot,
  projectRelativePath,
} from "@dzack/pandoc-editor/references/project-reference-status";
import {
  type DocumentNumbers,
  NumberCounters,
  type PrintedReference,
} from "@dzack/pandoc-editor/references/reference-numbering";
import type {
  DocumentReferenceSnapshot,
  MisnamedLabel,
  ProjectReferenceStatus,
  ProjectRootSpec,
  ReferenceDefinition,
  ReferenceOccurrence,
} from "@dzack/pandoc-editor/references/types";
import { pathDirname, resolvePath } from "@dzack/pandoc-editor/util/renderer-path-polyfill";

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

function sameTexLabels(
  a: DocumentReferenceSnapshot | undefined,
  b: DocumentReferenceSnapshot | undefined,
): boolean {
  const named = (snapshot: DocumentReferenceSnapshot | undefined): string =>
    JSON.stringify([
      snapshot?.texLabels.map(({ key }) => key) ?? [],
      snapshot?.texInputs?.toSorted() ?? [],
    ]);
  return named(a) === named(b);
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
  /** The documents that give each label in TeX, where only a reference in TeX finds it. */
  readonly texLabels = new Map<string, string[]>();
  /** What the text of each document defines and refers to. */
  readonly snapshots = new Map<string, DocumentReferenceSnapshot>();
  /** The count of the references of each document to each label. */
  private readonly citing = new Map<string, Map<string, number>>();
  /** The LaTeX files that each LaTeX file is one document with, until an inclusion changes. */
  private latexDocuments: Map<string, ReadonlySet<string>> | undefined;
  private readonly roots = new Map<string, ProjectRootSpec>();
  /** The LaTeX template of the settings, which prints a document without one of its own. */
  private texTemplate = "";
  /**
   * The numbers of each document of a PDF, by the root of the Project or by
   * the path of a document that is printed alone. They are counted when an
   * editor asks for them.
   */
  private readonly numbersOfPdfs = new Map<string, Map<string, DocumentNumbers>>();
  /** The definitions as an author searches them, until a document changes. */
  private definitionSearch: DefinitionSearch | undefined;

  /**
   * Takes what the text of a document defines and refers to now; undefined
   * when there is no such document. The answer says which part differs from
   * before; a label that only moved in its text is no difference.
   */
  setDocument(
    documentPath: string,
    snapshot: DocumentReferenceSnapshot | undefined,
  ): { definitions: boolean; citations: boolean; numbers: boolean } {
    const previous = this.snapshots.get(documentPath);
    this.definitionSearch = undefined;
    if (snapshot === undefined) {
      this.snapshots.delete(documentPath);
    } else {
      this.snapshots.set(documentPath, snapshot);
    }

    const definitions =
      !sameDefinitions(previous?.definitions ?? [], snapshot?.definitions ?? []) ||
      !sameMisnamed(previous?.misnamed ?? [], snapshot?.misnamed ?? []) ||
      !sameTexLabels(previous, snapshot);
    if (definitions) {
      if (previous?.texInputs !== undefined || snapshot?.texInputs !== undefined) {
        this.latexDocuments = undefined;
      }
      moveSite(this.texLabels, documentPath, previous?.texLabels ?? [], snapshot?.texLabels ?? []);
      moveSite(this.sites, documentPath, previous?.definitions ?? [], snapshot?.definitions ?? []);
      moveSite(this.misnamed, documentPath, previous?.misnamed ?? [], snapshot?.misnamed ?? []);
    }

    const numbers = JSON.stringify(previous?.numbered) !== JSON.stringify(snapshot?.numbered);
    if (numbers) {
      this.numbersOfPdfs.delete(this.printingRoot(documentPath)?.rootPath ?? documentPath);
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
    return { definitions, citations, numbers };
  }

  /** Takes the Project in a folder. Returns whether it differs from before. */
  setProject(rootPath: string, project: Omit<ProjectRootSpec, "rootPath"> | undefined): boolean {
    const root = project && { rootPath, ...project };
    if (JSON.stringify(this.roots.get(rootPath)) === JSON.stringify(root)) {
      return false;
    }
    if (root === undefined) {
      this.roots.delete(rootPath);
    } else {
      this.roots.set(rootPath, root);
    }
    this.numbersOfPdfs.clear();
    return true;
  }

  /** Takes the LaTeX template of the settings. */
  setTexTemplate(template: string): void {
    this.texTemplate = template;
    this.numbersOfPdfs.clear();
  }

  /** The definition of a label that has exactly one. */
  definitionOf(label: string): ReferenceDefinition | undefined {
    const sites = this.sites.get(label);
    return sites?.length === 1
      ? this.snapshots.get(sites[0])?.definitions.find(({ key }) => key === label)
      : undefined;
  }

  /**
   * The LaTeX files that are one document with a LaTeX file, by the `\input`
   * and the `\include` of each, as LaTeX reads them: from the folder of the
   * main file, which is that of the file itself or one above it.
   */
  private latexDocumentOf(documentPath: string): ReadonlySet<string> {
    if (this.latexDocuments === undefined) {
      const documents = new Map<string, Set<string>>();
      const files = [...this.snapshots.values()].filter(({ texInputs }) => texInputs !== undefined);
      for (const { documentPath: file } of files) {
        documents.set(file, new Set([file]));
      }
      for (const { documentPath: file, texInputs = [] } of files) {
        for (const input of texInputs) {
          const included = this.includedFile(file, input, documents);
          const parts = documents.get(file);
          const others = included === undefined ? undefined : documents.get(included);
          if (parts === undefined || others === undefined || parts === others) {
            continue;
          }
          for (const part of others) {
            parts.add(part);
            documents.set(part, parts);
          }
        }
      }
      this.latexDocuments = documents;
    }
    return this.latexDocuments.get(documentPath) ?? new Set();
  }

  private includedFile(
    file: string,
    input: string,
    files: ReadonlyMap<string, unknown>,
  ): string | undefined {
    for (let folder = pathDirname(file); ; folder = pathDirname(folder)) {
      const named = resolvePath(folder, input);
      const found = [named, `${named}.tex`].find((candidate) => files.has(candidate));
      if (found !== undefined || folder === pathDirname(folder)) {
        return found;
      }
    }
  }

  /**
   * The LaTeX files that give a label in the LaTeX document of a file. With
   * one, each reference to the label in that document finds it there, and none
   * finds a block of a Markdown document: such a file is a paper of its own,
   * or the output of an export. A Markdown document is in no LaTeX document.
   */
  ownLabelSites(documentPath: string, label: string): string[] {
    const sites = this.texLabels.get(label);
    if (sites === undefined || this.snapshots.get(documentPath)?.texInputs === undefined) {
      return [];
    }
    const document = this.latexDocumentOf(documentPath);
    return [...new Set(sites)].filter((site) => document.has(site));
  }

  /** The documents that refer to a label, with the count of their references to it. */
  private citationsOf(label: string): Array<[documentPath: string, count: number]> {
    return [...(this.citing.get(label) ?? [])].filter(
      ([documentPath]) => this.ownLabelSites(documentPath, label).length === 0,
    );
  }

  /** The number of the references to a label in all documents. */
  citationCount(label: string): number {
    return this.citationsOf(label).reduce((sum, [, count]) => sum + count, 0);
  }

  /** The documents that define one of these labels or refer to it. */
  documentsNaming(labels: string[]): string[] {
    return [
      ...new Set(
        labels.flatMap((label) => [
          ...(this.sites.get(label) ?? []),
          ...(this.texLabels.get(label) ?? []),
          ...(this.citing.get(label)?.keys() ?? []),
        ]),
      ),
    ];
  }

  /**
   * The definitions that match a query: those of the file at `citingPath` and
   * of its Project first, and each of the two groups with the best match first.
   */
  searchDefinitions(
    { text, matches, limit }: DefinitionQuery,
    citingPath: string | undefined,
  ): DefinitionMatches {
    this.definitionSearch ??= new DefinitionSearch(
      [...this.snapshots.values()].flatMap(({ definitions }) => definitions),
    );
    return this.rankDefinitions(this.definitionSearch, { text, matches, limit }, citingPath);
  }

  /**
   * The answer of `searchDefinitions` with the definitions that the documents
   * at `paths` have now, or undefined when it is the same. A definition comes
   * before another whatever the others are, so the best matches are among the
   * best so far and these.
   */
  extendDefinitions(
    query: DefinitionQuery,
    citingPath: string | undefined,
    { definitions, total }: DefinitionMatches,
    paths: ReadonlySet<string>,
  ): DefinitionMatches | undefined {
    const others = definitions
      .map(({ definition }) => definition)
      .filter(({ documentPath }) => !paths.has(documentPath));
    const search = new DefinitionSearch([
      ...others,
      ...[...paths].flatMap((documentPath) => this.snapshots.get(documentPath)?.definitions ?? []),
    ]);
    const found = this.rankDefinitions(search, query, citingPath);
    return others.length === definitions.length && found.total === others.length
      ? undefined
      : { definitions: found.definitions, total: total - definitions.length + found.total };
  }

  private rankDefinitions(
    search: DefinitionSearch,
    { text, matches, limit }: DefinitionQuery,
    citingPath: string | undefined,
  ): DefinitionMatches {
    const found = matches === "label" ? search.byLabel(text) : search.byBlock(text);
    const statuses = new Map<string, ProjectReferenceStatus>();
    const statusOf = (documentPath: string): ProjectReferenceStatus | undefined => {
      if (citingPath !== undefined && !statuses.has(documentPath)) {
        statuses.set(documentPath, this.projectStatus(documentPath, citingPath));
      }
      return statuses.get(documentPath);
    };
    const { current = [], other = [] } = Object.groupBy(
      found.map((definition) => ({
        definition,
        projectStatus: statusOf(definition.documentPath),
      })),
      (listed) => (isCurrentProjectDefinition(listed) ? "current" : "other"),
    );
    return { definitions: [...current, ...other].slice(0, limit), total: found.length };
  }

  /** The references to a label, in the order of the documents. */
  occurrencesOf(label: string): ReferenceOccurrence[] {
    const documents = new Map(this.citationsOf(label));
    return documents.size === 0
      ? []
      : [...this.snapshots.values()]
          .filter(({ documentPath }) => documents.has(documentPath))
          .flatMap(({ occurrences }) => occurrences.filter(({ key }) => key === label));
  }

  /**
   * The answer of `occurrencesOf` with the references that the documents at
   * `paths` have now, or undefined when it is the same.
   */
  extendOccurrences(
    label: string,
    occurrences: ReferenceOccurrence[],
    paths: ReadonlySet<string>,
  ): ReferenceOccurrence[] | undefined {
    const others = occurrences.filter(({ documentPath }) => !paths.has(documentPath));
    const added = this.citationsOf(label)
      .filter(([documentPath]) => paths.has(documentPath))
      .flatMap(([documentPath]) => this.snapshots.get(documentPath)?.occurrences ?? [])
      .filter(({ key }) => key === label);
    return others.length === occurrences.length && added.length === 0
      ? undefined
      : [...others, ...added];
  }

  /**
   * What a reference to each of these labels prints, for a label that has
   * exactly one definition. The text is empty where the PDF has no number.
   */
  numbersOf(labels: Iterable<string>): Map<string, PrintedReference> {
    const numbers = new Map<string, PrintedReference>();
    for (const label of labels) {
      const documentPath = this.definitionOf(label)?.documentPath;
      if (documentPath !== undefined) {
        numbers.set(
          label,
          this.numbersIn(documentPath)?.references.get(label) ?? { word: "", number: "" },
        );
      }
    }
    return numbers;
  }

  /** The numbers of the headings that the outline of a document lists. */
  headingNumbers(documentPath: string): string[] {
    const headings = this.numbersIn(documentPath)?.headings ?? [];
    return (this.snapshots.get(documentPath)?.numbered ?? [])
      .filter((element) => element.kind === "heading")
      .flatMap(({ unlisted }, index) => (unlisted === true ? [] : [headings[index]]));
  }

  /** The Project that prints a document in its PDF. */
  private printingRoot(documentPath: string): ProjectRootSpec | undefined {
    const root = containingRoot(documentPath, [...this.roots.values()]);
    return root?.files.includes(projectRelativePath(documentPath, root.rootPath)) === true
      ? root
      : undefined;
  }

  /** The files of a Project are one PDF, and each other document is a PDF alone. */
  private numbersIn(documentPath: string): DocumentNumbers | undefined {
    const root = this.printingRoot(documentPath);
    const pdf = root?.rootPath ?? documentPath;
    let numbers = this.numbersOfPdfs.get(pdf);
    if (numbers === undefined) {
      numbers = new Map();
      const counters = new NumberCounters(numberingScheme(root?.texTemplate || this.texTemplate));
      const separator = documentPath.charAt(pdf.length);
      const files = root?.files.map(
        (file) => root.rootPath + separator + file.replaceAll("/", separator),
      ) ?? [documentPath];
      for (const file of files) {
        const snapshot = this.snapshots.get(file);
        if (snapshot !== undefined && !numbers.has(file)) {
          numbers.set(file, counters.number(snapshot.numbered));
        }
      }
      this.numbersOfPdfs.set(pdf, numbers);
    }
    return numbers.get(documentPath);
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
