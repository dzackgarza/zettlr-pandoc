/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Quarto manifest binding
 * CVM-Role:        Test
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     A workspace may name a manifest that lives somewhere else
 *                  in it. The binding is the input and the project is derived
 *                  from it on every load: .ztr-directory carries the pointer
 *                  and never a copy of what the manifest says, and a chapter
 *                  reached through the assembly's symlinks is the real file.
 *
 * END HEADER
 */

// The harness must load before any FSAL module: file-parser.ts reaches
// modules that read Electron when they load.
import "./headless-electron-harness.cjs";
import { strict as assert } from "assert";
import { realpathSync } from "fs";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import {
  bindQuartoManifest,
  changeSorting,
  parse as parseDirectory,
  unbindQuartoManifest,
} from "source/app/service-providers/fsal/fsal-directory";
import { documentTitle } from "source/common/util/document-title";
import type { DirectorySettings, ProjectSettings } from "source/types/common/fsal";
import { buildQuartoBookOutline } from "source/win-main/file-manager/quarto-book-outline";
import getMarkdownFileParser from "source/workspace-service/workspace-index/file-parser";
import { parse as parseFile } from "source/workspace-service/workspace-index/markdown-file";

const FIXTURE = path.resolve("test", "fixtures", "quarto-bound-book");
const BINDING = path.join(".book", "_quarto.yml");
const DEFAULT_EXPLORER = {
  displayName: "inherit",
  sortMetadataKey: "zettlr-order_",
  foldersFirst: null,
  projectFilter: "all",
} as const;

/** The settings a directory's dotfile holds, as they were written to disk. */
async function readDirectorySettings(directory: string): Promise<Partial<DirectorySettings>> {
  const text = await readFile(path.join(directory, ".ztr-directory"), "utf8");
  return JSON.parse(text) as Partial<DirectorySettings>;
}

function quartoManifest(
  project: ProjectSettings | null,
): Extract<ProjectSettings["manifest"], { kind: "quarto" }> {
  assert.notEqual(project, null, "the directory carries no project");
  const manifest = (project as ProjectSettings).manifest;
  assert.equal(manifest.kind, "quarto", `the project was derived from a ${manifest.kind} manifest`);
  return manifest as Extract<ProjectSettings["manifest"], { kind: "quarto" }>;
}

/**
 * The title that the app shows for each Markdown file of the prose below a
 * directory: the one in the FSAL descriptor of the file.
 */
async function documentTitles(directory: string): Promise<Map<string, string>> {
  const parser = getMarkdownFileParser("(\\d{14})", "link|title");
  const titles = new Map<string, string>();
  for (const name of await readdir(directory, { recursive: true })) {
    if (name.endsWith(".md") && !name.startsWith(".book")) {
      const descriptor = await parseFile(path.join(directory, name), null, parser);
      titles.set(descriptor.path, documentTitle(descriptor));
    }
  }
  return titles;
}

