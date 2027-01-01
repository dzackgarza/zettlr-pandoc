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
 *                  The score of a text is the costly part, and a workspace
 *                  has tens of thousands of files. So only the files get one
 *                  that can be among those shown: a file whose name has more
 *                  of the typed words comes first whatever the scores are.
 *
 * END HEADER
 */

import { fuzzyMatches, fuzzySearch } from "./fuzzy-search";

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
  /** How many files the answer has at most. */
  limit: number;
}

export interface FileSearchAnswer {
  /** The best matches, the best first. */
  files: SearchedFile[];
  /** Every file that matches, in the order of the list. */
  matching: readonly SearchedFile[];
}

type TextOf = (file: SearchedFile) => string;

const nameOf: TextOf = (file) => file.name;
const otherTextsOf: readonly TextOf[] = [(file) => file.shownPath, (file) => file.title];

/** One typed word, and the files that have it. */
interface WordMatches {
  word: string;
  inName: ReadonlySet<SearchedFile>;
  /** In the path or the title. The path ends with the name. */
  elsewhere: ReadonlySet<SearchedFile>;
}

/** A file name as an author types it: with or without its extension. */
function isNameOf(typed: string, { name }: SearchedFile): boolean {
  const [text, whole] = [typed.toLowerCase(), name.toLowerCase()];
  return text === whole || text === whole.replace(/(?<=.)\.[^.]*$/u, "");
}

/** The score of each file for all words: by the name where a word is in it, else by the path or the title. */
function scoresOf(
  files: readonly SearchedFile[],
  words: readonly WordMatches[],
): Map<SearchedFile, number> {
  const scores = new Map<SearchedFile, number>(files.map((file) => [file, 0]));
  for (const { word, inName } of words) {
    const ofWord = new Map<SearchedFile, number>();
    const score = (among: readonly SearchedFile[], textOf: TextOf): void => {
      for (const { item, score } of fuzzySearch(among, textOf, "as-given")(word)) {
        ofWord.set(item, Math.max(score, ofWord.get(item) ?? 0));
      }
    };
    score(
      files.filter((file) => inName.has(file)),
      nameOf,
    );
    const others = files.filter((file) => !inName.has(file));
    for (const textOf of otherTextsOf) {
      score(others, textOf);
    }
    for (const [file, score] of ofWord) {
      scores.set(file, (scores.get(file) ?? 0) + score);
    }
  }
  return scores;
}

export class FileSearch {
  private readonly byPath: ReadonlyMap<string, SearchedFile>;
  private readonly names: (word: string) => ReadonlySet<SearchedFile>;
  private readonly otherTexts: ReadonlyArray<(word: string) => ReadonlySet<SearchedFile>>;

  /** Prepares the files for each next letter. */
  constructor(private readonly files: readonly SearchedFile[]) {
    this.byPath = new Map(files.map((file) => [file.path, file]));
    this.names = fuzzyMatches(files, nameOf);
    this.otherTexts = otherTextsOf.map((textOf) => fuzzyMatches(files, textOf));
  }

  /** The files that match, the best first; for a query without words, all files. */
  find({ query, recent, limit }: FileSearchQuery): FileSearchAnswer {
    const opened = new Set(
      recent.flatMap((path) => {
        const file = this.byPath.get(path);
        return file === undefined ? [] : [file];
      }),
    );
    const words = query
      .split(/\s+/u)
      .filter((word) => word !== "")
      .map((word) => this.matchWord(word));
    if (words.length === 0) {
      const files = [...opened, ...this.files.filter((file) => !opened.has(file))];
      return { files: files.slice(0, limit), matching: this.files };
    }

    // The files by the number of words that their name has.
    const byWordsInName: SearchedFile[][] = Array.from({ length: words.length + 1 }, () => []);
    const matching = this.files.filter((file) =>
      words.every(({ inName, elsewhere }) => inName.has(file) || elsewhere.has(file)),
    );
    for (const file of matching) {
      byWordsInName[words.filter(({ inName }) => inName.has(file)).length].push(file);
    }

    const age = new Map([...opened].map((file, index) => [file, index]));
    const ageOf = (file: SearchedFile): number => age.get(file) ?? age.size;
    const exactOf = (file: SearchedFile): number =>
      isNameOf(query.trim(), file)
        ? words.length
        : words.filter(({ word }) => isNameOf(word, file)).length;
    const files: SearchedFile[] = [];
    for (const group of byWordsInName.toReversed()) {
      if (files.length >= limit) {
        break;
      }
      const scores = scoresOf(group, words);
      files.push(
        ...group
          .map((file) => ({ file, exact: exactOf(file), score: scores.get(file) ?? 0 }))
          .sort(
            (a, b) =>
              b.exact - a.exact ||
              ageOf(a.file) - ageOf(b.file) ||
              b.score - a.score ||
              a.file.shownPath.length - b.file.shownPath.length,
          )
          .map(({ file }) => file),
      );
    }
    return { files: files.slice(0, limit), matching };
  }

  private matchWord(word: string): WordMatches {
    return {
      word,
      inName: this.names(word),
      elsewhere: new Set(this.otherTexts.flatMap((matches) => [...matches(word)])),
    };
  }
}
