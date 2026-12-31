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
    /** The answer is undefined when the document has another text by then. */
    private readonly request: () => Promise<Answer | undefined>,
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
        if (request === this.lastRequest && answer !== undefined) {
          this.show(answer);
        }
      },
      (error: unknown) => {
        if (request === this.lastRequest) {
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
