/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ImageFiles
 * CVM-Role:        Service Provider
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Watches the files of the images that the windows show and
 *                  tells each window of a new version. Visual Studio Code
 *                  watches each image of an open Markdown preview the same
 *                  way. The `safe-file` protocol loads the file.
 *
 * END HEADER
 */

import { sendIPCMessage } from "@common/util/broadcast-ipc-message";
import { type InputLookup, lookUp } from "@dzack/tikz-render/input-lookups";
import { InputWatches } from "@dzack/tikz-render/input-watches";
import type LogProvider from "@providers/log";
import type { WebContents } from "electron";
import { filePathOfUri } from "../../util/file-uri-path";
import { handleInvokeChannel } from "../../util/handle-ipc-channel";
import ProviderContract from "../provider-contract";
import type { ImageFileVersion } from "./ipc-contract";

interface FollowedImage {
  /** What the last look at the file found. */
  lookup: Promise<InputLookup>;
  followers: Set<WebContents>;
  stopWatch: () => void;
}

function versionOf(lookup: InputLookup): ImageFileVersion {
  return lookup.lookup === "stat" ? lookup.stamp : lookup.lookup === "read" ? lookup.sha1 : null;
}

export default class ImageFiles extends ProviderContract {
  private readonly followed = new Map<string, FollowedImage>();
  private readonly pages = new WeakSet<WebContents>();
  private readonly watches: InputWatches;

  constructor(private readonly _logger: LogProvider) {
    super();
    this.watches = new InputWatches((error) => {
      this._logger.error(`[Image files] ${error.message}`, error);
    });

    handleInvokeChannel("image-files", {
      version: async (_event, { payload: { uri } }) =>
        versionOf(await lookUp("stat", filePathOfUri(uri))),
      follow: async ({ sender }, { payload: { uri } }) =>
        versionOf(await this.follow(uri, sender).lookup),
      unfollow: ({ sender }, { payload: { uri } }) => {
        this.unfollow(uri, sender);
      },
    });
  }

  private follow(uri: string, page: WebContents): FollowedImage {
    this.forgetAtEnd(page);
    const known = this.followed.get(uri);
    if (known !== undefined) {
      known.followers.add(page);
      return known;
    }
    const image: FollowedImage = {
      lookup: lookUp("stat", filePathOfUri(uri)),
      followers: new Set([page]),
      stopWatch: () => {},
    };
    this.followed.set(uri, image);
    this.watch(uri, image).catch((error: unknown) => {
      this._logger.error(`[Image files] Cannot watch ${uri}`, error);
    });
    return image;
  }

  /** Waits for the next version of the file, which the followers hear of. */
  private async watch(uri: string, image: FollowedImage): Promise<void> {
    const lookup = await image.lookup;
    if (this.followed.get(uri) !== image) {
      return;
    }
    const changed = async (): Promise<void> => {
      image.lookup = lookUp("stat", filePathOfUri(uri));
      const version = versionOf(await image.lookup);
      for (const page of image.followers) {
        sendIPCMessage(page, "image-file-changed", { uri, version });
      }
      await this.watch(uri, image);
    };
    image.stopWatch = this.watches.observe(
      [lookup],
      () => {
        changed().catch((error: unknown) => {
          this._logger.error(`[Image files] Cannot look at ${uri}`, error);
        });
      },
      () => {}, // The reason is in the log. The image stays as it is.
    );
  }

  private unfollow(uri: string, page: WebContents): void {
    const image = this.followed.get(uri);
    if (image?.followers.delete(page) === true && image.followers.size === 0) {
      image.stopWatch();
      this.followed.delete(uri);
    }
  }

  /** A page that is closed or loads again shows no image any longer. */
  private forgetAtEnd(page: WebContents): void {
    if (this.pages.has(page)) {
      return;
    }
    this.pages.add(page);
    const forget = (): void => {
      for (const uri of [...this.followed.keys()]) {
        this.unfollow(uri, page);
      }
    };
    page.on("destroyed", forget);
    page.on("did-navigate", forget);
    page.on("render-process-gone", forget);
  }

  async shutdown(): Promise<void> {
    this._logger.verbose("Image files shutting down ...");
    for (const { stopWatch } of this.followed.values()) {
      stopWatch();
    }
    this.followed.clear();
  }
}
