/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        WorkspaceLinks
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What the wikilinks of the open workspaces resolve to. It
 *                  follows the index of the files: a change of one file
 *                  changes the keys of that file only.
 *
 * END HEADER
 */

import type { MDFileDescriptor } from "@dts/common/fsal";
import { innermostRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import {
  WikilinkIndex,
  type WikilinkResolution,
} from "@dzack/pandoc-editor/util/wikilink-resolution";
import path from "path";
import type { ServiceConfig } from "./service-config";
import type { WorkspaceIndex } from "./workspace-index";

export class WorkspaceLinks {
  private readonly index = new WikilinkIndex();
  private readonly listeners: Array<() => void> = [];

  constructor(
    private readonly files: Pick<
      WorkspaceIndex,
      "onEvents" | "onIndexed" | "listedDescriptor" | "listedDescriptors"
    >,
    private readonly config: Pick<ServiceConfig, "get">,
  ) {
    files.onEvents((events) => {
      const paths = events.map((event) => ("path" in event ? event.path : event.descriptor.path));
      this.follow(new Set(paths));
    });
    // An index can list other roots, and a file can have another root then.
    files.onIndexed(() => {
      const listed = [...files.listedDescriptors()].map((descriptor) => descriptor.path);
      this.follow(new Set([...this.index.paths(), ...listed]));
    });
  }

  /** Listens for a change of the names that the links resolve by. */
  onChange(listener: () => void): void {
    this.listeners.push(listener);
  }

  /** Resolves the target of a wikilink, before its `#` and `|`, in the document at `sourcePath`. */
  resolve(target: string, sourcePath: string): WikilinkResolution {
    return this.index.resolve(target, sourcePath);
  }

  /** Takes what the index of the files has at these paths now. */
  private follow(paths: Iterable<string>): void {
    let changed = false;
    for (const filePath of paths) {
      const descriptor = this.files.listedDescriptor(filePath);
      changed =
        (descriptor?.type === "file" ? this.add(descriptor) : this.index.delete(filePath)) ||
        changed;
    }
    if (changed) {
      for (const listener of this.listeners) {
        listener();
      }
    }
  }

  /**
   * A file belongs to the innermost open workspace that contains it. A file
   * that is open on its own is its own workspace.
   */
  private add({ path: filePath, id, yamlTitle, aliases }: MDFileDescriptor): boolean {
    const { openWorkspaces } = this.config.get("app");
    const root = innermostRoot(filePath, openWorkspaces) ?? path.dirname(filePath);
    return this.index.set({ path: filePath, root, id, title: yamlTitle, aliases });
  }
}
