/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        showImageFile, showPreviewHtml
 * CVM-Role:        Utility Function
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The images of this window that are files. The browser
 *                  keeps an image under its URI, so the URI that loads a
 *                  file has the version of the file in its query, as the
 *                  resource path of an image in Obsidian has the time of its
 *                  modification. A view that stays shows each new version.
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import { sanitizedFragment } from "@dzack/pandoc-editor/util/sanitize-html";
import type { ImageFileVersion } from "source/app/service-providers/image-files/ipc-contract";

/** Gets the source of an image, or undefined when its file does not exist. */
type LoadImage = (source: string | undefined) => void;

interface ShownImageFile {
  views: Set<LoadImage>;
}

/** The last version that this window loaded of each file. */
const versions = new Map<string, ImageFileVersion>();
const shown = new Map<string, ShownImageFile>();
let listening = false;

function isFileUri(uri: string): boolean {
  return uri.startsWith("safe-file://");
}

function versionedUri(uri: string, version: ImageFileVersion): string | undefined {
  return version === null ? undefined : `${uri}?${version}`;
}

function receive(uri: string, version: ImageFileVersion): void {
  if (versions.get(uri) === version) {
    return;
  }
  versions.set(uri, version);
  for (const load of shown.get(uri)?.views ?? []) {
    load(versionedUri(uri, version));
  }
}

function listen(): void {
  if (!listening) {
    listening = true;
    window.ipc.on("image-file-changed", (_event, { uri, version }) => {
      receive(uri, version);
    });
  }
}

/**
 * Calls `load` with the source of the image: at once when this window showed
 * the image before, and again with each new version of its file. Returns the
 * end of this, for the view that goes away.
 */
export function showImageFile(uri: string, load: LoadImage): () => void {
  if (!isFileUri(uri)) {
    load(uri);
    return () => {};
  }
  const known = versions.get(uri);
  if (known !== undefined) {
    load(versionedUri(uri, known));
  }
  listen();
  const image = shown.get(uri) ?? { views: new Set() };
  image.views.add(load);
  if (!shown.has(uri)) {
    shown.set(uri, image);
    window.ipc.invoke("image-files", { command: "follow", payload: { uri } }).then(
      (version) => {
        receive(uri, version);
      },
      (error: unknown) => {
        reportError(`Could not follow the image ${uri}`, error);
        load(uri);
      },
    );
  }
  return () => {
    image.views.delete(load);
    if (image.views.size === 0 && shown.get(uri) === image) {
      shown.delete(uri);
      window.ipc
        .invoke("image-files", { command: "unfollow", payload: { uri } })
        .catch((error: unknown) => {
          reportError(`Could not give up the image ${uri}`, error);
        });
    }
  };
}

/**
 * Puts the HTML of a preview into `target`. Its images are the files as they
 * are now.
 */
export function showPreviewHtml(target: HTMLElement, html: string): void {
  const fragment = sanitizedFragment(html, "document");
  for (const image of fragment.querySelectorAll("img")) {
    const uri = image.getAttribute("src");
    if (uri === null || !isFileUri(uri)) {
      continue;
    }
    image.removeAttribute("src");
    window.ipc.invoke("image-files", { command: "version", payload: { uri } }).then(
      (version) => {
        // The browser shows the text of an image that it cannot load.
        image.src = versionedUri(uri, version) ?? uri;
      },
      (error: unknown) => {
        reportError(`Could not look at the image ${uri}`, error);
        image.src = uri;
      },
    );
  }
  target.replaceChildren(fragment);
}