describe("a workspace bound to a manifest that lives elsewhere in it", function () {
  let workspace: string;

  beforeEach(async function () {
    const root = await mkdtemp(path.join(tmpdir(), "zettlr-quarto-binding-"));
    workspace = path.join(root, "writing");
    await cp(FIXTURE, workspace, { recursive: true, verbatimSymlinks: true });
  });

  afterEach(async function () {
    await rm(path.dirname(workspace), { recursive: true, force: true });
  });

  it("persists the binding alone, and derives the project from the manifest it names", async function () {
    const unbound = await parseDirectory(workspace);
    assert.equal(
      unbound.settings.project,
      null,
      "an unbound workspace holds no project: its root carries no manifest",
    );

    const outcome = await bindQuartoManifest(unbound, path.join(workspace, BINDING));
    assert.deepEqual(outcome, { kind: "bound", manifest: BINDING });

    assert.deepEqual(
      await readDirectorySettings(workspace),
      {
        sorting: "name-up",
        explorer: DEFAULT_EXPLORER,
        project: null,
        icon: null,
        color: null,
        quartoManifest: BINDING,
      },
      "the dotfile names where the manifest is and holds nothing the manifest says",
    );

    const bound = await parseDirectory(workspace);
    assert.equal(bound.settings.quartoManifest, BINDING);
    assert.equal(quartoManifest(bound.settings.project).path, path.join(workspace, BINDING));
    assert.equal(
      bound.settings.project?.title,
      "Writing",
      "the title comes from the bound manifest",
    );
  });

  it("re-reads the manifest on every load, so a stale project in the dotfile cannot shadow it", async function () {
    const stale: ProjectSettings = {
      manifest: {
        kind: "quarto",
        path: path.join(workspace, BINDING),
        bibliographies: [],
        navigation: [{ kind: "chapter", path: path.join(workspace, "index.md") }],
      },
      title: "A title the manifest has not said since",
      profiles: [],
      files: [path.join(workspace, "index.md")],
      cslStyle: "",
      templates: { tex: "", html: "" },
    };
    await writeFile(
      path.join(workspace, ".ztr-directory"),
      JSON.stringify({
        sorting: "name-up",
        project: stale,
        icon: null,
        color: null,
        quartoManifest: BINDING,
      }),
      "utf8",
    );

    const directory = await parseDirectory(workspace);

    assert.equal(directory.settings.project?.title, "Writing", "the manifest owns the title");
    assert.equal(
      quartoManifest(directory.settings.project).navigation.length,
      4,
      "the manifest owns the chapter order: one chapter and three parts",
    );
  });

  it("names every chapter by the file the assembly symlinks reach, not by the link beside the manifest", async function () {
    const directory = await parseDirectory(workspace);
    await bindQuartoManifest(directory, path.join(workspace, BINDING));

    assert.deepEqual(quartoManifest(directory.settings.project).navigation, [
      { kind: "chapter", path: "index.md" },
      {
        kind: "part",
        title: "Category theory",
        chapters: ["category-theory/framework/Bilinear-and-Quadratic-Forms.md"],
      },
      {
        kind: "part",
        title: "Coble surfaces",
        chapters: ["coble/lattices-and-moduli/coble-lattice-table.md"],
      },
      {
        kind: "part-file",
        path: "lattice-theory/index.md",
        chapters: ["lattice-theory/discriminant-forms.md"],
      },
    ]);
    assert.deepEqual(
      directory.settings.project?.files,
      [
        "index.md",
        "category-theory/framework/Bilinear-and-Quadratic-Forms.md",
        "coble/lattices-and-moduli/coble-lattice-table.md",
        "lattice-theory/index.md",
        "lattice-theory/discriminant-forms.md",
      ],
      "the file that names a part is a document of the book, before the chapters of its part",
    );
    assert.deepEqual(
      quartoManifest(directory.settings.project).bibliographies,
      [path.join(realpathSync(workspace), "references.bib")],
      "the bibliography the manifest inherits is the one file it names, reached through the assembly",
    );
  });

  it("titles a part that a file names from that file, and gives the file a place in the book", async function () {
    const directory = await parseDirectory(workspace);
    await bindQuartoManifest(directory, path.join(workspace, BINDING));
    const titles = await documentTitles(directory.path);
    const part = path.join(directory.path, "lattice-theory", "index.md");
    const chapter = path.join(directory.path, "lattice-theory", "discriminant-forms.md");

    const outline = buildQuartoBookOutline(
      directory.path,
      quartoManifest(directory.settings.project).navigation,
      (filePath) => {
        const title = titles.get(filePath);
        assert.ok(title !== undefined, `the workspace holds no document at ${filePath}`);
        return title;
      },
    );

    assert.deepEqual(
      outline.items.at(-1),
      {
        kind: "part-file",
        path: part,
        title: "Lattice theory",
        position: 4,
        chapters: [
          {
            path: chapter,
            title: "The discriminant form of an even lattice is a finite quadratic form.",
            position: 5,
          },
        ],
      },
      "the part has the title of its file and a row that opens the file",
    );
    assert.deepEqual(
      outline.orderedPaths.slice(-2),
      [part, chapter],
      "previous and next reach the file of the part",
    );
  });

  it("refuses a manifest outside the directory, and one that is not a file", async function () {
    const directory = await parseDirectory(workspace);
    const outside = path.resolve(workspace, "..", "_quarto.yml");
    await writeFile(outside, "project:\n  type: book\n", "utf8");

    assert.deepEqual(
      await bindQuartoManifest(directory, outside),
      { kind: "rejected", reason: "outside-directory" },
      "a chapter of a manifest above the workspace would fall outside it",
    );
    assert.deepEqual(await bindQuartoManifest(directory, path.join(workspace, ".book")), {
      kind: "rejected",
      reason: "not-a-file",
    });
    assert.equal(
      directory.settings.quartoManifest,
      null,
      "a refused binding leaves the directory unbound",
    );
    assert.equal(directory.settings.project, null);
  });

  it("leaves a project the user wrote themselves alone, manifest or no manifest", async function () {
    const authored: ProjectSettings = {
      manifest: { kind: "zettlr" },
      title: "The project the user made",
      profiles: ["PDF.yaml"],
      files: ["index.md"],
      cslStyle: "",
      templates: { tex: "", html: "" },
    };
    await writeFile(
      path.join(workspace, ".book", ".ztr-directory"),
      JSON.stringify({
        sorting: "name-up",
        project: authored,
        icon: null,
        color: null,
        quartoManifest: null,
      }),
      "utf8",
    );

    // The assembly directory carries the manifest, so deriving from it here is
    // exactly what would overwrite the project the user made.
    const directory = await parseDirectory(path.join(workspace, ".book"));

    assert.deepEqual(directory.settings.project, authored);
    await changeSorting(directory, "time-down");
    assert.deepEqual(
      (await readDirectorySettings(path.join(workspace, ".book"))).project,
      authored,
      "and it survives the next write of the directory settings",
    );
  });

  it("drops the project with the binding when the workspace is unbound", async function () {
    const directory = await parseDirectory(workspace);
    await bindQuartoManifest(directory, path.join(workspace, BINDING));

    await unbindQuartoManifest(directory);

    assert.equal(directory.settings.quartoManifest, null);
    assert.equal(
      directory.settings.project,
      null,
      "the derived project goes with the binding it came from",
    );
    const reloaded = await parseDirectory(workspace);
    assert.equal(reloaded.settings.project, null, "and it does not come back on the next load");
  });
});
