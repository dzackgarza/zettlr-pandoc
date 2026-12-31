/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LinkProvider class
 * CVM-Role:        Service Provider
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Handles links back and forth
 *
 * END HEADER
 */

import broadcastIpcMessage from "@common/util/broadcast-ipc-message";
import { innermostRoot } from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import {
  type WikilinkDocument,
  WikilinkIndex,
  type WikilinkResolution,
} from "@dzack/pandoc-editor/util/wikilink-resolution";
import { splitWikilinkTarget } from "@dzack/pandoc-editor/util/wikilink-target";
import type LogProvider from "@providers/log";
import path from "path";
import { handleInvokeChannel } from "source/app/util/handle-ipc-channel";
import type { MDFileDescriptor } from "source/types/common/fsal";
import type { WikilinkEdge } from "source/workspace-service/links/ipc-contract";
import _ from "underscore";
import type ConfigProvider from "../config";
import ProviderContract from "../provider-contract";
import type WorkspaceServiceProvider from "../workspace-service";

/**
 * The copy of the links that the link completion of the editor and the lint
 * still read from the main process. Each other request about a link goes to
 * the workspace service (`source/workspace-service/links`).
 */
export default class LinkProvider extends ProviderContract {
  private _fileLinkDatabase: Map<string, string[]>;
  private _index: WikilinkIndex;
  /** What the index was built from: the comparison value of a reindex */
  private _indexEntries: WikilinkDocument[];

  constructor(
    private readonly _logger: LogProvider,
    private readonly _config: ConfigProvider,
    private readonly _service: Pick<WorkspaceServiceProvider, "invoke" | "on">,
  ) {
    super();

    this._fileLinkDatabase = new Map();
    this._index = new WikilinkIndex([]);
    this._indexEntries = [];

    handleInvokeChannel("link-provider", {
      "get-link-database": () => this.linkDatabase(),
      "get-link-targets": () => this.linkTargets(),
    });
  }

  public async boot(): Promise<void> {
    // Listen to state changes within the Workspaces Provider
    this._service.on("fsal-events", (events) => {
      // Only a Markdown file has links, and only a removal has no descriptor
      // that says what it was.
      const affectsLinks = events.some(
        (payload) => "path" in payload || payload.descriptor.type === "file",
      );
      if (!affectsLinks) {
        return;
      }
      this.update();
    });
    this._service.on("workspace-indexed", () => {
      this.update();
    });

    // Pull in the initial update, which waits for the index.
    this.update();
  }

  /** Reindexes the links, and tells the windows when they changed. */
  private update(): void {
    this.reindex()
      .then((changed) => {
        if (changed) {
          broadcastIpcMessage("links");
        }
      })
      .catch((err) =>
        this._logger.error(
          `[LinkProvider] Could not update the link database: ${err.message}`,
          err,
        ),
      );
  }

  /**
   * Reindexes the entire link database.
   *
   * @return  {Promise<boolean>}  True when the links or the index changed
   */
  public async reindex(): Promise<boolean> {
    const descriptors = (
      await this._service.invoke("workspace-index", { command: "get-all-descriptors" })
    ).filter((descriptor): descriptor is MDFileDescriptor => descriptor.type === "file");

    // A file belongs to the innermost open workspace that contains it; a file
    // opened on its own is its own workspace.
    const workspaces = this._config.get().app.openWorkspaces;
    const rootFor = (filePath: string): string => {
      return innermostRoot(filePath, workspaces) ?? path.dirname(filePath);
    };

    const links = new Map(descriptors.map((descriptor) => [descriptor.path, descriptor.links]));
    const entries: WikilinkDocument[] = descriptors.map((descriptor) => ({
      path: descriptor.path,
      root: rootFor(descriptor.path),
      id: descriptor.id,
      title: descriptor.yamlTitle,
      aliases: descriptor.aliases,
    }));
    // A save that changed no link, name, id, title or alias keeps the index.
    if (
      _.isEqual(entries, this._indexEntries) &&
      _.isEqual([...links], [...this._fileLinkDatabase])
    ) {
      return false;
    }

    this._fileLinkDatabase = links;
    this._indexEntries = entries;
    this._index = new WikilinkIndex(entries);
    return true;
  }

  /**
   * Shuts down the service provider
   * @return {Boolean} Returns true after successful shutdown
   */
  async shutdown(): Promise<void> {
    this._logger.verbose("Link provider shutting down ...");
  }

  /**
   * Resolves the target of a wikilink, before its `#` fragment and `|` label,
   * written in the document at `sourcePath`.
   */
  private resolve(target: string, sourcePath: string): WikilinkResolution {
    return this._index.resolve(target, sourcePath);
  }

  /** The index as it stands now; a later reindex does not change it. */
  get index(): WikilinkIndex {
    return this._index;
  }

  /**
   * Every file's links to other documents, each with the document it
   * resolves to.
   */
  private linkDatabase(): Record<string, WikilinkEdge[]> {
    const database: Record<string, WikilinkEdge[]> = {};
    for (const [sourcePath, links] of this._fileLinkDatabase) {
      database[sourcePath] = links
        .map((link) => {
          const { target } = splitWikilinkTarget(link);
          const resolution = this.resolve(target, sourcePath);
          return { target, path: resolution.status === "resolved" ? resolution.path : undefined };
        })
        .filter((edge) => edge.path !== sourcePath);
    }
    return database;
  }

  /** The written wikilink form of every file. */
  private linkTargets(): Record<string, string> {
    return Object.fromEntries(
      [...this._fileLinkDatabase.keys()].map((filePath) => [
        filePath,
        this._index.canonical(filePath),
      ]),
    );
  }
}
