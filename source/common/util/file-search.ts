/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        File search
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Which files a list of files offers for the letters typed
 *                  so far, the best first. The order is the one of Quick Open
 *                  in Visual Studio Code: each word matches the file name or
 *                  the path, a match in the file name ranks above one in the
 *                  path, and the files opened last come first. A word also
 *                  matches the title of a document, which ranks like the
 *                  path. fzf matches and scores each word. A file whose
 *                  name was typed in full comes before each other file, as
 *                  in Kate: no recent file can take the place of the one
 *                  that the author named.
 *
 * END HEADER
 */

import { type FuzzyMatch, fuzzySearch } from "./fuzzy-search";

/** The text of a file that a word can match. */
export interface SearchedFile {
  /** The absolute path */
  path: string;
  name: string;
  /** The path from the workspace root that holds the file */
  shownPath: string;
  title: string;
}

export interface FileSearchQuery {
  /** The text typed so far. Each of its words must match. */
  query: string;
  /** The absolute paths of the files opened last, newest first. */
  recent: readonly string[];
}

type FileFinder = (word: string) => Array<FuzzyMatch<SearchedFile>>;

interface Match {
  /** The number of words that the file name matches. */
  inName: number;
  /** The number of words that are a file name, with or without its extension. */
  exact: number;
  score: number;
}

/** A file name as an author types it: with or without its extension. */
function isNameOf(typed: string, { name }: SearchedFile): boolean {
  const [text, whole] = [typed.toLowerCase(), name.toLowerCase()];
  return text === whole || text === whole.replace(/(?<=.)\.[^.]*$/u, "");
}

export class FileSearch {
  private readonly byPath: ReadonlyMap<string, SearchedFile>;
  private readonly names: FileFinder;
  private readonly otherTexts: readonly FileFinder[];

  /** Prepares the files for each next letter. */
  constructor(private readonly files: readonly SearchedFile[]) {
    this.byPath = new Map(files.map((file) => [file.path, file]));
    const searchOf = (textOf: (file: SearchedFile) => string): FileFinder =>
      fuzzySearch(files, textOf, "as-given");
    this.names = searchOf((file) => file.name);
    this.otherTexts = [searchOf((file) => file.shownPath), searchOf((file) => file.title)];
  }

  /** Each file that matches, the best first; for a query without words, each file. */
  find({ query, recent }: FileSearchQuery): SearchedFile[] {
    const opened = new Set(
      recent.flatMap((path) => {
        const file = this.byPath.get(path);
        return file === undefined ? [] : [file];
      }),
    );
    const words = query.split(/\s+/u).filter((word) => word !== "");
    if (words.length === 0) {
      return [...opened, ...this.files.filter((file) => !opened.has(file))];
    }

    const [first, ...rest] = words.map((word) => this.matchWord(word));
    const matches = new Map<SearchedFile, Match>();
    for (const [file, match] of first) {
      const others = rest.map((word) => word.get(file));
      if (others.every((other) => other !== undefined)) {
        matches.set(file, {
          inName: others.reduce((sum, other) => sum + other.inName, match.inName),
          exact: isNameOf(query.trim(), file)
            ? words.length
            : others.reduce((sum, other) => sum + other.exact, match.exact),
          score: others.reduce((sum, other) => sum + other.score, match.score),
        });
      }
    }
    const age = new Map([...opened].map((file, index) => [file, index]));
    const ageOf = (file: SearchedFile): number => age.get(file) ?? age.size;
    return [...matches]
      .sort(
        ([a, matchA], [b, matchB]) =>
          matchB.inName - matchA.inName ||
          matchB.exact - matchA.exact ||
          ageOf(a) - ageOf(b) ||
          matchB.score - matchA.score ||
          a.shownPath.length - b.shownPath.length,
      )
      .map(([file]) => file);
  }

  /** The files that one word matches: by the name where it can, else by the path or the title. */
  private matchWord(word: string): Map<SearchedFile, Match> {
    const found = new Map<SearchedFile, Match>();
    for (const search of this.otherTexts) {
      for (const { item, score } of search(word)) {
        found.set(item, {
          inName: 0,
          exact: 0,
          score: Math.max(score, found.get(item)?.score ?? 0),
        });
      }
    }
    for (const { item, score } of this.names(word)) {
      found.set(item, { inName: 1, exact: isNameOf(word, item) ? 1 : 0, score });
    }
    return found;
  }
}
