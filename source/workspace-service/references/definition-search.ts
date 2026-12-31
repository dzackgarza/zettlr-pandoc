/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Search of the definitions of the workspaces
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Finds and ranks the definitions that match the text typed
 *                  into the search for references or into "Browse document
 *                  blocks", in the order of the score of fzf. A label that two
 *                  documents define is there twice.
 *
 *                  A label is matched as fzf matches a path: the typed letters
 *                  have to be in it in their order. The text of a block is
 *                  prose, in which nearly any few letters are somewhere in
 *                  their order, so a word has to be there as it is typed.
 *
 * END HEADER
 */

import { containingSearch, type FuzzyMatch, fuzzySearch } from "@common/util/fuzzy-search";
import {
  type ReferenceDefinition,
  referenceFamilyDisplayName,
} from "@dzack/pandoc-editor/references/types";

type DefinitionFinder = (typed: string) => Array<FuzzyMatch<ReferenceDefinition>>;

export class DefinitionSearch {
  private readonly labels: DefinitionFinder;
  private readonly headings: DefinitionFinder;
  private readonly texts: DefinitionFinder;

  /** Prepares the definitions for each next letter. */
  constructor(private readonly definitions: readonly ReferenceDefinition[]) {
    this.labels = fuzzySearch(definitions, ({ key }) => key);
    this.headings = fuzzySearch(
      definitions,
      ({ family, title, key }) => `${referenceFamilyDisplayName(family)} ${title ?? ""} ${key}`,
      "as-given",
    );
    this.texts = containingSearch(definitions, ({ previewSource }) => previewSource);
  }

  /** The definitions whose label matches, the best first; for no text, each definition. */
  byLabel(typed: string): readonly ReferenceDefinition[] {
    return typed === "" ? this.definitions : this.labels(typed).map(({ item }) => item);
  }

  /**
   * The definitions for which each typed word is in the type, the title, the
   * label or the text of the block, the best first; for no word, each definition.
   */
  byBlock(typed: string): readonly ReferenceDefinition[] {
    const words = typed.split(/\s+/u).filter((word) => word !== "");
    if (words.length === 0) {
      return this.definitions;
    }
    const [first, ...rest] = words.map((word) => this.scoresOf(word));
    return [...first]
      .filter(([definition]) => rest.every((scores) => scores.has(definition)))
      .map(([item, score]) => ({
        item,
        score: rest.reduce((sum, scores) => sum + (scores.get(item) ?? 0), score),
      }))
      .sort((a, b) => b.score - a.score)
      .map(({ item }) => item);
  }

  private scoresOf(word: string): Map<ReferenceDefinition, number> {
    const scores = new Map<ReferenceDefinition, number>();
    for (const { item, score } of [...this.headings(word), ...this.texts(word)]) {
      scores.set(item, Math.max(score, scores.get(item) ?? 0));
    }
    return scores;
  }
}
