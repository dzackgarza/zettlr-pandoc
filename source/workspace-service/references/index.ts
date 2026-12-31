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

type DefinitionsListener = (labels: string[], documentPath: string) => void;

export class WorkspaceReferences implements WorkspaceDefinitions {
  /** The documents that define each label; one that defines it twice is there twice. */
  readonly sites = new Map<string, string[]>();
  /** What the text of each document defines and refers to. */
  readonly snapshots = new Map<string, DocumentReferenceSnapshot>();
  /** The digests that were asked for since the definitions of their label changed. */
  private readonly digests = new Map<string, string>();
  private digestOfAll: string | undefined;
  private readonly definitionsListeners: DefinitionsListener[] = [];

  constructor(
    private readonly files: Pick<WorkspaceIndex, "onEvents" | "listedDescriptor">,
    private readonly texts: Pick<DocumentTexts, "onChange" | "openPaths" | "openText">,
    private readonly config: Pick<ServiceConfig, "get" | "on">,
  ) {
    files.onEvents((events) => {
      for (const event of events) {
        this.follow("path" in event ? event.path : event.descriptor.path);
      }
    });
    texts.onChange((filePath) => {
      this.follow(filePath);
    });
    config.on("update", (option) => {
      if (option === "zkn.linkFormat") {
        for (const filePath of texts.openPaths()) {
          this.follow(filePath);
        }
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

  /** What the present text at this path defines and refers to. */
  private read(filePath: string): DocumentReferenceSnapshot | undefined {
    const open = hasMarkdownExt(filePath) ? this.texts.openText(filePath) : undefined;
    if (open !== undefined) {
      return open.references(this.config.get("zkn.linkFormat"));
    }
    const descriptor = this.files.listedDescriptor(filePath);
    return descriptor?.type === "file" ? descriptor.references : undefined;
  }

  /** Takes the references of the present text at this path. */
  private follow(filePath: string): void {
    const previous = this.snapshots.get(filePath);
    const snapshot = this.read(filePath);
    if (snapshot === previous) {
      return;
    }
    const labels = new Set(
      [previous, snapshot].flatMap((part) => part?.definitions.map(({ key }) => key) ?? []),
    );
    const before = new Map([...labels].map((label) => [label, this.definitionsDigest(label)]));

    for (const { key } of previous?.definitions ?? []) {
      const others = (this.sites.get(key) ?? []).filter((site) => site !== filePath);
      if (others.length === 0) {
        this.sites.delete(key);
      } else {
        this.sites.set(key, others);
      }
    }
    if (snapshot === undefined) {
      this.snapshots.delete(filePath);
    } else {
      this.snapshots.set(filePath, snapshot);
    }
    for (const { key } of snapshot?.definitions ?? []) {
      this.sites.set(key, [...(this.sites.get(key) ?? []), filePath]);
    }

    for (const label of labels) {
      this.digests.delete(label);
    }
    const changed = [...labels].filter(
      (label) => this.definitionsDigest(label) !== before.get(label),
    );
    if (changed.length > 0) {
      this.digestOfAll = undefined;
      for (const listener of this.definitionsListeners) {
        listener(changed, filePath);
      }
    }
  }

  /** A digest of the documents that define a label and of the terms that they give. */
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
