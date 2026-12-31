/**
 * BEGIN HEADER
 *
 * Contains:        Internationalization functions
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This file contains several functions, not classes, that help
 *                  with the internationalization of the app.
 *
 * END HEADER
 */

import { promises as fs } from "fs";
import { type GetTextTranslations, po } from "gettext-parser";
import type { LangFileMetadata } from "./util/enum-lang-files";
import { type Candidate } from "./util/find-lang-candidates";
import getLanguageFile from "./util/get-language-file";

let i18nData: GetTextTranslations | undefined;

/**
 * What the bare 'i18n' invoke channel answers with (`loadedTranslations`).
 * Composed into the renderer's invoke type in
 * source/types/renderer/ipc-bridge.ts.
 */
export type I18nIPCResponse = typeof i18nData;

/** The translations of this process, or undefined before `loadData`. */
export function loadedTranslations(): I18nIPCResponse {
  return i18nData;
}

/**
 * Loads the translations of this process, so that `trans` translates.
 *
 * @param   {string}    lang         The language of the interface
 * @param   {string[]}  directories  The directories that hold the translations
 *
 * @return  {Promise}                The file that was loaded
 */
export async function loadData(
  lang: string,
  directories: string[],
): Promise<Candidate & LangFileMetadata> {
  const file = getLanguageFile(lang, directories);
  const contents = await fs.readFile(file.path, "utf-8");
  i18nData = po.parse(contents);

  // We need to return the actually loaded file so that the config provider
  // knows what the app is showing.
  return file;
}

/**
 * Takes a message ID and returns the appropriate translated message string. If
 * there is no language data loaded, this function returns the message ID.
 *
 * @param   {string}  msgid  The message ID to return a translation for
 *
 * @return  {string}         The translation, or the message ID if no translations were found.
 */
function getTranslation(msgid: string): string {
  if (i18nData === undefined || msgid === "") {
    return msgid;
  }

  const context = i18nData.translations[""];

  if (msgid in context && context[msgid].msgstr[0] !== "") {
    return context[msgid].msgstr[0];
  } else {
    return msgid;
  }
}

/**
 * Translates the given message ID
 *
 * @param   {string}     msgid  The message ID to translate
 * @param   {unknown[]}  args   Provide optional arguments to replace in the
 *                              translation. One argument replaces one %s, in order.
 *
 * @return  {string}            The translated and replaced string.
 */
export function trans(msgid: string, ...args: unknown[]): string {
  let transString = getTranslation(msgid);

  for (const a of args) {
    transString = transString.replace("%s", String(a)); // Always replace one %s with an arg
  }

  return transString;
}
