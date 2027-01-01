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
  type NumberedTarget,
  type NumberingContext,
  type PrintedReference,
  printedReference,
} from "@dzack/pandoc-editor/references/reference-numbering";
import type {
  DocumentReferenceSnapshot,
  LatexFile,
  MisnamedLabel,
  ProjectReferenceStatus,
  ProjectRootSpec,
  ReferenceDefinition,
  ReferenceOccurrence,
} from "@dzack/pandoc-editor/references/types";
import { LatexDocuments } from "./latex-documents";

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
    JSON.stringify(snapshot?.texLabels.map(({ key }) => key) ?? []);
  return named(a) === named(b);
}

/** Whether a file leads to the same other files of its LaTeX document. */
function sameLinks(a: LatexFile | undefined, b: LatexFile | undefined): boolean {
  const named = (latex: LatexFile | undefined): string =>
    JSON.stringify([latex?.inputs, latex?.main]);
  return named(a) === named(b);
}

/** Whether a reference in the LaTeX document of a file finds the same labels in it. */
function sameLatex(a: LatexFile | undefined, b: LatexFile | undefined): boolean {
  const found = (latex: LatexFile | undefined): string =>
    JSON.stringify([latex?.labels, latex?.isMain, latex?.externals]);
  return sameLinks(a, b) && found(a) === found(b);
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
  /** The LaTeX documents, until an inclusion changes. */
  private latex: LatexDocuments | undefined;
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
  ): { definitions: boolean; citations: boolean; numbers: boolean; latex: boolean } {
    const previous = this.snapshots.get(documentPath);
    this.definitionSearch = undefined;
    if (snapshot === undefined) {
      this.snapshots.delete(documentPath);
    } else {
      this.snapshots.set(documentPath, snapshot);
    }

    if (!sameLinks(previous?.latex, snapshot?.latex)) {
      this.latex = undefined;
    }
    const latex = !sameLatex(previous?.latex, snapshot?.latex);

    const definitions =
      !sameDefinitions(previous?.definitions ?? [], snapshot?.definitions ?? []) ||
      !sameMisnamed(previous?.misnamed ?? [], snapshot?.misnamed ?? []) ||
      !sameTexLabels(previous, snapshot);
    if (definitions) {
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
    return { definitions, citations, numbers, latex };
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

  /** Which LaTeX files are one document. */
  latexDocuments(): LatexDocuments {
    this.latex ??= new LatexDocuments(
      new Map(
        [...this.snapshots.values()].flatMap(({ documentPath, latex }) =>
          latex === undefined ? [] : [[documentPath, latex] as const],
        ),
      ),
    );
    return this.latex;
  }

  /**
   * The LaTeX files that give a label in the LaTeX document of a file. With
   * one, each reference to the label in that document finds it there, and none
   * finds a block of a Markdown document: such a file is a paper of its own,
   * or the output of an export. A Markdown document is in no LaTeX document.
   */
  ownLabelSites(documentPath: string, label: string): string[] {
    const sites = this.texLabels.get(label);
    if (sites === undefined || this.snapshots.get(documentPath)?.latex === undefined) {
      return [];
    }
    const { files } = this.latexDocuments().documentOf(documentPath);
    return [...new Set(sites)].filter((site) => files.has(site));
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
      if (this.definitionOf(label) !== undefined) {
        const target = this.targetOf(label)?.target;
        numbers.set(
          label,
          target === undefined ? { word: "", number: "" } : printedReference(target),
        );
      }
    }
    return numbers;
  }

  /** The number of a label that has exactly one definition, on something with a number. */
  private targetOf(label: string): { documentPath: string; target: NumberedTarget } | undefined {
    const documentPath = this.definitionOf(label)?.documentPath;
    const target =
      documentPath === undefined ? undefined : this.numbersIn(documentPath)?.references.get(label);
    return documentPath === undefined || target === undefined
      ? undefined
      : { documentPath, target };
  }

  /**
   * What the numbers of a part of a text come from: how far its PDF has
   * counted before `offset`, and the numbers of the labels that the part
   * refers to. A label is that of the text itself, or else the one that the
   * editor shows.
   *
   * @param   {DocumentReferenceSnapshot}  text    What the whole text defines and refers to
   * @param   {number}                     offset  Where the part begins
   * @param   {Iterable<string>}           labels  The labels that the part refers to
   */
  numberingContext(
    { documentPath, numbered, numberedAt }: DocumentReferenceSnapshot,
    offset: number,
    labels: Iterable<string>,
  ): NumberingContext {
    const { template, files } = this.pdfOf(documentPath);
    const counters = new NumberCounters(numberingScheme(template));
    const printed = new Map<string, NumberedTarget>();
    for (const file of files) {
      if (file === documentPath) {
        break;
      }
      for (const [label, target] of counters.number(this.snapshots.get(file)?.numbered ?? [])
        .references) {
        printed.set(label, printed.get(label) ?? target);
      }
    }
    const begun = numberedAt.findIndex((at) => at >= offset);
    const before = begun === -1 ? numbered.length : begun;
    const first = counters.number(numbered.slice(0, before)).references;
    const state = counters.state;
    const own = new Map([...counters.number(numbered.slice(before)).references, ...first]);

    const order = new Map(
      [...new Set([...printed.keys(), ...first.keys(), ...own.keys()])].map((label, index) => [
        label,
        index,
      ]),
    );
    const targets: NumberingContext["targets"] = {};
    for (const label of labels) {
      const inPdf = own.get(label) ?? printed.get(label);
      if (inPdf !== undefined) {
        targets[label] = { ...inPdf, place: order.get(label)! };
        continue;
      }
      const elsewhere = this.targetOf(label);
      if (elsewhere !== undefined) {
        const { rootPath = elsewhere.documentPath } =
          this.printingRoot(elsewhere.documentPath) ?? {};
        targets[label] = {
          ...elsewhere.target,
          // The numbers of two PDFs do not follow each other.
          scope: `${rootPath} ${elsewhere.target.scope}`,
          place: order.size + Object.keys(targets).length,
        };
      }
    }
    return { ...state, targets, template };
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

  /**
   * The PDF that prints a document: the files of its Project are one, and each
   * other document is one alone.
   */
  private pdfOf(documentPath: string): { pdf: string; template: string; files: string[] } {
    const root = this.printingRoot(documentPath);
    const pdf = root?.rootPath ?? documentPath;
    const separator = documentPath.charAt(pdf.length);
    return {
      pdf,
      template: root?.texTemplate || this.texTemplate,
      files: root?.files.map(
        (file) => root.rootPath + separator + file.replaceAll("/", separator),
      ) ?? [documentPath],
    };
  }

  private numbersIn(documentPath: string): DocumentNumbers | undefined {
    const { pdf, template, files } = this.pdfOf(documentPath);
    let numbers = this.numbersOfPdfs.get(pdf);
    if (numbers === undefined) {
      numbers = new Map();
      const counters = new NumberCounters(numberingScheme(template));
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
