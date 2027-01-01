/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        What a part of a document needs of the library and macros
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Pandoc reads only the entries and the macros that a copied
 *                  part uses. None that the part needs may be missing.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { citedEntries, usedMacros } from "source/workspace-service/fragment-sources/cited-sources";

const LIBRARY = `@string{ams = "AMS"}
@comment{@book{hidden, title = {Hidden}}}
@article{FS86, title = {Smooth {3}-folds}, publisher = ams}
@incollection{part, title = {Part}, crossref = {volume}}
@collection{volume, title = {Volume}}
@book{new, title = {New}, ids = {old, older}}
@book{unused, title = {Unused}}
`;

/** The forms of an author without rules of their own. */
const NO_FORMS = { resolve: (key: string) => ({ key, link: key }) };

const keysFor = (text: string): string[] | undefined =>
  citedEntries(LIBRARY, text, NO_FORMS)
    ?.match(/(?<=^@(?!string)\w+\{)[^,]+/gmu)
    ?.sort();

describe("The sources of a part of a document", function () {
  it("has the cited entries, with what they refer to, and the strings of the library", function () {
    assert.deepEqual(keysFor("By @FS86. See [@part, p. 3]."), ["FS86", "part", "volume"]);
    assert.ok(citedEntries(LIBRARY, "@FS86", NO_FORMS)?.includes('@string{ams = "AMS"}'));
  });

  it("has an entry that the text cites by an earlier name, or in braces", function () {
    assert.deepEqual(keysFor("As in [@older]."), ["new"]);
    assert.deepEqual(keysFor("As in @{FS86}."), ["FS86"]);
  });

  it("is the whole library when the text cites each work, or an entry has no end", function () {
    assert.equal(citedEntries(LIBRARY, "[@*]", NO_FORMS), undefined);
    assert.equal(citedEntries("@book{a, title = {A}", "@a", NO_FORMS), undefined);
  });

  it("has the macros that the text uses, also through another one", function () {
    const macros = usedMacros(
      "\\newcommand{\\ZZ}{\\mathbb Z}\n\\newcommand{\\rk}[1]{\\ZZ^{#1}}\n\\newcommand{\\no}{n}\n",
      "Let $\\rk{3}$ be.",
    );
    assert.match(macros, /\\newcommand\{\\ZZ\}[^]*\\newcommand\{\\rk\}/u);
    assert.equal(macros.includes("\\no"), false);
  });
});
