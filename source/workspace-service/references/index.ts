/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WorkspaceReferences
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The one owner of the cross-reference labels of the
 *                  workspaces: the documents that define each label and those
 *                  that refer to it. A text that a window has open counts
 *                  before that of its file. A document that changes replaces
 *                  its own part, and nothing else is read again.
 *
 * END HEADER
 */

import type { ShownReferences } from "@common/language-server/document-references";
import { LATEX_EXT } from "@common/util/file-extention-checks";
import type { NumberingContext } from "@dzack/pandoc-editor/references/reference-numbering";
import { texReferenceSnapshot } from "@dzack/pandoc-editor/references/tex-references";
import type {
  DocumentReferenceSnapshot,
  ReferenceOccurrence,
} from "@dzack/pandoc-editor/references/types";
import { hasExt, hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import type { WorkspaceDefinitions } from "source/app/util/flowmark-lint-context";
import { digest } from "../digest";
import type { DocumentTexts } from "../language-server/document-texts";
import type { ServiceConfig } from "../service-config";
import type { WorkspaceIndex } from "../workspace-index";
import { ReferenceTable } from "./reference-table";

type DefinitionsListener = (labels: string[], documentPath: string) => void;

export class WorkspaceReferences extends ReferenceTable implements WorkspaceDefinitions {
  /** The digests that were asked for since the definitions of their label changed. */
  private readonly digests = new Map<string, string>();
  private digestOfAll: string | undefined;
  private readonly definitionsListeners: DefinitionsListener[] = [];
  private readonly listeners: Array<() => void> = [];
  private readonly latexListeners: Array<() => void> = [];
  /** The open LaTeX files whose text changed since it was read here. */
  private readonly unread = new Set<string>();
  /** Whether a LaTeX document changed since its listeners heard of it. */
  private latexChanged = false;

  constructor(
    private readonly files: Pick<
      WorkspaceIndex,
      "onEvents" | "listedDescriptor" | "onUnlistedLatex" | "unlistedLatexFile"
    >,
    private readonly texts: Pick<DocumentTexts, "onChange" | "openPaths" | "openText">,
    private readonly config: Pick<ServiceConfig, "get" | "on">,
  ) {
    super();
    this.setTexTemplate(config.get("export.latexTemplate"));
    files.onEvents((events) => {
      this.follow(events.map((event) => ("path" in event ? event.path : event.descriptor.path)));
    });
    files.onUnlistedLatex((paths) => {
      this.follow(paths);
    });
    texts.onChange((filePath) => {
      if (hasExt(filePath, LATEX_EXT) && texts.openText(filePath) !== undefined) {
        this.unread.add(filePath);
      } else {
        this.follow([filePath]);
      }
    });
    config.on("update", (option) => {
      if (option === "zkn.linkFormat") {
        this.follow(texts.openPaths());
      } else if (option === "export.latexTemplate") {
        this.setTexTemplate(config.get("export.latexTemplate"));
        this.reportChange();
      }
    });
  }

  /**
   * Listens for labels whose definitions are not those from before, with the
   * document that changed them.
   */
  onDefinitionsChanged(listener: DefinitionsListener): void {
    this.definitionsListeners.push(listener);
  }

  /**
   * Listens for a change of what the documents define, number or refer to, or
   * of the Projects. A label that only moved in its text is no change.
   */
  onChanged(listener: () => void): void {
    this.listeners.push(listener);
  }

  /** Listens for a change of the LaTeX documents: of their files, or of the labels in them. */
  onLatexChanged(listener: () => void): void {
    this.latexListeners.push(listener);
  }

  /** What the present text at this path defines and refers to. */
  private read(filePath: string): DocumentReferenceSnapshot | undefined {
    const open = this.texts.openText(filePath);
    if (open !== undefined && hasMarkdownExt(filePath)) {
      return open.references(this.config.get("zkn.linkFormat"));
    }
    if (open !== undefined && hasExt(filePath, LATEX_EXT)) {
      return texReferenceSnapshot(filePath, open.text.toString());
    }
    const descriptor =
      this.files.listedDescriptor(filePath) ?? this.files.unlistedLatexFile(filePath);
    return descriptor?.type === "file" || descriptor?.type === "code"
      ? descriptor.references
      : undefined;
  }

  /**
   * Reads the open LaTeX files that changed. A change of their text is read
   * when an answer needs it (the uses of a label, the counts that a document
   * shows, or the lint that an editor asks for after a pause), and not for
   * each key.
   */
  readOpenLatex(): void {
    const paths = [...this.unread];
    this.unread.clear();
    this.follow(paths);
  }

  override documentsNaming(labels: string[]): string[] {
    this.readOpenLatex();
    return super.documentsNaming(labels);
  }

  override occurrencesOf(label: string): ReferenceOccurrence[] {
    this.readOpenLatex();
    return super.occurrencesOf(label);
  }

  override numberingContext(
    ...args: Parameters<ReferenceTable["numberingContext"]>
  ): NumberingContext {
    this.readOpenLatex();
    return super.numberingContext(...args);
  }

  override shownBy(snapshot: DocumentReferenceSnapshot): ShownReferences {
    this.readOpenLatex();
    return super.shownBy(snapshot);
  }

  /** Takes the references of the present texts, and the Projects, at these paths. */
  private follow(paths: Iterable<string>): void {
    let changed = false;
    for (const filePath of paths) {
      const descriptor = this.files.listedDescriptor(filePath);
      const project = descriptor?.type === "directory" ? descriptor.settings.project : null;
      changed =
        this.setProject(
          filePath,
          project ? { files: project.files, texTemplate: project.templates.tex } : undefined,
        ) || changed;
      changed = this.followText(filePath) || changed;
    }
    if (changed) {
      this.reportChange();
    }
    if (this.latexChanged) {
      this.latexChanged = false;
      for (const listener of this.latexListeners) {
        listener();
      }
    }
  }

  private reportChange(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private followText(filePath: string): boolean {
    const previous = this.snapshots.get(filePath);
    const snapshot = this.read(filePath);
    if (snapshot === previous) {
      return false;
    }
    const labels = [
      ...new Set(
        [previous, snapshot].flatMap((part) =>
          part === undefined
            ? []
            : [...part.definitions, ...part.misnamed, ...part.texLabels].map(({ key }) => key),
        ),
      ),
    ];
    const before = labels.map((label) => this.definitionsDigest(label));
    const changed = this.setDocument(filePath, snapshot);
    this.latexChanged ||= changed.latex;
    if (changed.definitions) {
      for (const label of labels) {
        this.digests.delete(label);
      }
      const redefined = labels.filter(
        (label, index) => this.definitionsDigest(label) !== before[index],
      );
      if (redefined.length > 0) {
        this.digestOfAll = undefined;
        for (const listener of this.definitionsListeners) {
          listener(redefined, filePath);
        }
      }
    }
    return changed.definitions || changed.citations || changed.numbers;
  }

  /**
   * A digest of the documents that define a label, of the terms that they give,
   * of the documents that give a block this label with an unknown prefix, and
   * of whether TeX gives the label.
   */
  definitionsDigest(label: string): string {
    let value = this.digests.get(label);
    if (value === undefined) {
      const sites = [...(this.sites.get(label) ?? [])].sort();
      value = digest([
        sites,
        [...new Set(sites)].map((site) =>
          (this.snapshots.get(site)?.definitions ?? [])
            .filter((definition) => definition.key === label)
            .map((definition) => definition.terms?.map((form) => form.selector) ?? null),
        ),
        [...(this.misnamed.get(label) ?? [])].sort(),
        this.texLabels.has(label),
      ]);
      this.digests.set(label, value);
    }
    return value;
  }

  /**
   * A digest of each label and its definitions. Flowmark gets all labels for
   * a document with a reference to none of them, and names the near ones.
   */
  allDefinitionsDigest(): string {
    this.digestOfAll ??= digest(
      [...this.sites.keys()].sort().map((key) => [key, this.definitionsDigest(key)]),
    );
    return this.digestOfAll;
  }
}
