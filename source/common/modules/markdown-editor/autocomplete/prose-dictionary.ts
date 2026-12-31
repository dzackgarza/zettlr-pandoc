/**
 * Prose dictionary completion. The workspace service owns the catalogues that
 * the author writes and the vocabularies of the selected Hunspell
 * dictionaries; this module keeps one renderer-local snapshot and never
 * performs IPC per keypress.
 *
 * An entry of the author's catalogues shows by itself. A word of a language
 * dictionary shows when the author asks for completions, as Vim completes from
 * its 'dictionary': a dictionary has a word for nearly each beginning, so a
 * list of them would open at nearly each word of the text.
 */

import type {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource,
} from "@codemirror/autocomplete";
import { workspaceService } from "@common/modules/workspace-service";
import { askWorkspaceService } from "@common/workspace-connection/workspace-service-client";
import _ from "underscore";
import { withCompletionSource } from "./completion-presentation";
import { phraseCompletionsField } from "./phrases";
import { AUTOMATIC_LENGTH, isProsePosition, wordBefore, wordResult } from "./words";

interface ProseCatalogue {
  words: string[];
  phrases: string[];
  language: string[];
}

/** The present catalogue, also while it loads. Undefined once it is out of date, or did not load. */
let catalogue: Promise<ProseCatalogue> | undefined;

async function readCatalogue(): Promise<ProseCatalogue> {
  const { authored, language } = await askWorkspaceService(
    workspaceService,
    "dictionary-provider",
    { command: "get-prose-completions" },
  );
  const [phrases, words] = _.partition(authored, (entry) => /\s/u.test(entry));
  return { words, phrases, language };
}

async function loadCatalogue(): Promise<ProseCatalogue> {
  if (catalogue === undefined) {
    const loading = readCatalogue();
    catalogue = loading;
    loading.catch(() => {
      if (catalogue === loading) {
        catalogue = undefined;
      }
    });
  }
  return await catalogue;
}

function forgetCatalogue(): void {
  catalogue = undefined;
}

workspaceService.onChange(["dictionary-provider"], forgetCatalogue);

const WORD_FRAGMENT = /[\p{L}\p{N}'’_-]+$/u;
const PHRASE = /^[^\n]*$/u;
const WORD = /^[\p{L}\p{N}'’_-]*$/u;

function proseEntry(label: string, detail: string, boost: number): Completion {
  return withCompletionSource({ label, type: "text", detail, boost }, "Prose");
}

/** The place where the longest typed beginning of a phrase starts, with the phrases that go on from it. */
function phraseMatch(
  ctx: CompletionContext,
  phrases: string[],
): { from: number; entries: string[] } | null {
  const line = ctx.state.doc.lineAt(ctx.pos);
  const before = line.text.slice(0, ctx.pos - line.from);
  const floor = Math.max(0, before.length - 96);
  for (let start = floor; start < before.length; start++) {
    if (start !== 0 && !/[\s([{—–,:;]/u.test(before[start - 1])) {
      continue;
    }
    const fragment = before.slice(start);
    if (!/\s/u.test(fragment) || fragment.trim().length < AUTOMATIC_LENGTH) {
      continue;
    }
    const entries = startingWith(phrases, fragment);
    if (entries.length > 0) {
      return { from: line.from + start, entries };
    }
  }
  return null;
}

function startingWith(entries: readonly string[], typed: string): string[] {
  const start = typed.toLocaleLowerCase();
  return entries.filter((entry) => entry.toLocaleLowerCase().startsWith(start));
}

export const proseDictionarySource: CompletionSource = async (
  ctx,
): Promise<CompletionResult | null> => {
  if (!isProsePosition(ctx.state, ctx.pos)) {
    return null;
  }

  const { words: ownWords, phrases: ownPhrases, language } = await loadCatalogue();
  // A catalogue can also be one of the phrase dictionaries, which offer its entries.
  const offered = new Set(
    ctx.state.field(phraseCompletionsField, false)?.map(({ text }) => text) ?? [],
  );
  const phrases = ownPhrases.filter((entry) => !offered.has(entry));
  const phrase = phraseMatch(ctx, phrases);
  if (phrase !== null) {
    return wordResult(
      phrase.from,
      ctx.state.sliceDoc(phrase.from, ctx.pos),
      phrase.entries.map((entry) => proseEntry(entry, "prose phrase", 15)),
      PHRASE,
    );
  }

  const word = wordBefore(ctx, WORD_FRAGMENT);
  if (word === null) {
    return null;
  }
  const words = ownWords.filter((entry) => !offered.has(entry));
  return wordResult(
    word.from,
    word.text,
    [
      ...startingWith(phrases, word.text).map((entry) => proseEntry(entry, "prose phrase", 10)),
      ...startingWith([...new Set([...words, ...(ctx.explicit ? language : [])])], word.text).map(
        (entry) => proseEntry(entry, "prose word", 0),
      ),
    ],
    WORD,
  );
};

/** Test seam for catalogue invalidation without reaching into module internals. */
export { forgetCatalogue as __resetProseCompletionCacheForTests };
