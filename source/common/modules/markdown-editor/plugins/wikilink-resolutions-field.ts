/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Wikilink resolution state field, WikilinkCheck
 * CVM-Role:        CodeMirror Extension
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The file that each wikilink target of the document names,
 *                  and the callback that opens a wikilink. The editor
 *                  resolves nothing itself: it asks the language server
 *                  when the text changed, and when the server says that the
 *                  answer changed.
 *
 * END HEADER
 */

import { Facet, StateEffect, StateField } from "@codemirror/state";
import type { LanguageDocument } from "@common/modules/language-client/document-workspace";
import { LanguageServerEnded } from "@common/modules/language-client/language-server-ended";
import { reportError } from "@common/util/error-reporting";
import { changedKeys } from "@dzack/pandoc-editor/util/changed-keys";
import _ from "underscore";
import type { EditorDocument } from "./editor-document";

/**
 * The path of the file that a target names, by the target: the text of a
 * wikilink before `#` and `|`. A target that names no document, or several,
 * is not in it.
 */
export type WikilinkResolutions = ReadonlyMap<string, string>;

const wikilinkResolutionsUpdate = StateEffect.define<WikilinkResolutions>();

/** The targets that two answers of the server resolve differently. */
export function changedResolutions(
  before: WikilinkResolutions | null,
  after: WikilinkResolutions | null,
): string[] {
  return changedKeys<string>(before ?? new Map(), after ?? new Map(), (a, b) => a === b);
}

/**
 * Null until the first answer arrives; nothing renders while it is null.
 */
export const wikilinkResolutionsField = StateField.define<WikilinkResolutions | null>({
  create() {
    return null;
  },
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(wikilinkResolutionsUpdate)) {
        return effect.value;
      }
    }
    return value;
  },
});

/** The time without a change after which the editor asks about the links again. */
const CHECK_DELAY = 200;

/** Keeps the resolutions in the state of one document those of the language server. */
export class WikilinkCheck {
  private readonly askSoon = _.debounce(() => {
    this.ask();
  }, CHECK_DELAY);
  private lastRequest = 0;

  constructor(
    private readonly document: EditorDocument,
    private readonly languageDocument: LanguageDocument,
  ) {
    languageDocument.onLinksChanged = () => {
      this.ask();
    };
    this.ask();
  }

  /** The text changed. */
  textChanged(): void {
    this.askSoon();
  }

  close(): void {
    this.askSoon.cancel();
    this.lastRequest = Number.POSITIVE_INFINITY;
  }

  private ask(): void {
    const request = ++this.lastRequest;
    this.languageDocument.wikilinkTargets().then(
      (resolutions) => {
        const shown = this.document.state.field(wikilinkResolutionsField);
        if (
          request === this.lastRequest &&
          (shown === null || changedResolutions(shown, resolutions).length > 0)
        ) {
          this.document.dispatch({ effects: wikilinkResolutionsUpdate.of(resolutions) });
        }
      },
      (error: unknown) => {
        // The next server makes the document ask again.
        if (request === this.lastRequest && !(error instanceof LanguageServerEnded)) {
          reportError("Could not resolve the wikilinks", error);
        }
      },
    );
  }
}

/** Opens the wikilink whose text before `|` is the argument. */
export const wikilinkOpener = Facet.define<
  (linkContents: string) => void,
  ((linkContents: string) => void) | undefined
>({
  combine: (values) => values[0],
});
