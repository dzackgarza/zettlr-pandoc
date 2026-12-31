/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Tests of the reading of the wikilinks of a document
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The wikilinks of a document are the links that the editor
 *                  parses, with the link format of the settings
 *                  (`zkn.linkFormat`): `[[x]]` in code is no link, and in
 *                  `[[title|link]]` the target is the part after the pipe. The
 *                  FSAL index and the Flowmark lint context read the same
 *                  links (#203).
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { FlowmarkWikilinkResolution } from "source/workspace-service/links/ipc-contract";
import { type BootedWorkspace, bootFilteredFsal, workspaceServiceOnDisk } from "./fsal-seam";
import { messageBoxes } from "./headless-electron-harness.cjs";

/** A note with two links, and the text of a link in a code block and in code. */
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

/** The button "Restart later" of the restart prompt of a setting. */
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
    let booted: BootedWorkspace;
    let notes: string;

    before(async function () {
      notes = path.join(root, "notes.md");
      await writeFile(notes, TITLE_FIRST);
      // The link format takes effect at a restart, and the app asks for one.
      messageBoxes.answer = RESTART_LATER;
      booted = await bootFilteredFsal(root, (config) => {
        config.set("zkn.linkFormat", "title|link");
      });
    });

    after(async function () {
      messageBoxes.answer = undefined;
      await booted.shutdown();
      await rm(notes);
    });

    it("are the parts after the pipe, and no text in code", async function () {
      const descriptor = await booted.descriptorOf(notes);
      assert.equal(descriptor.type, "file");
      assert.deepEqual(descriptor.type === "file" ? descriptor.links : null, ["lattices", "genus"]);
    });
  });

  describe("in the Flowmark lint context", function () {
    async function resolutionsOf(
      text: string,
      linkFormat: "link|title" | "title|link",
    ): Promise<Record<string, FlowmarkWikilinkResolution>> {
      const service = workspaceServiceOnDisk(
        () => [root],
        (config) => {
          config.set("zkn.linkFormat", linkFormat);
        },
      );
      return await service.invoke("workspace-links", {
        command: "resolve-text",
        payload: { text, sourcePath: path.join(root, "notes.md") },
      });
    }

    const resolved = (name: string): FlowmarkWikilinkResolution => ({
      status: "resolved",
      path: path.join(root, `${name}.md`),
      canonical: name,
      relative: false,
    });

    before(async function () {
      messageBoxes.answer = RESTART_LATER;
      await writeFile(path.join(root, "lattices.md"), "");
      await writeFile(path.join(root, "genus.md"), "");
    });

    after(function () {
      messageBoxes.answer = undefined;
    });

    it("resolves the targets of the links and no text in code", async function () {
      assert.deepEqual(await resolutionsOf(LINK_FIRST, "link|title"), {
        lattices: resolved("lattices"),
        genus: resolved("genus"),
      });
    });

    it("resolves the parts after the pipe with the link format title|link", async function () {
      assert.deepEqual(await resolutionsOf(TITLE_FIRST, "title|link"), {
        lattices: resolved("lattices"),
        genus: resolved("genus"),
      });
    });
  });
});
