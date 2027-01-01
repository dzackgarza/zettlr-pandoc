/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Image files IPC contract
 * CVM-Role:        Types
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What a window asks about the files of the images that it
 *                  shows, and what it hears of them. A file is named by the
 *                  `safe-file://` URI that loads it.
 *
 * END HEADER
 */

/** The state of a file: it is another one after each write. `null` without a file. */
export type ImageFileVersion = string | null;

export type ImageFilesIPCContract = {
  /** The present version of the file. */
  version: { request: { payload: { uri: string } }; response: ImageFileVersion };
  /**
   * The present version, and an `image-file-changed` for each later one until
   * `unfollow` or the end of the page.
   */
  follow: { request: { payload: { uri: string } }; response: ImageFileVersion };
  unfollow: { request: { payload: { uri: string } }; response: void };
};

/** The file of a followed image has another version. */
export interface ImageFileChangedBroadcast {
  uri: string;
  version: ImageFileVersion;
}
