/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LanguageServerEnded
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The error of a request whose server process ended.
 *
 * END HEADER
 */

/** The rejection of a request that the server did not answer before its end. */
export class LanguageServerEnded extends Error {
  constructor() {
    super("The language server ended before it answered");
  }
}
