/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        The rows of the file tree and of the file list
 * CVM-Role:        TESTING
 * License:         GNU GPL v3
 *
 * Description:     A virtual list has no nested components: the order, the
 *                  depth and the folder of each row come from explorerRows.
 *
 * END HEADER
 */

// Must be the first local import: it installs window.ipc before the stores
// read it at their module top level.
import "./document-collaboration-ipc-double";
import { strict as assert } from "assert";
import type { AnyDescriptor, DirDescriptor, OtherFileDescriptor } from "source/types/common/fsal";
import { explorerRows, ownerOf } from "source/win-main/file-manager/util/explorer-rows";

function folder(path: string): DirDescriptor {
  const cut = path.lastIndexOf("/");
  return {
    path,
    dir: path.slice(0, cut) || "/",
    name: path.slice(cut + 1),
    type: "directory",
    size: 0,
    modtime: 0,
    creationtime: 0,
    isGitRepository: false,
    metadataProblems: [],
    settings: {
      sorting: "name-up",
      explorer: {
        displayName: "inherit",
        sortMetadataKey: "",
        foldersFirst: null,
        projectFilter: "all",
      },
      icon: null,
      project: null,
      color: null,
      quartoManifest: null,
    },
  };
}

function file(path: string): OtherFileDescriptor {
  const cut = path.lastIndexOf("/");
  return {
    path,
    dir: path.slice(0, cut),
    name: path.slice(cut + 1),
    ext: ".png",
    type: "other",
    size: 0,
    modtime: 0,
    creationtime: 0,
  };
}

const OUTER = folder("/math");
const INNER = folder("/math/curves");
const CLOSED = folder("/math/surfaces");
const CUSP = file("/math/curves/cusp.png");
const COVER = file("/math/cover.png");
const CHILDREN = new Map<string, AnyDescriptor[]>([
  [OUTER.path, [COVER, INNER, CLOSED]],
  [INNER.path, [CUSP]],
]);

const byName = (_directory: DirDescriptor, children: readonly AnyDescriptor[]) =>
  [...children].sort((a, b) => a.name.localeCompare(b.name));

describe("The rows of the file manager", function () {
  it("come from top to bottom, with the children of an open folder below it", function () {
    const rows = explorerRows([OUTER], (dir) => CHILDREN.get(dir.path), byName);
    assert.deepEqual(
      rows.map((row) => [row.item.path, row.depth, row.open, ownerOf(row)?.path]),
      [
        [OUTER.path, 0, true, undefined],
        [COVER.path, 1, false, OUTER.path],
        [INNER.path, 1, true, OUTER.path],
        [CUSP.path, 2, false, INNER.path],
        [CLOSED.path, 1, false, OUTER.path],
      ],
    );
  });

  it("have a key of their own when a workspace is inside another one", function () {
    const rows = explorerRows([OUTER, INNER], (dir) => CHILDREN.get(dir.path), byName);
    assert.equal(rows.filter((row) => row.item === CUSP).length, 2);
    assert.equal(new Set(rows.map((row) => row.key)).size, rows.length);
  });
});
