/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:    The contract of the workspace index
 * CVM-Role:    Types
 * Maintainer:  D. Zack Garza
 * License:     GNU GPL v3
 *
 * Description: The commands of the channel `workspace-index`.
 *
 * END HEADER
 */

import type { IgnoreRuleSources } from "@common/util/ignore-rules";
import type { AnyDescriptor, DirectoryListing, YamlMapping } from "@dts/common/fsal";

export interface DocumentPreview {
  frontmatter: YamlMapping | null;
  /** The first lines of the text after the front matter. */
  opening: string;
}

export type WorkspaceIndexIPCContract = {
  "read-path-recursively": {
    request: { payload: string };
    response: string[];
  };
  /** A directory and each path below it that the application lists. */
  "list-directory": {
    request: { payload: string };
    response: DirectoryListing;
  };
  "read-directory": {
    request: { payload: string };
    response: AnyDescriptor[];
  };
  /** The descriptor of one path; a path that is not on disk rejects. */
  "get-descriptor": {
    request: { payload: string };
    response: AnyDescriptor;
  };
  /** The front matter and the first lines of a Markdown file, as they are on disk now. */
  "get-document-preview": {
    request: { payload: string };
    response: DocumentPreview;
  };
  /**
   * The descriptors of the paths that are on disk, in the order of the
   * request; the index logs each other path.
   */
  "get-descriptors": {
    request: { payload: string[] };
    response: AnyDescriptor[];
  };
  /**
   * The ignore rules the index lists with. It also sends them as the event
   * `fsal-ignore-rules` each time they change.
   */
  "get-ignore-rules": {
    request: { payload?: undefined };
    response: IgnoreRuleSources;
  };
  /** Replaces the rules file of an open workspace. */
  "set-workspace-ignore-rules": {
    request: { payload: { root: string; text: string } };
    response: void;
  };
  /** Hides one path with a rule in its workspace's rules file, or shows it again. */
  "set-path-ignored": {
    request: { payload: { path: string; isDirectory: boolean; ignored: boolean } };
    response: void;
  };
  /** The descriptor of each path of the open roots, after the first index. */
  "get-all-descriptors": {
    request: { payload?: undefined };
    response: AnyDescriptor[];
  };
  /** Loads a workspace that was missing; rejects while it still cannot be read. */
  "load-missing-workspace": {
    request: { payload: string };
    response: void;
  };
  /** The application wrote a file: its descriptor is made again when it is next asked for. */
  "file-written": {
    request: { payload: string };
    response: void;
  };
  /**
   * The application changed the text of files: the index has their new
   * descriptors when this is answered, before the watcher reports them.
   */
  "files-changed": {
    request: { payload: string[] };
    response: void;
  };
  /**
   * What describes a directory changed outside its workspace, where no
   * watcher sees it: a Quarto manifest that the directory is bound to.
   */
  "directory-changed": {
    request: { payload: string };
    response: void;
  };
  /**
   * A path was moved: the index lists it at its new path when this is
   * answered, and the ignore rules that name it follow it.
   */
  "path-moved": {
    request: { payload: { from: string; to: string } };
    response: void;
  };
  /** A path was removed: the index does not list it, and the ignore rules that name it go. */
  "path-removed": {
    request: { payload: string };
    response: void;
  };
};
