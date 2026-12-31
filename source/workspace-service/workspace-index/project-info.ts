/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        projectInfoOf
 * CVM-Role:        Utility function
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     Describes the Project that a file belongs to: its
 *                  documents with their titles, the chapters and parts of its
 *                  navigation, and its size.
 *
 * END HEADER
 */

import { documentTitle } from "@common/util/document-title";
import type { ProjectInfo, ProjectInfoNavigationItem } from "@dts/common/project-info";
import path from "path";
import type { IndexedDescriptor, IndexedMarkdownFile } from "./indexed-file";

type Chapter = Extract<ProjectInfoNavigationItem, { kind: "chapter" }>;

/**
 * @param   {string}    filePath  The file
 * @param   {Function}  listed    Gives the descriptor of a listed path
 *
 * @return  {ProjectInfo|null}    The innermost Project above the file, or null
 *                                when there is none, or when the file is not
 *                                one of its documents
 */
export function projectInfoOf(
  filePath: string,
  listed: (absPath: string) => IndexedDescriptor | undefined,
): ProjectInfo | null {
  let directory = listed(path.dirname(filePath));
  while (directory?.type === "directory" && directory.settings.project === null) {
    directory = listed(directory.dir);
  }
  const project = directory?.type === "directory" ? directory.settings.project : null;
  if (directory === undefined || project === null) {
    return null;
  }

  const root = directory.path;
  const { title: name, files: projectFiles, manifest } = project;
  const documentPaths = projectFiles.map((file) => path.resolve(root, file));
  if (!documentPaths.includes(filePath)) {
    return null;
  }

  const documents = documentPaths
    .map(listed)
    .filter((descriptor): descriptor is IndexedMarkdownFile => descriptor?.type === "file");
  const chapters = new Map(
    documents.map((descriptor): [string, Chapter] => [
      descriptor.path,
      { kind: "chapter", path: descriptor.path, displayName: documentTitle(descriptor) },
    ]),
  );
  const chaptersOf = (files: string[]): Chapter[] =>
    files
      .map((file) => chapters.get(path.resolve(root, file)))
      .filter((chapter) => chapter !== undefined);

  const navigation =
    manifest.kind === "quarto"
      ? manifest.navigation.flatMap((item): ProjectInfoNavigationItem[] => {
          if (item.kind === "chapter") {
            return chaptersOf([item.path]);
          }
          if (item.kind === "part") {
            return [{ kind: "part", title: item.title, chapters: chaptersOf(item.chapters) }];
          }
          // The file of a part gives the part its title, and it is the first
          // document of the part.
          const partFile = chapters.get(path.resolve(root, item.path));
          return [
            {
              kind: "part",
              title: partFile?.displayName ?? path.basename(item.path),
              chapters: chaptersOf([item.path, ...item.chapters]),
            },
          ];
        })
      : chaptersOf(projectFiles);

  return {
    name,
    files: documents.map((descriptor) => ({
      path: descriptor.path,
      displayName: documentTitle(descriptor),
    })),
    navigation,
    wordCount: documents.reduce((sum, { wordCount }) => sum + wordCount, 0),
    charCount: documents.reduce((sum, { charCount }) => sum + charCount, 0),
  };
}
