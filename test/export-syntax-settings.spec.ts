/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Specs of the settings for internal links and tags
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     What the settings "Internal links" and "Remove tags" do to
 *                  an exported document: the real filters of the application,
 *                  with the defaults file that an export writes, in Pandoc.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  writeDefaults,
  writeSettingsDefaults,
} from "source/app/service-providers/commands/exporter";
import {
  leadingFilters,
  type SyntaxSettings,
  settingsFilters,
} from "source/app/service-providers/commands/exporter/resolve-export";

const run = promisify(execFile);
const APPLICATION_FILTERS = { application: path.resolve("static/lua-filter") };
const UNTOUCHED: SyntaxSettings = { stripTags: false, internalLinks: "no" };

describe("The settings for internal links and tags in an export", function () {
  let directory: string;

  before(async function () {
    directory = await mkdtemp(path.join(os.tmpdir(), "zettlr-syntax-settings-"));
  });

  after(async function () {
    await rm(directory, { recursive: true });
  });

  /** The document as an export with these settings writes it, as Markdown. */
  async function exported(
    text: string,
    settings: SyntaxSettings,
    ticked: string[] = [],
  ): Promise<string> {
    const input = path.join(directory, "input.md");
    const output = path.join(directory, "output.md");
    await writeFile(input, text);
    const defaults = await writeDefaults(
      // The template owns the math of this writer, so the export needs no
      // macros of ~/.pandoc.
      { reader: "markdown", writer: "latex", filters: [], template: "declared.tex" },
      {
        "input-files": [input],
        "output-file": output,
        writer: "markdown-raw_attribute",
        template: undefined,
      },
      {
        export: {
          cslStyle: "",
          enforceMarkSupport: false,
          htmlTemplate: "",
          latexTemplate: "",
          ...settings,
        },
        zkn: { linkFormat: "link|title" },
      },
      leadingFilters(settingsFilters(APPLICATION_FILTERS), ticked),
      [],
      directory,
      { mathJaxDirectory: directory, pandocDirectory: directory },
      directory,
    );
    await run("pandoc", ["--defaults", defaults, "--wrap=none"]);
    return (await readFile(output, "utf8")).trimEnd();
  }

  it("removes the tags, in each alphabet, and the space that a tag leaves", async function () {
    const text = "#lead A #tag word #goût, #日本語 (#inside) ##two# #🎉 end #last";

    assert.equal(await exported(text, UNTOUCHED), text);
    assert.equal(await exported(text, { ...UNTOUCHED, stripTags: true }), "A word , () end");
  });

  it("keeps each # that is no tag of the editor", async function () {
    const text = "x\\#no *\\#mark* `#code` $x$\\#y [[#Heading]] $$z$$ {#eq:z}";

    assert.equal(
      await exported(text, { ...UNTOUCHED, stripTags: true }),
      await exported(text, UNTOUCHED),
    );
  });

  it("removes, unlinks or keeps the internal links", async function () {
    const text = "A [[b]] and [[c|text]] and [web](https://example.org).";

    assert.equal(
      await exported(text, { ...UNTOUCHED, internalLinks: "full" }),
      "A and and [web](https://example.org).",
    );
    assert.equal(
      await exported(text, { ...UNTOUCHED, internalLinks: "unlink" }),
      "A b and text and [web](https://example.org).",
    );
    assert.match(await exported(text, UNTOUCHED), /\[b\]\(b\)\{\.wikilink\}/);
  });

  it("lets a document set both itself", async function () {
    const document = (zettlr: string): string => `---\nzettlr:\n  ${zettlr}\n---\n\nA [[b]] #tag`;

    assert.match(
      await exported(document("strip_tags: true"), UNTOUCHED),
      /A \[b\]\(b\)\{\.wikilink\}$/,
    );
    assert.match(
      await exported(document("strip_tags: false"), { stripTags: true, internalLinks: "unlink" }),
      /A b #tag$/,
    );
    assert.match(await exported(document("strip_links: full"), UNTOUCHED), /A #tag$/);
    assert.match(
      await exported(document("strip_links: no"), { stripTags: true, internalLinks: "full" }),
      /A \[b\]\(b\)\{\.wikilink\}$/,
    );
  });

  it("runs each filter one time when the list of the settings names it too", function () {
    assert.deepEqual(
      leadingFilters(settingsFilters(APPLICATION_FILTERS), [
        "tags.lua",
        "/profile/lua-filter/links.lua",
        "own.lua",
      ]),
      [...settingsFilters(APPLICATION_FILTERS), "own.lua"],
    );
  });

  it("gives the PDF recipe the same filters and values in a defaults file", async function () {
    const input = path.join(directory, "recipe.md");
    await writeFile(input, "A [[b]] #tag");
    const defaults = await writeSettingsDefaults(
      { stripTags: true, internalLinks: "unlink" },
      APPLICATION_FILTERS,
      directory,
    );

    const { stdout } = await run("pandoc", [
      `--defaults=${defaults}`,
      "--from=markdown+wikilinks_title_after_pipe",
      "--to=plain",
      input,
    ]);

    assert.equal(stdout.trimEnd(), "A b");
  });
});
