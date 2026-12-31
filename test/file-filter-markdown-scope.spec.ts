import { strict as assert } from "assert";
import matchQuery from "source/common/util/match-query";
import type { CodeFileDescriptor, MDFileDescriptor } from "source/types/common/fsal";

const markdown: MDFileDescriptor = {
  path: "/notes/theorem.md",
  dir: "/notes",
  name: "theorem.md",
  type: "file",
  size: 1,
  modtime: 0,
  creationtime: 0,
  ext: ".md",
  id: "",
  tags: [],
  citekeys: [],
  bom: "",
  wordCount: 1,
  charCount: 1,
  firstHeading: "Theorem",
  firstSentence: null,
  yamlTitle: undefined,
  aliases: [],
  frontmatter: null,
  linefeed: "\n",
};

const latex: CodeFileDescriptor = {
  path: "/notes/theorem.tex",
  dir: "/notes",
  name: "theorem.tex",
  type: "code",
  size: 1,
  modtime: 0,
  creationtime: 0,
  ext: ".tex",
  bom: "",
  linefeed: "\n",
};

const yaml: CodeFileDescriptor = {
  path: "/notes/project.yaml",
  dir: "/notes",
  name: "project.yaml",
  type: "code",
  size: 1,
  modtime: 0,
  creationtime: 0,
  ext: ".yaml",
  bom: "",
  linefeed: "\n",
};

describe("the file name search of the file manager", function () {
  it("matches the query against files of every type", function () {
    const matching = matchQuery("theorem", () => "");

    assert.equal(matching(markdown), true);
    assert.equal(matching(latex), true);
    assert.equal(matching(yaml), false);
  });

  it("matches each word in the name, the title, the first heading, a tag or the folder", function () {
    const file = {
      ...markdown,
      name: "main.md",
      firstHeading: "Stability of pairs",
      yamlTitle: "K3 moduli",
      tags: ["talk"],
    };
    const matches = (query: string): boolean =>
      matchQuery(query, () => "/talks/2026-12-Compactifications")(file);

    assert.equal(matches("main"), true);
    assert.equal(matches("stability"), true);
    assert.equal(matches("k3 compactifications main"), true);
    assert.equal(matches("#talk"), true);
    assert.equal(matches("#"), true);
    assert.equal(matches("main lattices"), false);
  });
});
