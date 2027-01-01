import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import type { NumberingContext } from "@dzack/pandoc-editor/references/reference-numbering";
import { strict as assert } from "assert";
import { execFile } from "child_process";
import { readFile } from "fs/promises";
import { homedir } from "os";
import path from "path";
import { ReferenceTable } from "source/workspace-service/references/reference-table";
import { promisify } from "util";

const PANDOC_CONFIG = path.join(homedir(), ".pandoc");
const FIXTURE = path.join(PANDOC_CONFIG, "tests", "fixtures", "cross-references", "numbers.md");
/** A line of the fixture with one reference and nothing else. */
const LONE_REFERENCE = /^REF ([^:]+): (@[a-z]+:\S+) \|$/gmu;

function printed(table: ReferenceTable, labels: string[]): Record<string, string> {
  return Object.fromEntries(
    [...table.numbersOf(labels)].map(([label, { word, number }]) => [
      label,
      `${word} ${number}`.trim(),
    ]),
  );
}

function tableOf(
  documents: Record<string, string>,
  projects: Record<string, string[]> = {},
): ReferenceTable {
  const table = new ReferenceTable();
  for (const [documentPath, text] of Object.entries(documents)) {
    table.setDocument(documentPath, extractReferences(documentPath, text));
  }
  for (const [rootPath, files] of Object.entries(projects)) {
    table.setProject(rootPath, { files });
  }
  return table;
}

const theorem = (label: string): string => `::: {.theorem #${label}}\nIt holds.\n:::\n\n`;
const figure = (label: string): string => `![A caption](picture.png){#${label}}\n\n`;

/** The plain text that Pandoc writes with the filter of the numbers. */
async function plainText(
  text: string,
  template: string,
  numbering?: NumberingContext,
): Promise<string> {
  const pandoc = promisify(execFile)("pandoc", [
    "--from=markdown",
    "--to=plain",
    "--wrap=none",
    `--metadata=numbering-template:${template}`,
    ...(numbering === undefined
      ? []
      : [`--metadata=numbering-context:${JSON.stringify(numbering)}`]),
    `--lua-filter=${path.join(PANDOC_CONFIG, "filters", "cross-references.lua")}`,
  ]);
  pandoc.child.stdin?.end(text);
  return (await pandoc).stdout.trim();
}

