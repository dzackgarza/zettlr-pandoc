/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WorkspaceTags
 * CVM-Role:        Controller
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The tags of the workspaces: the documents that have each
 *                  one, and the colour and the description that the author
 *                  gives a tag. A document that changes replaces its own tags,
 *                  and a request reads what it asks for.
 *
 * END HEADER
 */

import PersistentDataContainer from "@common/modules/persistent-data-container";
import type { ProposedDocument } from "@dzack/pandoc-editor/references/workspace-edit-preview";
import { readDocumentFile } from "@providers/fsal/util/document-file";
import path from "path";
import _ from "underscore";
import type { MainProcess } from "../main-process";
import type { ServiceProvider } from "../service-provider";
import type { ServiceRegistry } from "../service-registry";
import type { WorkspaceIndex } from "../workspace-index";
import type { ColoredTag, TagUse, WorkspaceTagsIPCContract } from "./ipc-contract";
import replaceTags from "./replace-tags";

export class WorkspaceTags implements ServiceProvider {
  /** The tags of each document that has any. */
  private readonly tagsOf = new Map<string, string[]>();
  /** The documents that have each tag. */
  private readonly documentsWith = new Map<string, Set<string>>();
  /** The number of tags of all documents. */
  private uses = 0;
  private readonly container: PersistentDataContainer<ColoredTag[]>;
  private coloredTags: ColoredTag[] = [];

  constructor(
    main: Pick<MainProcess, "storeWriteFailed">,
    private readonly files: Pick<WorkspaceIndex, "onEvents" | "listedDescriptor" | "whenIndexed">,
    private readonly registry: Pick<ServiceRegistry, "handle" | "broadcast">,
    userData: string,
  ) {
    this.container = new PersistentDataContainer(
      path.join(userData, "tags.json"),
      "json",
      (file, failure) => {
        main.storeWriteFailed(file, failure);
      },
    );

    files.onEvents((events) => {
      this.follow(events.map((event) => ("path" in event ? event.path : event.descriptor.path)));
    });

    registry.handle("workspace-tags", {
      tags: async () => {
        await files.whenIndexed();
        return this.tags();
      },
      "rename-tag": async ({ payload }) => {
        await files.whenIndexed();
        return await this.renamed(payload);
      },
      "related-documents": async ({ payload: { filePath } }) => {
        await files.whenIndexed();
        return this.relatedDocuments(filePath);
      },
      "get-colored-tags": () => this.coloredTags,
      "set-colored-tags": ({ payload }) => {
        this.setColoredTags(payload);
      },
    });
  }

  async boot(): Promise<void> {
    if (await this.container.isInitialized()) {
      this.coloredTags = (await this.container.get()).filter((tag) => tag !== undefined);
    } else {
      await this.container.init([]);
    }
  }

  async shutdown(): Promise<void> {
    await this.container.shutdown();
  }

  /** The tags of the workspaces, the most used one first. */
  tags(): TagUse[] {
    return [...this.documentsWith]
      .map(([name, documents]) => ({
        name,
        count: documents.size,
        idf: this.weightOf(documents),
      }))
      .sort((a, b) => b.count - a.count);
  }

  /** The colour and the description of a tag, when the author gave it any. */
  coloredTag(name: string): ColoredTag | undefined {
    return this.coloredTags.find((tag) => tag.name === name);
  }

  private async renamed({
    oldName,
    newName,
    unsavedTexts,
  }: WorkspaceTagsIPCContract["rename-tag"]["request"]["payload"]): Promise<ProposedDocument[]> {
    // The index has the tags of the files on disk. An unsaved document can
    // have other tags.
    const documentPaths = new Set([
      ...(this.documentsWith.get(oldName) ?? []),
      ...Object.keys(unsavedTexts),
    ]);
    const proposed: ProposedDocument[] = [];
    for (const documentPath of documentPaths) {
      const source = unsavedTexts[documentPath] ?? (await readDocumentFile(documentPath)).text;
      const target = replaceTags(source, oldName, newName);
      if (target !== source) {
        proposed.push({ documentPath, source, target });
      }
    }
    return proposed;
  }

  private setColoredTags(tags: ColoredTag[]): void {
    this.coloredTags = _.uniq(
      tags.map(({ name, color, desc }) => ({ name, color, desc })),
      ({ name }) => name,
    );
    this.container.set(this.coloredTags);
    this.registry.broadcast("colored-tags-updated", this.coloredTags);
  }

  /** Takes the tags that the index of the files has at these paths now. */
  private follow(paths: string[]): void {
    let changed = false;
    for (const filePath of paths) {
      const known = this.tagsOf.get(filePath) ?? [];
      const descriptor = this.files.listedDescriptor(filePath);
      const tags = descriptor?.type === "file" ? descriptor.tags : [];
      if (_.isEqual(known, tags)) {
        continue;
      }
      changed = true;
      this.uses += tags.length - known.length;
      for (const name of known) {
        this.removeUse(name, filePath);
      }
      for (const name of tags) {
        this.addUse(name, filePath);
      }
      if (tags.length === 0) {
        this.tagsOf.delete(filePath);
      } else {
        this.tagsOf.set(filePath, tags);
      }
    }
    if (changed) {
      this.registry.broadcast("workspace-tags-changed");
    }
  }

  private addUse(name: string, filePath: string): void {
    const documents = this.documentsWith.get(name);
    if (documents === undefined) {
      this.documentsWith.set(name, new Set([filePath]));
    } else {
      documents.add(filePath);
    }
  }

  private removeUse(name: string, filePath: string): void {
    const documents = this.documentsWith.get(name);
    documents?.delete(filePath);
    if (documents?.size === 0) {
      this.documentsWith.delete(name);
    }
  }

  private weightOf(documents: Set<string>): number {
    return Math.log(this.uses / documents.size);
  }

  private relatedDocuments(
    filePath: string,
  ): WorkspaceTagsIPCContract["related-documents"]["response"] {
    const related = new Map<string, { path: string; tags: string[]; weight: number }>();
    for (const name of this.tagsOf.get(filePath) ?? []) {
      const documents = this.documentsWith.get(name) ?? new Set();
      const weight = this.weightOf(documents);
      for (const other of documents) {
        if (other === filePath) {
          continue;
        }
        const shared = related.get(other) ?? { path: other, tags: [], weight: 0 };
        shared.tags.push(name);
        shared.weight += weight;
        related.set(other, shared);
      }
    }
    return [...related.values()]
      .sort((a, b) => b.weight - a.weight)
      .map(({ path: other, tags }) => ({ path: other, tags }));
  }
}
