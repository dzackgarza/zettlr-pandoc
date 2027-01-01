/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Workspace links tests
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The requests about the links of the workspaces, against
 *                  the real index of real files.
 *
 * END HEADER
 */

import "./headless-electron-harness.cjs";
import { ChangeSet, Text } from "@codemirror/state";
import type { PathMove } from "@common/util/path-move";
import { strict as assert } from "assert";
import { mkdir, mkdtemp, rename, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { type BootedWorkspace, bootFsal } from "./fsal-seam";

describe("The links of the workspaces", function () {
  let root: string;
  let booted: BootedWorkspace;

  const at = (relativePath: string): string => path.join(root, relativePath);

  async function workspaceOf(files: Record<string, string>): Promise<void> {
    for (const [relativePath, text] of Object.entries(files)) {
      await mkdir(path.dirname(at(relativePath)), { recursive: true });
      await writeFile(at(relativePath), text);
    }
    booted = await bootFsal(root);
    await booted.indexed();
  }

  /** The text after the move of each document that the move changes, by its path. */
  async function afterMove(
    from: string,
    to: string,
    unsavedTexts: Record<string, string> = {},
  ): Promise<Record<string, string>> {
    const move: PathMove = { from: at(from), to: at(to) };
    const retargeted = await booted.service.invoke("workspace-links", {
      command: "retarget-links",
      payload: {
        move,
        unsavedTexts: Object.fromEntries(
          Object.entries(unsavedTexts).map(([relativePath, text]) => [at(relativePath), text]),
        ),
      },
    });
    return Object.fromEntries(
      retargeted.map(({ documentPath, source, edits }) => [
        path.relative(root, documentPath),
        ChangeSet.of(edits, source.length)
          .apply(Text.of(source.split("\n")))
          .toString(),
      ]),
    );
  }

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "workspace-links-"));
  });

  afterEach(async function () {
    await booted.shutdown();
    await rm(root, { recursive: true });
  });

  it("gives the documents that link to a document, and the ones it links to", async function () {
    await workspaceOf({
      "chain.md": "[[basis]] [[basis|again]] [[#Own]] [[nothing]]\n",
      "basis.md": "# Basis\n",
      "plan.md": "See [[chain#Step]].\n",
    });
    assert.deepEqual(
      await booted.service.invoke("workspace-links", {
        command: "related-documents",
        payload: { filePath: at("chain.md") },
      }),
      { inbound: [at("plan.md")], outbound: [at("basis.md")], reading: false },
    );
  });

  it("says that files are still being read, and when all of them are", async function () {
    await workspaceOf({ "chain.md": "[[basis]]\n", "basis.md": "# Basis\n" });
    const related = async (): Promise<{ inbound: string[]; reading: boolean }> =>
      await booted.service.invoke("workspace-links", {
        command: "related-documents",
        payload: { filePath: at("basis.md") },
      });
    const read = new Promise<void>((resolve) => {
      const stop = booted.service.on("workspace-indexed", () => {
        stop();
        resolve();
      });
    });
    const other = await mkdtemp(path.join(tmpdir(), "workspace-links-other-"));
    try {
      await writeFile(path.join(other, "plan.md"), "[[chain]]\n");
      booted.config.addPath(other);
      assert.equal((await related()).reading, true);
      await read;
      assert.deepEqual(await related(), {
        inbound: [at("chain.md")],
        outbound: [],
        reading: false,
      });
    } finally {
      await rm(other, { recursive: true });
    }
  });

  it("keeps an export waiting only for a link that another document can have as its name", async function () {
    await workspaceOf({ "chain.md": "# One\n\n# Two\n" });
    const other = await mkdtemp(path.join(tmpdir(), "workspace-links-other-"));
    const exportMap = async (markdown: string): Promise<{ links: object; reading: boolean }> => {
      const payload = { inputs: [{ path: at("chain.md"), markdown }] };
      const { links } = await booted.service.invoke("workspace-links", {
        command: "export-map",
        payload,
      });
      const { reading } = await booted.service.invoke("workspace-links", {
        command: "related-documents",
        payload: { filePath: at("chain.md") },
      });
      return { links, reading };
    };
    try {
      await writeFile(path.join(other, "chain.md"), "# Another\n");
      booted.config.addPath(other);
      assert.deepEqual(await exportMap("# One\n\n# Two\n\n[[#Two]] [[elsewhere]]\n"), {
        links: { "#Two": { input: 0, heading: 1 } },
        reading: true,
      });
      // Two documents have the name, so the link names none of them.
      assert.deepEqual(await exportMap("# One\n\n[[chain]]\n"), { links: {}, reading: false });
    } finally {
      await rm(other, { recursive: true });
    }
  });

  it("gives the graph with the missing targets, and without the links of a document to itself", async function () {
    await workspaceOf({
      "chain.md": "---\ntitle: The chain\n---\n[[basis]] [[#Own]] [[nothing]]\n",
      "basis.md": "# Basis\n",
    });
    booted.config.set("fileNameDisplay", "title");
    const graph = await booted.service.invoke("workspace-links", { command: "graph" });
    assert.deepEqual(
      graph.sort((a, b) => a.path.localeCompare(b.path)),
      [
        { path: at("basis.md"), name: "basis", links: [] },
        {
          path: at("chain.md"),
          name: "The chain",
          links: [
            { target: "basis", path: at("basis.md") },
            { target: "nothing", path: undefined },
          ],
        },
      ],
    );
  });

  it("tells the windows about a link that names another document since a rename", async function () {
    await workspaceOf({ "plan.md": "[[chain]]\n", "old.md": "# Chain\n" });
    const inboundOf = async (relativePath: string): Promise<string[]> => {
      const { inbound } = await booted.service.invoke("workspace-links", {
        command: "related-documents",
        payload: { filePath: at(relativePath) },
      });
      return inbound;
    };
    assert.deepEqual(await inboundOf("chain.md"), []);
    const changed = new Promise<void>((resolve) => {
      const stop = booted.service.on("workspace-links-changed", () => {
        stop();
        resolve();
      });
    });
    await rename(at("old.md"), at("chain.md"));
    await booted.service.invoke("workspace-index", {
      command: "path-moved",
      payload: { from: at("old.md"), to: at("chain.md") },
    });
    await changed;
    assert.deepEqual(await inboundOf("chain.md"), [at("plan.md")]);
  });

  it("gives the line of the heading that a link names", async function () {
    await workspaceOf({
      "chain.md":
        "---\ntitle: The chain\n---\n\n# First\n\nWords.\n\n## The *second* step {#sec:two}\n",
    });
    const lineOf = async (fragment: string): Promise<number | null> =>
      await booted.service.invoke("workspace-links", {
        command: "heading-line",
        payload: { path: at("chain.md"), fragment },
      });
    assert.equal(await lineOf("First"), 5);
    assert.equal(await lineOf("first"), 5);
    assert.equal(await lineOf("Third"), null);
  });

  it("gives the written form of the Markdown documents only", async function () {
    await workspaceOf({ "a/moduli.md": "", "b/moduli.md": "", "c/cusp.md": "", "plot.png": "" });
    const names = ["a/moduli.md", "c/cusp.md", "plot.png", "none.md"];
    assert.deepEqual(
      await booted.service.invoke("workspace-links", {
        command: "written-targets",
        payload: { filePaths: names.map(at) },
      }),
      { [at("a/moduli.md")]: "a/moduli", [at("c/cusp.md")]: "cusp" },
    );
  });

  it("gives what each wikilink of a text names", async function () {
    await workspaceOf({ "a/moduli.md": "", "b/moduli.md": "", "c/cusp.md": "" });
    assert.deepEqual(
      await booted.service.invoke("workspace-links", {
        command: "resolve-text",
        payload: { text: "[[cusp#Step|c]] [[moduli]] [[none]]\n", sourcePath: at("plan.md") },
      }),
      {
        cusp: { status: "resolved", path: at("c/cusp.md"), canonical: "cusp", relative: false },
        moduli: {
          status: "ambiguous",
          candidates: [
            { path: at("a/moduli.md"), canonical: "a/moduli" },
            { path: at("b/moduli.md"), canonical: "b/moduli" },
          ],
        },
        none: { status: "missing" },
      },
    );
  });

  describe("before a move", function () {
    it("gives the new text of each document with a link that the move breaks", async function () {
      await workspaceOf({
        "plan.md": "[[chain#Step|the step]] and [c](notes/chain.md) and [[basis]]\n",
        "notes/chain.md": "![](plot.png) [[basis]]\n",
        "notes/basis.md": "",
        "notes/plot.png": "",
      });
      assert.deepEqual(await afterMove("notes/chain.md", "archive/cusp.md"), {
        "plan.md": "[[cusp#Step|the step]] and [c](archive/cusp.md) and [[basis]]\n",
        "archive/cusp.md": "![](../notes/plot.png) [[basis]]\n",
      });
    });

    it("reads an open document from its text, not from its file", async function () {
      await workspaceOf({ "plan.md": "[[chain]]\n", "index.md": "", "chain.md": "" });
      assert.deepEqual(
        await afterMove("chain.md", "cusp.md", {
          "plan.md": "no link now\n",
          "index.md": "a new [[chain]]\n",
        }),
        { "index.md": "a new [[cusp]]\n" },
      );
    });

    it("does not count the file that the move replaces", async function () {
      await workspaceOf({ "plan.md": "[[a/chain]]\n", "a/chain.md": "", "b/chain.md": "" });
      assert.deepEqual(await afterMove("a/chain.md", "b/chain.md"), { "plan.md": "[[chain]]\n" });
    });

    it("keeps the links by a path from the workspace when the workspace itself moves", async function () {
      await workspaceOf({ "plan.md": "[[a/chain]]\n", "a/chain.md": "", "b/a/chain.md": "" });
      assert.deepEqual(await afterMove(".", "../moved-workspace"), {});
    });
  });
});
