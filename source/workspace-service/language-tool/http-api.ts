/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        checkText, supportedLanguages
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The HTTP API of LanguageTool
 *                  (https://languagetool.org/http-api/). Each server of it has
 *                  the same one: that on this computer, that of
 *                  languagetool.org and one of the author.
 *
 * END HEADER
 */

import { formatDuration } from "@dzack/external-process/run-process";
import { z } from "zod";

/** The first check of a language loads its rules. */
export const CHECK_LIMIT_MS = 60_000;

const annotatedTextSchema = z.object({
  annotation: z.array(
    z.union([
      z.object({ text: z.string() }),
      z.object({ markup: z.string(), interpretAs: z.string().optional() }),
    ]),
  ),
});

/** A text with its markup, as `data` of a check takes it. The parts are the whole text. */
export type AnnotatedText = z.infer<typeof annotatedTextSchema>;

export function parseAnnotatedText(answer: unknown): AnnotatedText {
  return annotatedTextSchema.parse(answer);
}

const matchSchema = z.object({
  message: z.string(),
  // UTF-16 units of the text with its markup.
  offset: z.number(),
  length: z.number(),
  replacements: z.array(z.object({ value: z.string() })),
  rule: z.object({
    id: z.string(),
    description: z.string(),
    issueType: z.string(),
    category: z.object({ name: z.string() }),
  }),
});

export type LanguageToolMatch = z.infer<typeof matchSchema>;

const checkSchema = z.object({
  language: z.object({ detectedLanguage: z.object({ code: z.string() }) }),
  matches: z.array(matchSchema),
});

export type LanguageToolAnswer = z.infer<typeof checkSchema>;

const languagesSchema = z.array(z.object({ longCode: z.string() }));

async function ask(
  url: string,
  request: { body?: URLSearchParams; signal?: AbortSignal },
): Promise<unknown> {
  const limit = AbortSignal.timeout(CHECK_LIMIT_MS);
  try {
    const response = await fetch(url, {
      method: request.body === undefined ? "GET" : "POST",
      body: request.body,
      signal: request.signal === undefined ? limit : AbortSignal.any([request.signal, limit]),
    });
    if (!response.ok) {
      const cause = (await response.text()).trim();
      throw new Error(`LanguageTool answered with the status ${response.status}: ${cause}`);
    }
    return await response.json();
  } catch (failure) {
    request.signal?.throwIfAborted();
    if (limit.aborted) {
      throw new Error(`LanguageTool did not answer within ${formatDuration(CHECK_LIMIT_MS)}`);
    }
    // `fetch` names the reason of a connection that failed only in the cause.
    if (failure instanceof TypeError && failure.cause instanceof Error) {
      throw new Error(`No connection to LanguageTool: ${failure.cause.message}`, {
        cause: failure,
      });
    }
    throw failure;
  }
}

export async function checkText(
  server: string,
  text: AnnotatedText,
  parameters: Record<string, string>,
  signal: AbortSignal,
): Promise<LanguageToolAnswer> {
  const body = new URLSearchParams({ ...parameters, data: JSON.stringify(text) });
  return checkSchema.parse(await ask(`${server}/v2/check`, { body, signal }));
}

/** The codes of the languages that the server checks. */
export async function supportedLanguages(server: string): Promise<string[]> {
  const languages = languagesSchema.parse(await ask(`${server}/v2/languages`, {}));
  return [...new Set(languages.map(({ longCode }) => longCode))];
}
