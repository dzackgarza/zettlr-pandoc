/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Searchable quick-help specs (issue #1, review A2 red)
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     Locks the US-06 searchable-help contract onto the Pandoc
 *                  quick help: a shared, pure text filter narrows every
 *                  example registry by case-insensitive substring across the
 *                  authored titles, details, syntax, and examples. The
 *                  recipe capture-pandoc-help types in the filter of the
 *                  rendered help and reads what it shows.
 *
 * END HEADER
 */

import { createShortcutConfig } from "@common/commands/command-registry";
import {
  PANDOC_REFERENCE_AUTHORING_TOPICS,
  referenceTopicSyntax,
} from "@common/util/reference-authoring-topics";
import {
  filterHelpEntries,
  PANDOC_CITATION_EXAMPLES,
  PANDOC_CROSS_REFERENCE_EXAMPLES,
  THEOREM_DIV_EXAMPLES,
} from "@dzack/pandoc-editor/references/pandoc-quick-reference";
import { strict as assert } from "assert";

describe("Searchable Pandoc quick help (review A2)", function () {
  it("narrows the cross-reference examples to the queried object", function () {
    const matches = filterHelpEntries(PANDOC_CROSS_REFERENCE_EXAMPLES, "tbl", (example) => [
      example.kind,
      example.label,
      example.reference,
    ]);
    assert.deepStrictEqual(
      matches.map((example) => example.kind),
      ["table"],
      "only the table example authors the tbl: prefix",
    );
  });

  it("narrows the theorem-div examples across class names and authored syntax", function () {
    const byClass = filterHelpEntries(THEOREM_DIV_EXAMPLES, "lemma", (example) => [
      example.divClass,
      example.label,
      example.reference,
    ]);
    assert.deepStrictEqual(
      byClass.map((example) => example.prefix),
      ["lem"],
    );

    const bySyntax = filterHelpEntries(THEOREM_DIV_EXAMPLES, "#conj:", (example) => [
      example.divClass,
      example.label,
      example.reference,
    ]);
    assert.deepStrictEqual(
      bySyntax.map((example) => example.prefix),
      ["conj"],
    );
  });

  it("matches case-insensitively across titles, details and the shown key", function () {
    const shortcuts = createShortcutConfig();
    const matches = filterHelpEntries(PANDOC_REFERENCE_AUTHORING_TOPICS, "MOD-P", (topic) => [
      topic.title,
      topic.detail,
      referenceTopicSyntax(topic, shortcuts),
    ]);
    assert.deepStrictEqual(
      matches.map((topic) => topic.kind),
      ["definition-search"],
    );
  });

  it("shows the key that the author gave the command launcher (#202)", function () {
    const shortcuts = createShortcutConfig();
    shortcuts.ui["open-command-launcher"] = "Mod-Alt-k";
    const shown = PANDOC_REFERENCE_AUTHORING_TOPICS.map((topic) => [
      topic.kind,
      referenceTopicSyntax(topic, shortcuts),
    ]);
    assert.deepStrictEqual(
      shown.filter(([kind]) => kind === "definition-search"),
      [["definition-search", "Mod-Alt-k"]],
    );
  });

  it("keeps every entry on the empty query", function () {
    assert.deepStrictEqual(
      filterHelpEntries(PANDOC_CITATION_EXAMPLES, "", (example) => [example.syntax]),
      [...PANDOC_CITATION_EXAMPLES],
    );
  });

  it("drops entries whose parts never contain the query", function () {
    assert.deepStrictEqual(
      filterHelpEntries(PANDOC_CITATION_EXAMPLES, "no-such-substring", (example) => [
        example.syntax,
      ]),
      [],
    );
  });
});
