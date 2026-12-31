/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        DefinitionIndex
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The cross-reference labels of the workspace as the lint
 *                  reads them: the documents that define each label and the
 *                  terms that each definition gives. A document that changes
 *                  replaces its own part, and the answer names the labels
 *                  whose definitions are now others.
 *
 * END HEADER
 */

import type { DocumentReferenceSnapshot } from "@dzack/pandoc-editor/references/types";
import type { WorkspaceDefinitions } from "source/app/util/flowmark-lint-context";
import { digest } from "./digest";

export class DefinitionIndex implements WorkspaceDefinitions {
  readonly sites = new Map<string, string[]>();
  readonly snapshots = new Map<string, DocumentReferenceSnapshot>();
  /** The digests that were asked for since the definitions of their label changed. */
  private readonly values = new Map<string, string>();
  private allLabels: string | undefined;

  /**
   * Takes the definitions of a document; undefined takes the document out.
   *
   * @return  The labels whose definitions are not those from before
   */
  set(documentPath: string, snapshot: DocumentReferenceSnapshot | undefined): string[] {
    const previous = this.snapshots.get(documentPath);
    const labels = new Set(
      [previous, snapshot].flatMap((part) => part?.definitions.map(({ key }) => key) ?? []),
    );
    const before = new Map([...labels].map((label) => [label, this.value(label)]));

    for (const definition of previous?.definitions ?? []) {
      const others = (this.sites.get(definition.key) ?? []).filter((site) => site !== documentPath);
      if (others.length === 0) {
        this.sites.delete(definition.key);
      } else {
        this.sites.set(definition.key, others);
      }
    }
    if (snapshot === undefined) {
      this.snapshots.delete(documentPath);
    } else {
      this.snapshots.set(documentPath, snapshot);
    }
    for (const definition of snapshot?.definitions ?? []) {
      this.sites.set(definition.key, [...(this.sites.get(definition.key) ?? []), documentPath]);
    }

    for (const label of labels) {
      this.values.delete(label);
    }
    const changed = [...labels].filter((label) => this.value(label) !== before.get(label));
    if (changed.length > 0) {
      this.allLabels = undefined;
    }
    return changed;
  }

  /** A digest of the definitions of one label. */
  value(label: string): string {
    let value = this.values.get(label);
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
      this.values.set(label, value);
    }
    return value;
  }

  /**
   * A digest of each label and its definitions. Flowmark gets all labels for
   * a document with a reference to none of them, and names the near ones.
   */
  allValue(): string {
    this.allLabels ??= digest([...this.sites.keys()].sort().map((key) => [key, this.value(key)]));
    return this.allLabels;
  }
}
