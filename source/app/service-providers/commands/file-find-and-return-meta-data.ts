/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        FileFindAndReturnMetaData command
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This command finds the absolute path of a file, and returns
 *                  the file's meta data
 *
 * END HEADER
 */

import { listedDocumentName } from "@common/util/document-title";
import type { FileNameDisplay } from "@dts/common/fsal";
import { type WikilinkResolution } from "@dzack/pandoc-editor/util/wikilink-resolution";
import { splitWikilinkTarget } from "@dzack/pandoc-editor/util/wikilink-target";
import type WorkspaceServiceProvider from "source/app/service-providers/workspace-service";
import ZettlrCommand from "./zettlr-command";

export interface FindFileAndReturnMetadataRequest {
  linkContents: string;
  /** The document that contains the link. */
  sourcePath: string;
}

export type FindFileAndReturnMetadataResult =
  | {
      status: "resolved";
      title: string;
      filePath: string;
      previewMarkdown: string;
      wordCount: number;
      modtime: number;
    }
  | Exclude<WikilinkResolution, { status: "resolved" }>;

/** The services that the command uses. */
export interface FileMetadataServices {
  workspaceService: Pick<WorkspaceServiceProvider, "invoke">;
  config: {
    get: () => { fileNameDisplay: FileNameDisplay; display: { markdownFileExtensions: boolean } };
  };
}

export default class FilePathFindMetaData extends ZettlrCommand<FileMetadataServices> {
  constructor(app: FileMetadataServices) {
    super(app);
  }

  /**
   * Resolves a wikilink and returns the preview of the document it names.
   */
  async run(
    evt: string,
    arg: FindFileAndReturnMetadataRequest,
  ): Promise<FindFileAndReturnMetadataResult> {
    const { target } = splitWikilinkTarget(arg.linkContents);
    const resolution = await this._app.workspaceService.invoke("workspace-links", {
      command: "resolve",
      payload: { target, sourcePath: arg.sourcePath },
    });
    if (resolution.status !== "resolved") {
      return resolution;
    }

    const descriptor = await this._app.workspaceService.invoke("workspace-index", {
      command: "get-descriptor",
      payload: resolution.path,
    });
    if (descriptor.type !== "file") {
      throw new Error(`The wikilink target ${resolution.path} is not a Markdown file`);
    }

    const { opening } = await this._app.workspaceService.invoke("workspace-index", {
      command: "get-document-preview",
      payload: descriptor.path,
    });

    const config = this._app.config.get();
    return {
      status: "resolved",
      // The name that the file manager lists for the target
      title: listedDocumentName(
        descriptor,
        config.fileNameDisplay,
        config.display.markdownFileExtensions,
      ),
      filePath: descriptor.path,
      previewMarkdown: opening,
      wordCount: descriptor.wordCount,
      modtime: descriptor.modtime,
    };
  }
}
