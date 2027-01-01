/**
 * Computes previewed workspace reference-rename edits (issue #1, Phase 6).
 *
 * This module is the PURE half of the workspace rename protocol. It runs in
 * both the main process (ReferenceProvider 'preview-rename') and, for
 * previews, potentially the renderer, so it must stay renderer-safe: no Node
 * built-ins, no Electron, no CodeMirror imports, and no filesystem access.
 *
 * CONTRACT (locked red by test/compute-reference-edits.spec.ts):
 *
 * previewReferenceRename(snapshots, oldKey, newKey) computes the complete,
 * exact edit set renaming `oldKey` to `newKey` over the given merged
 * workspace snapshots (live overlays already substituted by the caller — the
 * function neither knows nor cares which documents are open buffers):
 *
 * - VALIDATION (typed rejections, never throws):
 *   - `malformed-key`: `newKey` has no supported `family:slug` shape, or Pandoc
 *     does not read it whole as an identifier and as a citation key.
 *   - `family-changed`: `newKey` parses to a supported family differing from
 *     `oldKey`'s family. Renames are prefix-preserving: `thm:a` -> `lem:b`
 *     is always rejected.
 *   - `collision`: `newKey` already has at least one definition or `\label`
 *     anywhere in the given documents (including `newKey === oldKey`: renaming a key onto
 *     itself is a collision with itself, never a silent no-op). The
 *     rejection names every colliding definition's documentPath. The one
 *     definition that `authored` names is no collision: the author wrote the
 *     new key there, and the rename is for the other places.
 *   - `unknown-key`: `oldKey` has no definition in the given snapshots, and
 *     no `authored` definition had it.
 *
 * - EDITS (on acceptance):
 *   - One edit per definition of `oldKey` replacing the full authored
 *     identifier attribute: `range` is exactly the definition's extracted
 *     range (spanning `#oldKey` or `id="oldKey"`), `insert` is `'#' + newKey`.
 *   - One edit per occurrence of `oldKey` replacing the authored `@` token:
 *     `range` is exactly the occurrence's extracted range (spanning
 *     `@oldKey` including the `@` sigil), `insert` is `'@' + newKey`. This
 *     covers bare occurrences and occurrences inside bracketed clusters;
 *     cluster punctuation, sibling keys, prefixes, suffixes, and locators
 *     are never touched. In TeX (`\cref{thm:a,lem:b}`) the range is the key
 *     alone, and so is the insert.
 *   - One edit per `\label` of TeX with `oldKey` (`texLabels`), because the
 *     references of TeX find it.
 *   - DUPLICATE-RENAME SEMANTICS (pinned reading of the issue #1 contract):
 *     renaming a duplicated key edits ALL of its definitions and ALL of its
 *     occurrences across every document. The typed model mandates that
 *     duplicates "always retain every definition and never select one
 *     silently" — a rename that touched only one duplicate definition would
 *     both silently select one AND silently split the key into a
 *     resolved/missing pair the author never wrote. The whole key is
 *     renamed, preserving its (diagnosed) duplicate state under the new
 *     name.
 *
 * - RESULT SHAPE (on acceptance):
 *   - `edit.edits` contains every edit, grouped per document in document
 *     order.
 *   - `edit.expectedSourceHashes` maps EXACTLY the touched documentPaths to
 *     the sourceHash of the snapshot the edits were computed against. The
 *     document of the `authored` definition counts as touched: the rename is
 *     a step of its undo history too.
 *   - `edit.openBufferPaths` and `edit.closedFilePaths` are EMPTY: the pure
 *     preview never partitions documents. Partitioning into open-buffer
 *     transactions vs closed-file disk writes happens at a HIGHER layer
 *     (ReferenceProvider commit, which owns the live-overlay map).
 *   - `edit.conflict` is `{ status: 'clean' }`: conflicts can only be
 *     discovered at commit time against current reality.
 */

import {
  type DefinitionPlace,
  type DocumentReferenceSnapshot,
  isReferenceKey,
  type ReferenceFamily,
  referenceFamilyOf,
  type SourceRange,
  type WorkspaceReferenceEdit,
  type WorkspaceTextEdit,
} from "./types";

/**
 * A typed reason for refusing to compute a rename. Rejections are values,
 * never exceptions: every caller (ipc surface, dialog, command) branches on
 * `kind` to present the refusal.
 */
export type ReferenceRenameRejection =
  | { kind: "malformed-key"; newKey: string }
  | { kind: "family-changed"; oldFamily: ReferenceFamily; newFamily: ReferenceFamily }
  | { kind: "collision"; newKey: string; definitionPaths: string[] }
  | { kind: "unknown-key"; oldKey: string };

/**
 * The outcome of a rename computation: either the complete WorkspaceReferenceEdit
 * or a typed rejection.
 */
export type ReferenceRenameResult =
  | { status: "ok"; edit: WorkspaceReferenceEdit }
  | { status: "rejected"; reason: ReferenceRenameRejection };

