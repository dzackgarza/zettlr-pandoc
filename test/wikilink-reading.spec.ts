import { strict as assert } from "node:assert";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type FSAL from "source/app/service-providers/fsal";
import { buildFlowmarkLintContext } from "source/app/util/flowmark-lint-context";
import { WikilinkIndex } from "source/common/util/wikilink-resolution";
import { bootFilteredFsal } from "./fsal-seam";
import { messageBoxes } from "./headless-electron-harness.cjs";

const TITLE_FIRST = [
  "# Notes",
  "",
  "See [[the lattices|lattices]] and [[genus]].",
  "",
  "```",
  "[[in a code block]]",
  "```",
  "",
  "The text `[[in code]]` is code.",
  "",
].join("\n");

const RESTART_LATER = 1;

const LINK_FIRST = TITLE_FIRST.replace("[[the lattices|lattices]]", "[[lattices|the lattices]]");

describe("The wikilinks of a document", function () {
  let root: string;

  before(async function () {
    root = await mkdtemp(path.join(tmpdir(), "zettlr-wikilink-reading-"));
    await writeFile(path.join(root, "lattices.md"), "# Lattices\n");
    await writeFile(path.join(root, "genus.md"), "# Genus\n");
  });

  after(async function () {
    await rm(root, { recursive: true, force: true });
  });

  describe("in the FSAL with the link format title|link", function () {
    let fsal: FSAL;
    let notes: string;

    before(async function () {
      notes = path.join(root, "notes.md");
      await writeFile(notes, TITLE_FIRST);

      messageBoxes.answer = RESTART_LATER;
      fsal = await bootFilteredFsal(root, (config) => {
        config.set("zkn.linkFormat", "title|link");
      });
    });

    after(async function () {
      messageBoxes.answer = undefined;
      await fsal.shutdown();
      await rm(notes);
    });

    it("are the parts after the pipe, and no text in code", async function () {
      const descriptor = await fsal.getDescriptorFor(notes);
      assert.equal(descriptor.type, "file");
      assert.deepEqual(descriptor.type === "file" ? descriptor.links : null, ["lattices", "genus"]);
    });
  });

  describe("in the Flowmark lint context", function () {
    function contextFor(text: string, linkFormat: "link|title" | "title|link") {
      const documentPath = path.join(root, "notes.md");
      return buildFlowmarkLintContext(text, documentPath, {
        homeDirectory: root,
        env: {},
        macroSources: [],
        macroAliases: [],
        wikilinks: {
          index: new WikilinkIndex(
            ["lattices.md", "genus.md"].map((name) => ({
              path: path.join(root, name),
              root,
              id: "",
              title: undefined,
              aliases: [],
            })),
          ),
          linkFormat,
        },
        tikzRenderConfig: {
          tikzAssetDir: root,
          templatePath: path.join(root, "no-template.tex"),
          cacheDir: root,
          timeoutMs: 30_000,
          env: {},
        },
      });
    }

    function resolutions() {
      return {
        resolutions: Object.fromEntries(
          ["lattices", "genus"].map((name) => [
            name,
            {
              status: "resolved",
              path: path.join(root, `${name}.md`),
              canonical: name,
              relative: false,
            },
          ]),
        ),
      };
    }

    it("resolves the targets of the links and no text in code", async function () {
      const context = await contextFor(LINK_FIRST, "link|title");
      assert.deepEqual(context.wikilinks, resolutions());
    });

    it("resolves the parts after the pipe with the link format title|link", async function () {
      const context = await contextFor(TITLE_FIRST, "title|link");
      assert.deepEqual(context.wikilinks, resolutions());
    });
  });
});
