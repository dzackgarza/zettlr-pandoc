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

import type { DocumentReferenceSnapshot } from "@dzack/pandoc-editor/references/types";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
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

  constructor(
    private readonly files: Pick<WorkspaceIndex, "onEvents" | "listedDescriptor">,
    private readonly texts: Pick<DocumentTexts, "onChange" | "openPaths" | "openText">,
    private readonly config: Pick<ServiceConfig, "get" | "on">,
  ) {
    super();
    this.setTexTemplate(config.get("export.latexTemplate"));
    files.onEvents((events) => {
      this.follow(events.map((event) => ("path" in event ? event.path : event.descriptor.path)));
    });
    texts.onChange((filePath) => {
      this.follow([filePath]);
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

  /** What the present text at this path defines and refers to. */
  private read(filePath: string): DocumentReferenceSnapshot | undefined {
    const open = hasMarkdownExt(filePath) ? this.texts.openText(filePath) : undefined;
    if (open !== undefined) {
      return open.references(this.config.get("zkn.linkFormat"));
    }
    const descriptor = this.files.listedDescriptor(filePath);
    return descriptor?.type === "file" ? descriptor.references : undefined;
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
          part === undefined ? [] : [...part.definitions, ...part.misnamed].map(({ key }) => key),
        ),
      ),
    ];
    const before = labels.map((label) => this.definitionsDigest(label));
    const changed = this.setDocument(filePath, snapshot);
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
   * and of the documents that give a block this label with an unknown prefix.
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
