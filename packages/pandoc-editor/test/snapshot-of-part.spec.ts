import { strict as assert } from "assert";
import { extractReferences } from "../src/references/extract-references";
import { snapshotOfPart } from "../src/references/snapshot-of-part";

const FRONT = "State the theorem of @thm:torelli.\n";
const BACK = '::: {.theorem #thm:torelli title="Torelli"}\nPeriods decide.\n:::\n\nSee @lem:nef.\n';
const SOURCE = `---\ndeck: K3\n---\n\n${FRONT}\n---\n\n${BACK}`;

describe("The part of a reference snapshot that one field shows", function () {
  const deck = extractReferences("/decks/k3.md", SOURCE);
  const partOf = (text: string) => {
    const from = SOURCE.indexOf(text);
    return snapshotOfPart(deck, { from, to: from + text.length });
  };

  it("gives each use the range of its token in the text of the field", function () {
    const front = partOf(FRONT);
    assert.deepStrictEqual(front.definitions, []);
    assert.deepStrictEqual(
      front.occurrences.map(({ range }) => FRONT.slice(range.from, range.to)),
      ["@thm:torelli"],
    );
  });

  it("gives a field the definitions and the uses that it holds, and no others", function () {
    const back = partOf(BACK);
    assert.deepStrictEqual(
      back.definitions.map(({ range, title }) => [BACK.slice(range.from, range.to), title]),
      [["#thm:torelli", "Torelli"]],
    );
    assert.deepStrictEqual(
      back.occurrences.map(({ range }) => BACK.slice(range.from, range.to)),
      ["@lem:nef"],
    );
  });

  it("keeps the path and the hash of the deck, and leaves the snapshot of the deck as it is", function () {
    const before = structuredClone(deck);
    const back = partOf(BACK);
    assert.equal(back.documentPath, "/decks/k3.md");
    assert.equal(back.sourceHash, deck.sourceHash);
    assert.deepStrictEqual(deck, before);
    assert.deepStrictEqual(snapshotOfPart(deck, { from: 0, to: SOURCE.length }), deck);
  });

  it("moves the citations of the part, and keeps an extraction that did not end apart from none", function () {
    const from = SOURCE.indexOf(BACK);
    const at = SOURCE.indexOf("decide");
    const citation = { source: "[@Tor13]", composite: false, items: [{ id: "Tor13" }] };
    const cited = {
      ...deck,
      citations: [
        { ...citation, from: 1, to: 9 },
        { ...citation, from: at, to: at + 8 },
      ],
    };
    const part = { from, to: SOURCE.length };
    assert.deepStrictEqual(snapshotOfPart(cited, part).citations, [
      { ...citation, from: at - from, to: at - from + 8 },
    ]);
    assert.equal(snapshotOfPart({ ...deck, citations: undefined }, part).citations, undefined);
  });

  it("leaves out a token that the end of the part cuts", function () {
    const to = SOURCE.indexOf("@thm:torelli") + 4;
    assert.deepStrictEqual(snapshotOfPart(deck, { from: 0, to }).occurrences, []);
  });
});
