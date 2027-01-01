/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WorkspaceLinks
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The links of the open workspaces: which document a target
 *                  names, and which documents link to which. It follows the
 *                  index of the files: a change of one file changes what it
 *                  knows of that file only. It resolves a link when a request
 *                  needs it, and keeps the answer until a name changes.
 *
 * END HEADER
 */

import { type DocumentLabel, documentLabel, listedFileName } from "@common/util/document-title";
import { movedPath } from "@common/util/path-move";
import { extractASTNodes, markdownToAST } from "@dzack/pandoc-editor/markdown-utils/index";
import type { ZettelkastenLink } from "@dzack/pandoc-editor/markdown-utils/markdown-ast/index";
import { innermostRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import {
  fragmentHeadingIndex,
  type WikilinkDocument,
  WikilinkIndex,
  type WikilinkResolution,
} from "@dzack/pandoc-editor/util/wikilink-resolution";
import { splitWikilinkTarget } from "@dzack/pandoc-editor/util/wikilink-target";
import path from "path";
import _ from "underscore";
import type { DocumentTexts } from "../language-server/document-texts";
import type { ServiceConfig } from "../service-config";
import type { ServiceRegistry } from "../service-registry";
import type { WorkspaceIndex } from "../workspace-index";
import type { IndexedMarkdownFile } from "../workspace-index/indexed-file";
import {
  type ExportInput,
  namesAnInput,
  readExportInputs,
  type WikilinkExportMap,
  wikilinkExportMap,
} from "./export-map";
import type {
  FlowmarkWikilinkResolution,
  LinkedDocument,
  WikilinkEdge,
  WorkspaceLinksIPCContract,
} from "./ipc-contract";
import { type RetargetedDocument, retargetedDocuments } from "./retargeted-documents";

/** What the author can write a link to. */
export interface LinkTarget {
  /** The shortest text that names the document. */
  target: string;
  /** The name that the file manager lists. */
  name: string;
  /** What the file manager shows beside the name: the title or the file name. */
  addition?: string;
  /** What a link shows the reader for the document, whatever the lists show. */
  title: string;
  /** The Zettelkasten ID, or "" without one. */
  id: string;
}

/**
 * A file belongs to the innermost open workspace that contains it. A file
 * that is open on its own is its own workspace.
 */
function wikilinkDocumentOf(
  filePath: string,
  { id, yamlTitle, aliases }: IndexedMarkdownFile,
  openWorkspaces: string[],
): WikilinkDocument {
  const root = innermostRoot(filePath, openWorkspaces) ?? path.dirname(filePath);
  return { path: filePath, root, id, title: yamlTitle, aliases };
}

export class WorkspaceLinks {
  /** The Markdown documents of the index of the files, by path. */
  private readonly documents = new Map<string, IndexedMarkdownFile>();
  private readonly names = new WikilinkIndex();
  /** The resolved links of the documents that a request asked about. */
  private readonly edges = new Map<string, WikilinkEdge[]>();
  private readonly listeners: Array<() => void> = [];

  constructor(
    private readonly files: Pick<
      WorkspaceIndex,
      | "onEvents"
      | "onIndexed"
      | "listedDescriptor"
      | "listedDescriptors"
      | "findDescriptor"
      | "whenIndexed"
      | "isReading"
    >,
    private readonly texts: Pick<DocumentTexts, "get">,
    private readonly config: Pick<ServiceConfig, "get">,
    private readonly registry: Pick<ServiceRegistry, "handle" | "broadcast">,
  ) {
    files.onEvents((events) => {
      const paths = events.map((event) => ("path" in event ? event.path : event.descriptor.path));
      this.follow(new Set(paths));
    });
    // An index can list other roots, and a file can have another root then.
    files.onIndexed(() => {
      const listed = [...files.listedDescriptors()].map((descriptor) => descriptor.path);
      this.follow(new Set([...this.documents.keys(), ...listed]));
    });

    registry.handle("workspace-links", {
      resolve: async ({ payload: { target, sourcePath } }) => {
        await files.whenIndexed();
        return this.resolve(target, sourcePath);
      },
      "heading-line": async ({ payload }) => await this.headingLine(payload.path, payload.fragment),
      "related-documents": ({ payload: { filePath } }) => ({
        ...this.relatedDocuments(filePath),
        reading: files.isReading(),
      }),
      graph: async () => {
        await files.whenIndexed();
        return this.graph();
      },
      "written-targets": async ({ payload: { filePaths } }) => {
        await files.whenIndexed();
        return Object.fromEntries(
          filePaths
            .filter((filePath) => this.names.has(filePath))
            .map((filePath) => [filePath, this.names.canonical(filePath)]),
        );
      },
      "resolve-text": async ({ payload: { text, sourcePath } }) => {
        await files.whenIndexed();
        return this.resolveText(text, sourcePath);
      },
      "export-map": async ({ payload: { inputs } }) => {
        return await this.exportMap(inputs);
      },
      "retarget-links": async ({ payload }) => {
        await files.whenIndexed();
        return await this.retarget(payload);
      },
    });
  }

  /** Listens for a change of the names that the links resolve by. */
  onNamesChanged(listener: () => void): void {
    this.listeners.push(listener);
  }

  /** Resolves the target of a wikilink, before its `#` and `|`, in the document at `sourcePath`. */
  resolve(target: string, sourcePath: string): WikilinkResolution {
    return this.names.resolve(target, sourcePath);
  }

  /** Where the wikilinks of an export lead. It waits for the index only for a link that needs it. */
  private async exportMap(inputs: readonly ExportInput[]): Promise<WikilinkExportMap> {
    const read = readExportInputs(inputs, this.config.get("zkn.linkFormat"));
    if (read.some(({ links }) => links.some(({ target }) => target !== ""))) {
      const { openWorkspaces } = this.config.get("app");
      const descriptors = await Promise.all(
        read.map(async (input) => await this.files.findDescriptor(input.path)),
      );
      const documents = descriptors.flatMap((descriptor) =>
        descriptor?.type === "file"
          ? [wikilinkDocumentOf(descriptor.path, descriptor, openWorkspaces)]
          : [],
      );
      if (namesAnInput(read, documents)) {
        await this.files.whenIndexed();
      }
    }
    return wikilinkExportMap(read, this.names);
  }

  private async headingLine(filePath: string, fragment: string): Promise<number | null> {
    const document = await this.texts.get(filePath);
    const headings = document.headings(this.config.get("zkn.linkFormat"));
    const index = fragmentHeadingIndex(
      headings.map(({ text }) => ({ content: text })),
      fragment,
    );
    return index < 0 ? null : document.text.lineAt(headings[index].from).number;
  }

  /** Each document, and each target of a link that names no document yet. */
  linkTargets(): LinkTarget[] {
    const documents = [...this.documents.values()].map((descriptor) => {
      const { name, addition } = this.label(descriptor);
      return {
        target: this.names.canonical(descriptor.path),
        name,
        addition,
        title: descriptor.yamlTitle ?? descriptor.firstHeading ?? listedFileName(descriptor, false),
        id: descriptor.id,
      };
    });
    const unresolved = new Set<string>();
    for (const sourcePath of this.documents.keys()) {
      for (const { target, path: linked } of this.edgesOf(sourcePath)) {
        if (linked === undefined) {
          unresolved.add(target);
        }
      }
    }
    return [
      ...documents,
      ...[...unresolved].map((target) => ({ target, name: target, title: target, id: "" })),
    ];
  }

  private label(descriptor: IndexedMarkdownFile): DocumentLabel {
    return documentLabel(
      descriptor,
      this.config.get("fileNameDisplay"),
      this.config.get("display.markdownFileExtensions"),
    );
  }

  /** Takes what the index of the files has at these paths now. */
  private follow(paths: Iterable<string>): void {
    const { openWorkspaces } = this.config.get("app");
    let namesChanged = false;
    let linksChanged = false;
    for (const filePath of paths) {
      const known = this.documents.get(filePath);
      const descriptor = this.files.listedDescriptor(filePath);
      if (descriptor?.type !== "file") {
        this.documents.delete(filePath);
        this.edges.delete(filePath);
        namesChanged = this.names.delete(filePath) || namesChanged;
        continue;
      }
      this.documents.set(filePath, descriptor);
      if (!_.isEqual(known?.links, descriptor.links)) {
        this.edges.delete(filePath);
        linksChanged = true;
      }
      namesChanged =
        this.names.set(wikilinkDocumentOf(filePath, descriptor, openWorkspaces)) || namesChanged;
    }
    if (namesChanged) {
      this.edges.clear();
      for (const listener of this.listeners) {
        listener();
      }
    }
    if (namesChanged || linksChanged) {
      this.registry.broadcast("workspace-links-changed");
    }
  }

  /** The links of a document to other documents, in the order of its text. */
  private edgesOf(sourcePath: string): WikilinkEdge[] {
    const known = this.edges.get(sourcePath);
    if (known !== undefined) {
      return known;
    }
    const links = this.documents.get(sourcePath)?.links ?? [];
    const edges = links
      .map((link): WikilinkEdge => {
        const { target } = splitWikilinkTarget(link);
        const resolution = this.resolve(target, sourcePath);
        return { target, path: resolution.status === "resolved" ? resolution.path : undefined };
      })
      .filter((edge) => edge.path !== sourcePath);
    this.edges.set(sourcePath, edges);
    return edges;
  }

  private relatedDocuments(
    filePath: string,
  ): Omit<WorkspaceLinksIPCContract["related-documents"]["response"], "reading"> {
    const inbound = [...this.documents.keys()].filter((sourcePath) =>
      this.edgesOf(sourcePath).some((edge) => edge.path === filePath),
    );
    const outbound = this.edgesOf(filePath).flatMap((edge) =>
      edge.path === undefined ? [] : [edge.path],
    );
    return { inbound, outbound: [...new Set(outbound)] };
  }

  private graph(): LinkedDocument[] {
    return [...this.documents.values()].map((descriptor) => ({
      path: descriptor.path,
      name: this.label(descriptor).name,
      links: this.edgesOf(descriptor.path),
    }));
  }

  /** What a target names in the document at `sourcePath`, as Flowmark reads it. */
  flowmarkResolution(target: string, sourcePath: string): FlowmarkWikilinkResolution {
    const resolution = this.resolve(target, sourcePath);
    if (resolution.status !== "ambiguous") {
      return resolution;
    }
    const candidates = resolution.candidates.map((candidate) => ({
      path: candidate,
      canonical: this.names.canonical(candidate),
    }));
    return { status: "ambiguous", candidates };
  }

  /** What each wikilink target of `text` names, written in the document at `sourcePath`. */
  resolveText(text: string, sourcePath: string): Record<string, FlowmarkWikilinkResolution> {
    const ast = markdownToAST(text, null, this.config.get("zkn.linkFormat"));
    const resolutions: Record<string, FlowmarkWikilinkResolution> = {};
    for (const link of extractASTNodes(ast, "ZettelkastenLink") as ZettelkastenLink[]) {
      const { target } = splitWikilinkTarget(link.target);
      if (target !== "") {
        resolutions[target] ??= this.flowmarkResolution(target, sourcePath);
      }
    }
    return resolutions;
  }

  private async retarget({
    move,
    unsavedTexts,
  }: WorkspaceLinksIPCContract["retarget-links"]["request"]["payload"]): Promise<
    RetargetedDocument[]
  > {
    const { openWorkspaces } = this.config.get("app");
    const openWorkspacesAfter = openWorkspaces.map((root) => movedPath(root, move));
    return await retargetedDocuments(
      move,
      this.documents,
      this.names,
      (filePath, descriptor) => wikilinkDocumentOf(filePath, descriptor, openWorkspacesAfter),
      unsavedTexts,
      this.config.get("zkn.linkFormat"),
    );
  }
}
