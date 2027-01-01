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
import type {
  AnyDescriptor,
  DirectoryListing,
  ListedFile,
  ProjectDirDescriptor,
  YamlMapping,
} from "@dts/common/fsal";
import type { ProjectInfo } from "@dts/common/project-info";
import type { FileSearchQuery, SearchedFile } from "source/common/util/file-search";
import type { WorkspacesStatistics } from "./workspace-statistics";

export interface DocumentPreview {
  frontmatter: YamlMapping | null;
  /** The first lines of the text after the front matter. */
  opening: string;
}

/** Which listed paths a search of the workspaces looks for. */
export interface PathQuery {
  /** The words that a path must match, as the filter of the file manager reads them. */
  query: string;
  /** Whether only files match. */
  filesOnly: boolean;
}

export interface PathMatches {
  /** The paths that match. */
  matches: string[];
  /** The descriptors of the matches, and of each folder on the way to one. */
  descriptors: AnyDescriptor[];
}

/** What an author asks for in "Go to file". */
export interface FileQuery extends FileSearchQuery {
  /** The number of files that the answer holds at most. */
  limit: number;
}

export interface FileMatches {
  /** The best matches, the best first. */
  files: SearchedFile[];
  /** The number of files that match. */
  total: number;
}

/** The children of one directory. */
export interface FolderChildren {
  folder: string;
  children: AnyDescriptor[];
}

export type WorkspaceIndexIPCContract = {
  /** A directory and each path below it that the application lists. */
  "list-directory": {
    request: { payload: string };
    response: DirectoryListing;
  };
  "read-directory": {
    request: { payload: string };
    response: AnyDescriptor[];
  };
  /** The listed children of a directory and of each directory below it that has some. */
  "read-folders": {
    request: { payload: string };
    response: FolderChildren[];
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
  /** The descriptor of one path, or null when the path is not on disk. */
  "find-descriptor": {
    request: { payload: string };
    response: AnyDescriptor | null;
  };
  /** Each listed directory that is a Project, at any depth of a workspace. */
  "get-projects": {
    request: { payload?: undefined };
    response: ProjectDirDescriptor[];
  };
  /**
   * The listed paths that match a query. While the workspaces are indexed the
   * index sends the matches that it knows, and then those that it finds, each
   * as a part of its own. The answer has all of them.
   */
  "find-paths": {
    request: { payload: PathQuery };
    progress: PathMatches;
    response: PathMatches;
  };
  /**
   * The files that "Go to file" offers for the text typed so far. While the
   * workspaces are indexed the index sends the answer from the files that it
   * has read, and each later one in place of the one before.
   */
  "find-files": {
    request: { payload: FileQuery };
    progress: FileMatches;
    response: FileMatches;
  };
  /** The listed Markdown and code files, of one directory when the request names it. */
  "list-files": {
    request: { payload: { inside?: string } };
    response: ListedFile[];
  };
  /** The paths of the request that are listed Markdown files. */
  "filter-listed-files": {
    request: { payload: string[] };
    response: string[];
  };
  /** The Project that has a file among its documents, or null. */
  "get-project-info": {
    request: { payload: string };
    response: ProjectInfo | null;
  };
  /** The sizes of the listed documents. */
  "get-statistics": {
    request: { payload?: undefined };
    response: WorkspacesStatistics;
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
