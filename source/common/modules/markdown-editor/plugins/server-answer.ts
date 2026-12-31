/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ServerAnswer
 * CVM-Role:        CodeMirror Extension Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     One answer of the language server about the whole text
 *                  of a document, which the state of the editor shows. The
 *                  editor asks when the document opens, when the text did not
 *                  change for a moment, and when the server says that the
 *                  answer is another. The answer to the last question counts.
 *
 * END HEADER
 */

import { LanguageServerEnded } from "@common/modules/language-client/language-server-ended";
import { reportError } from "@common/util/error-reporting";
import _ from "underscore";

/** The time without a change of the text after which the editor asks again. */
const ASK_DELAY = 200;

export class ServerAnswer<Answer> {
  private readonly askSoon = _.debounce(() => {
    this.ask();
  }, ASK_DELAY);
  private lastRequest = 0;

  constructor(
    private readonly request: () => Promise<Answer>,
    private readonly show: (answer: Answer) => void,
    private readonly failureMessage: string,
  ) {
    this.ask();
  }

  /** The text changed. */
  textChanged(): void {
    this.askSoon();
  }

  ask(): void {
    const request = ++this.lastRequest;
    this.request().then(
      (answer) => {
        if (request === this.lastRequest) {
          this.show(answer);
        }
      },
      (error: unknown) => {
        // The next server makes the document ask again.
        if (request === this.lastRequest && !(error instanceof LanguageServerEnded)) {
          reportError(this.failureMessage, error);
        }
      },
    );
  }

  close(): void {
    this.askSoon.cancel();
    this.lastRequest = Number.POSITIVE_INFINITY;
  }
}
