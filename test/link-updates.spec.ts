/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        LinkUpdates tests
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The edit of the links that follow a rename waits while the
 *                  author writes and renames again: real files, the real index
 *                  of their links, and the texts that the author has not saved.
 *
 * END HEADER
 */

import "./headless-electron-harness.cjs";
import type { WorkspaceEditProposal } from "@dts/common/workspace-edit";
import { editedText } from "@dzack/pandoc-editor/references/workspace-edit-preview";
import { strict as assert } from "assert";
import { mkdtemp, rename, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { LinkUpdates } from "source/app/util/link-update";
import { workspaceServiceOnDisk } from "./fsal-seam";

const INDEX = "See [[basis]] and [the basis](./basis.md#two) here.\n";

interface Offer {
  description: string;
  edit: () => Promise<WorkspaceEditProposal | undefined>;
  withdrawn: boolean;
}

describe("the edit of the links that follow a rename", function () {
  let root: string;
  let offers: Offer[];
  let unsaved: Map<string, string>;
  let updates: LinkUpdates;

  const at = (name: string): string => path.join(root, name);

  beforeEach(async function () {
    root = await mkdtemp(path.join(tmpdir(), "link-updates-"));
    await writeFile(at("index.md"), INDEX);
    await writeFile(at("basis.md"), "# Basis\n\nBack to [[index]].\n");
    offers = [];
    unsaved = new Map();
    updates = new LinkUpdates({
      commands: {
        offer: (_title, description, edit, withdrawn) => {
          const offer: Offer = { description, edit, withdrawn: false };
          withdrawn?.addEventListener("abort", () => {
            offer.withdrawn = true;
          });
          offers.push(offer);
        },
      },
      documents: {
        get loadedDocuments() {
          return [...unsaved.keys()].map((filePath) => ({ filePath }));
        },
        unsavedText: (filePath) => unsaved.get(filePath),
      },
      workspaceService: workspaceServiceOnDisk(() => [root]),
    });
  });

  afterEach(async function () {
    await rm(root, { recursive: true });
  });

  async function renamed(from: string, to: string): Promise<void> {
    const offer = await updates.of({ from: at(from), to: at(to) });
    await rename(at(from), at(to));
    await offer();
  }

  /** The text of each document after the edit, by its name. */
  async function afterEdit(texts: Record<string, string>): Promise<Record<string, string>> {
    const proposal = await offers.at(-1)?.edit();
    assert.ok(proposal !== undefined, "there is an edit");
    const names = [...new Set(proposal.edits.map(({ documentPath }) => documentPath))];
    return Object.fromEntries(
      names.map((documentPath) => {
        const name = path.relative(root, documentPath);
        const edits = proposal.edits.filter((edit) => edit.documentPath === documentPath);
        return [name, editedText(texts[name], edits)];
      }),
    );
  }

  it("applies to the text that the author wrote while it waited", async function () {
    await renamed("basis.md", "frame.md");
    const typed = `A new first line.\n\n${INDEX}More at the end.\n`;
    unsaved.set(at("index.md"), typed);
    assert.deepEqual(await afterEdit({ "index.md": typed }), {
      "index.md":
        "A new first line.\n\nSee [[frame]] and [the basis](./frame.md#two) here.\nMore at the end.\n",
    });
  });

  it("leaves a link alone that the author changed while it waited", async function () {
    await renamed("basis.md", "frame.md");
    const typed = INDEX.replace("[[basis]]", "[[bases]]");
    unsaved.set(at("index.md"), typed);
    assert.deepEqual(await afterEdit({ "index.md": typed }), {
      "index.md": "See [[bases]] and [the basis](./frame.md#two) here.\n",
    });
  });

  it("joins the edit of a second rename of the same file", async function () {
    await renamed("basis.md", "farme.md");
    await renamed("farme.md", "frame.md");
    assert.deepEqual(
      offers.map(({ withdrawn }) => withdrawn),
      [true, false],
      "one message waits",
    );
    assert.ok(offers[1].description.startsWith(`${at("basis.md")} moved to ${at("frame.md")}.`));
    assert.deepEqual(await afterEdit({ "index.md": INDEX }), {
      "index.md": "See [[frame]] and [the basis](./frame.md#two) here.\n",
    });
  });

  it("joins the edit of a rename of the document that has the links", async function () {
    await renamed("basis.md", "frame.md");
    await renamed("index.md", "start.md");
    assert.deepEqual(
      await afterEdit({ "start.md": INDEX, "frame.md": "# Basis\n\nBack to [[index]].\n" }),
      {
        "start.md": "See [[frame]] and [the basis](./frame.md#two) here.\n",
        "frame.md": "# Basis\n\nBack to [[start]].\n",
      },
    );
  });

  it("goes away when the file gets its first name back", async function () {
    await renamed("basis.md", "frame.md");
    await renamed("frame.md", "basis.md");
    assert.deepEqual(
      offers.map(({ withdrawn }) => withdrawn),
      [true],
    );
  });
});
