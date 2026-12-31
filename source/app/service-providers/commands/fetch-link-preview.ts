/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        fetchLinkPreview command
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This command fetches a small preview for a link
 *
 * END HEADER
 */

import { fetchLinkPreview, type LinkPreviewResult } from "@common/util/fetch-link-preview";
import { nativeImage } from "electron";
import path from "path";
import type { AppServiceContainer } from "source/app/app-service-container";
import { filePathOfUri } from "source/app/util/file-uri-path";
import ZettlrCommand from "./zettlr-command";

export default class FetchLinkPreview extends ZettlrCommand {
  constructor(app: AppServiceContainer) {
    super(app);
  }

  /**
   * Fetches a link preview for a given URL. Returns undefined if any error occurs.
   *
   * @param   {string}                                evt  The event
   * @param   {string}                                arg  The URL
   *
   * @return  {Promise<LinkPreviewResult|undefined>}       The result
   */
  async run(evt: string, arg: string): Promise<LinkPreviewResult | undefined> {
    const { editor } = this._app.config.getConfig();
    if (!editor.showLinkPreviews) {
      return undefined; // No link previews wanted
    }

    // Catch a set of links that we can't fetch a preview for
    if (arg.startsWith("mailto:")) {
      return undefined;
    }

    // Next, is it an absolute path to a file on the computer?
    arg = arg.startsWith("safe-file://") ? filePathOfUri(arg) : decodeURIComponent(arg);

    if (path.isAbsolute(arg)) {
      try {
        const descriptor = await this._app.fsal.describeFile(arg);
        const returnValue: LinkPreviewResult = {
          title: descriptor.name,
          summary: undefined,
          image: undefined,
        };

        if (descriptor.type === "code") {
          // For code files, preview the first ten lines
          const contents = await this._app.fsal.loadAnySupportedFile(arg);
          const lines = contents.split("\n");
          returnValue.summary = lines.slice(0, 10).join("\n");
        } else if (descriptor.type === "file") {
          // For Markdown files, the abstract of the front matter or the first
          // lines of the text.
          const { frontmatter, opening } = await this._app.workspaceService.invoke(
            "workspace-index",
            { command: "get-document-preview", payload: arg },
          );
          returnValue.summary =
            typeof frontmatter?.abstract === "string" ? frontmatter.abstract : opening;
        } else if (/\.(png|jpe?g)$/i.test(descriptor.name)) {
          // An image that nativeImage decodes: PNG and JPEG only
          const img = nativeImage.createFromPath(descriptor.path);
          if (!img.isEmpty()) {
            const { width, height } = img.getSize();
            returnValue.summary = `${width}x${height}px`;

            // Now resize so it's easier to load
            const small = height > width ? img.resize({ height: 100 }) : img.resize({ width: 100 });

            returnValue.image = small.toDataURL();
          }
        } // Else: Unsupported file, leave it at the title

        return returnValue;
      } catch (err: unknown) {
        return undefined;
      }
    }

    try {
      return await fetchLinkPreview(arg);
    } catch (err: unknown) {
      if (err instanceof Error) {
        this._app.log.verbose(
          `[Application] Could not fetch link preview for URL ${arg}: ${err.message}`,
        );
      }
      return undefined; // Silently swallow errors
    }
  }
}