/**
 * Computes the previewed workspace rename of `oldKey` to `newKey` over the
 * merged snapshots, per the module contract above.
 *
 * VALIDATION ORDER (each rejection must stay independently reachable — the
 * discrimination specs fail on any blanket rejection):
 *
 * 1. `malformed-key`: `newKey` has no supported family, or Pandoc does not
 *    read it as one key (`isReferenceKey`). Checked first so a malformed
 *    replacement is never laundered into a family or collision rejection.
 * 2. `family-changed`: both keys parse to supported families and they
 *    differ. Checked before collision/unknown so a known key with a
 *    family-crossing replacement reports the actual violation.
 * 3. `collision`: `newKey` already has at least one definition anywhere
 *    (including `newKey === oldKey`), naming every colliding definition.
 * 4. `unknown-key`: `oldKey` has and had no definition in the given snapshots.
 *    Checked last: it must only fire when nothing more specific applies.
 *
 * @param   {DocumentReferenceSnapshot[]}  snapshots  The merged workspace snapshots
 * @param   {string}                       oldKey     The full key being renamed
 * @param   {string}                       newKey     The full replacement key
 * @param   {DefinitionPlace}             authored   The definition where the author wrote
 *                                                    the new key in place of the old one
 *
 * @return  {ReferenceRenameResult}                   The edit or a typed rejection
 */
export function previewReferenceRename(
  snapshots: DocumentReferenceSnapshot[],
  oldKey: string,
  newKey: string,
  authored?: DefinitionPlace,
): ReferenceRenameResult {
  // 1. Structural validation of the replacement key
  const newFamily = referenceFamilyOf(newKey);
  if (newFamily === undefined || !isReferenceKey(newKey)) {
    return { status: "rejected", reason: { kind: "malformed-key", newKey } };
  }

  // 2. Prefix preservation: renames never move a key across families. An
  // oldKey without a supported family cannot be defined anywhere, so it
  // falls through to the unknown-key rejection below.
  const oldFamily = referenceFamilyOf(oldKey);
  if (oldFamily !== undefined && newFamily !== oldFamily) {
    return { status: "rejected", reason: { kind: "family-changed", oldFamily, newFamily } };
  }

  // 3. Collision: the replacement key must be defined nowhere (a self-rename
  // collides with itself, never a silent no-op).
  const isAuthored = (documentPath: string, { from }: SourceRange): boolean =>
    documentPath === authored?.documentPath && from === authored.range.from;
  const collidingPaths = snapshots
    .filter(({ documentPath, definitions, texLabels }) =>
      [...definitions, ...texLabels].some(
        ({ key, range }) => key === newKey && !isAuthored(documentPath, range),
      ),
    )
    .map((snapshot) => snapshot.documentPath);
  if (collidingPaths.length > 0) {
    return {
      status: "rejected",
      reason: { kind: "collision", newKey, definitionPaths: collidingPaths },
    };
  }

  // 4. The old key must actually be defined somewhere in the workspace.
  const isDefined = snapshots.some(({ documentPath, definitions }) =>
    definitions.some(
      ({ key, range }) => key === oldKey || (key === newKey && isAuthored(documentPath, range)),
    ),
  );
  if (!isDefined) {
    return { status: "rejected", reason: { kind: "unknown-key", oldKey } };
  }

  // Edit computation: EVERY definition and EVERY occurrence of oldKey across
  // every document (pinned duplicate-rename semantics), grouped per document
  // in document order, ordered by range within each document.
  const edits: WorkspaceTextEdit[] = [];
  const expectedSourceHashes: Record<string, string> = {};

  for (const snapshot of snapshots) {
    const documentEdits: WorkspaceTextEdit[] = [];

    for (const definition of snapshot.definitions) {
      if (definition.key === oldKey) {
        const sigil = definition.sourceKind === "tex-label" ? "" : "#";
        documentEdits.push({
          documentPath: snapshot.documentPath,
          range: { ...definition.range },
          insert: sigil + newKey,
        });
      }
    }

    for (const label of snapshot.texLabels) {
      if (label.key === oldKey) {
        documentEdits.push({
          documentPath: snapshot.documentPath,
          range: { ...label.range },
          insert: newKey,
        });
      }
    }

    for (const occurrence of snapshot.occurrences) {
      if (occurrence.key === oldKey) {
        const { before, after } = occurrence.wrapper ?? { before: "@", after: "" };
        documentEdits.push({
          documentPath: snapshot.documentPath,
          range: { ...occurrence.range },
          insert: before + newKey + after,
        });
      }
    }

    if (documentEdits.length === 0 && snapshot.documentPath !== authored?.documentPath) {
      continue;
    }

    edits.push(...documentEdits.sort((a, b) => a.range.from - b.range.from));
    expectedSourceHashes[snapshot.documentPath] = snapshot.sourceHash;
  }

  return {
    status: "ok",
    edit: {
      edits,
      expectedSourceHashes,
      openBufferPaths: [],
      closedFilePaths: [],
      conflict: { status: "clean" },
    },
  };
}