describe("The number that the editor shows for a cross reference", function () {
  // pandoc-config checks the filter against the PDF of each template with the
  // same document, so the editor, the PDF and the other exports agree.
  for (const template of [
    "research_draft.tex",
    "research_paper.tex",
    "ams-article.tex",
    "uga-dissertation.tex",
  ]) {
    it(`is that of an export with the template ${template}`, async function () {
      const { stdout } = await promisify(execFile)("pandoc", [
        FIXTURE,
        "--to=plain",
        "--wrap=none",
        `--metadata=numbering-template:${template}`,
        `--lua-filter=${path.join(PANDOC_CONFIG, "filters", "cross-references.lua")}`,
      ]);
      const text = await readFile(FIXTURE, "utf-8");
      const table = tableOf({ [FIXTURE]: text });
      table.setTexTemplate(`/templates/${template}`);

      const references = [...text.matchAll(LONE_REFERENCE)];
      assert.ok(references.length > 0);
      const exported = references.map(([, name]) => {
        const line = stdout.split("\n").find((candidate) => candidate.startsWith(`REF ${name}: `));
        return `${name}: ${line?.slice(name.length + 6, -2).replaceAll("\u00a0", " ")}`;
      });
      const shown = printed(
        table,
        references.map(([, , citation]) => citation.slice(1)),
      );
      assert.deepEqual(
        references.map(([, name, citation]) => `${name}: ${shown[citation.slice(1)]}`),
        exported,
      );
    });
  }

  // "Copy as HTML" gives Pandoc the copied part only.
  for (const template of ["research_draft.tex", "uga-dissertation.tex"]) {
    it(`gives a part of a document the numbers of the whole, with the template ${template}`, async function () {
      this.timeout(60_000);
      const text = await readFile(FIXTURE, "utf-8");
      const snapshot = extractReferences(FIXTURE, text);
      const table = tableOf({ [FIXTURE]: text });
      table.setTexTemplate(`/templates/${template}`);
      const labels = snapshot.occurrences.map(({ key }) => key);
      const whole = await plainText(text, template);

      const firstHeading = text.indexOf("\n# ") + 1;
      const references = text.slice(0, firstHeading);
      assert.equal(
        whole.startsWith(
          await plainText(references, template, table.numberingContext(snapshot, 0, labels)),
        ),
        true,
      );
      const headings = [...text.slice(firstHeading).matchAll(/^#+ .*/gmu)];
      for (const { index, 0: heading } of headings) {
        const from = firstHeading + index;
        const part = await plainText(
          text.slice(from),
          template,
          table.numberingContext(snapshot, from, []),
        );
        assert.equal(whole.endsWith(part), true, `the part from "${heading}" on`);
      }
    });
  }

  it("goes on in a part with the count of the files before it in the Project", async function () {
    const later = `# Later\n\n${theorem("thm:b")}See @thm:a and @thm:elsewhere.\n`;
    const table = tableOf(
      {
        "/book/a.md": `# First\n\n${theorem("thm:a")}`,
        "/book/b.md": later,
        "/other.md": `# Own\n\n${theorem("thm:x")}${theorem("thm:elsewhere")}`,
      },
      { "/book": ["a.md", "b.md"] },
    );
    const snapshot = table.snapshots.get("/book/b.md");
    assert.ok(snapshot !== undefined);
    const { sections, counts, targets } = table.numberingContext(snapshot, later.indexOf("See"), [
      "thm:a",
      "thm:elsewhere",
      "thm:nowhere",
    ]);
    assert.deepEqual([sections[0], counts], [2, { theorem: 1 }]);
    assert.deepEqual(
      Object.entries(targets).map(([label, { number }]) => [label, number]),
      [
        ["thm:a", "1.1"],
        ["thm:elsewhere", "1.2"],
      ],
    );
  });

  it("goes on from one file of a Project to the next, in the order of the Project", function () {
    const table = tableOf(
      {
        "/book/b.md": `# Later\n\n${theorem("thm:b")}${figure("fig:b")}`,
        "/book/a.md": `# First\n\n${theorem("thm:a")}${figure("fig:a")}`,
        "/book/omitted.md": `# Own\n\n${theorem("thm:omitted")}`,
        "/book/part/c.md": `# Inner\n\n${theorem("thm:c")}`,
      },
      { "/book": ["a.md", "b.md"], "/book/part": ["c.md"] },
    );
    assert.deepEqual(printed(table, ["thm:a", "fig:a", "thm:b", "fig:b", "thm:omitted", "thm:c"]), {
      "thm:a": "theorem 1.1",
      "fig:a": "fig. 1",
      "thm:b": "theorem 2.1",
      "fig:b": "fig. 2",
      "thm:omitted": "theorem 1.1",
      "thm:c": "theorem 1.1",
    });
    assert.deepEqual(table.headingNumbers("/book/b.md"), ["2"]);
  });

  it("is that of the template of the Project before that of the settings", function () {
    const table = tableOf({ "/book/a.md": `# A\n\n## B\n\n${theorem("thm:a")}` });
    const number = (): string => printed(table, ["thm:a"])["thm:a"];
    const draft = number();
    table.setTexTemplate("/templates/uga-dissertation.tex");
    const dissertation = number();
    assert.notEqual(dissertation, draft);
    table.setProject("/book", { files: ["a.md"], texTemplate: "/templates/research_draft.tex" });
    assert.equal(number(), draft);
    table.setProject("/book", { files: ["a.md"], texTemplate: "" });
    assert.equal(number(), dissertation);
  });

  it("counts again after a change of an element in front of it", function () {
    const table = tableOf({ "/a.md": `# A\n\n${theorem("thm:a")}` });
    assert.deepEqual(printed(table, ["thm:a"]), { "thm:a": "theorem 1.1" });
    const text = `# A\n\n::: {.lemma}\nIt holds.\n:::\n\n${theorem("thm:a")}`;
    assert.ok(table.setDocument("/a.md", extractReferences("/a.md", text)).numbers);
    assert.deepEqual(printed(table, ["thm:a"]), { "thm:a": "theorem 1.2" });
    const moved = extractReferences("/a.md", text.replace("It holds", "It really holds"));
    assert.equal(table.setDocument("/a.md", moved).numbers, false);
  });

  it("is absent for a label with two definitions, and empty for one on something without a number", function () {
    const table = tableOf({
      "/a.md": `${theorem("thm:twice")}${theorem("thm:a")}![](picture.png){#fig:bare}\n`,
      "/b.md": theorem("thm:twice"),
    });
    assert.deepEqual(printed(table, ["thm:twice", "thm:a", "fig:bare"]), {
      "thm:a": "theorem 0.2",
      "fig:bare": "",
    });
  });

  it("is on the headings of the outline as in the PDF", function () {
    const table = tableOf({
      "/a.md":
        "# A\n\n## B\n\n> # Quoted\n\n## C {.unnumbered}\n\n## D {-}\n\n## E\n\n::: {.remark}\n# F\n:::\n",
    });
    assert.deepEqual(table.headingNumbers("/a.md"), ["1", "1A", "", "", "2A", "3"]);
  });
});
