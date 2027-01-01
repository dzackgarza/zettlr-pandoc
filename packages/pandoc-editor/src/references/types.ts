// Workspace-resolved Pandoc reference types, shared between the main process
// (FSAL-owned saved snapshots) and the renderer (live CodeMirror
// replacements). This is the typed model locked by issue #1.

import {
  PANDOC_CROSS_REFERENCE_EXAMPLES,
  PANDOC_CROSSREF_PREFIXES,
  QUARTO_FAMILY_ALIASES,
  THEOREM_FAMILY_METADATA,
  type TheoremFamilyPrefix,
} from "./pandoc-quick-reference";

/**
 * The explicit pandoc-crossref label families supported at launch.
 *
 * AUTHORITY (review B5): the tuple is DERIVED from the quick-reference
 * registry (PANDOC_CROSS_REFERENCE_EXAMPLES -> PANDOC_CROSSREF_PREFIXES),
 * which is the single owner of the crossref family set. The dependency
 * points this way because this module already consumes
 * theorem-family metadata from the same registry module; the reverse
 * direction would create an import cycle.
 */
export const CROSSREF_FAMILIES: readonly CrossrefFamily[] = PANDOC_CROSSREF_PREFIXES;

export type CrossrefFamily = (typeof PANDOC_CROSSREF_PREFIXES)[number];

/**
 * Theorem-like fenced-div label families, derived from the fixed prefix
 * registry so this model cannot drift from the export theorem filter.
 */
export type TheoremFamily = TheoremFamilyPrefix;

export const THEOREM_FAMILIES: readonly TheoremFamily[] = THEOREM_FAMILY_METADATA.map(
  (metadata) => metadata.prefix,
);

/**
 * Every supported reference family. Anything else (automatic heading IDs,
 * arbitrary anchors, `table:`-style near-misses) is outside the contract.
 */
export type ReferenceFamily = CrossrefFamily | TheoremFamily;

export const REFERENCE_FAMILIES: readonly ReferenceFamily[] = [
  ...CROSSREF_FAMILIES,
  ...THEOREM_FAMILIES,
];

function supportedFamily(prefix: string): ReferenceFamily | undefined {
  for (const family of REFERENCE_FAMILIES) {
    if (family === prefix) {
      return family;
    }
  }

  for (const alias of QUARTO_FAMILY_ALIASES) {
    if (alias.prefix === prefix) {
      return alias.family;
    }
  }

  return undefined;
}

/**
 * Returns the supported family of a full reference key, or undefined when the
 * key is structurally not a reference: no colon, an empty remainder after the
 * family (`thm:`), or a family outside the supported registry (`table:`).
 *
 * @param   {string}  key  The full authored key (colons preserved)
 *
 * @return  {ReferenceFamily|undefined}  The family, if supported
 */
export function referenceFamilyOf(key: string): ReferenceFamily | undefined {
  const parts = referenceKeyParts(key);
  return parts === undefined ? undefined : supportedFamily(parts.prefix);
}

/**
 * Whether Pandoc reads a key whole both as an identifier (`{#key}`) and as a
 * citation (`@key`). An identifier has letters, digits and `-_:.`
 * (`identifierAttr` of Text.Pandoc.Readers.Markdown). A citation key has its
 * punctuation only one at a time, and between letters, digits and `_`
 * (https://pandoc.org/MANUAL.html#citations).
 */
export function isReferenceKey(key: string): boolean {
  return (
    referenceFamilyOf(key) !== undefined && /^[\p{L}\p{N}_]+(?:[:.-][\p{L}\p{N}_]+)*$/u.test(key)
  );
}

export interface ReferenceKeyParts {
  prefix: string;
  separator: ":" | "-";
  remainder: string;
}

/**
 * Which cross-reference system renders a document. A document in a Quarto
 * project is rendered by Quarto; every other document is exported through
 * the ~/.pandoc recipes with pandoc-crossref.
 */
export type CrossReferenceSystem = "quarto" | "pandoc-crossref";

/**
 * The separator of a new label of a family. Quarto numbers a figure, a
 * table, an equation, a section and a listing only for an id with a hyphen
 * (`#fig-key`); pandoc-crossref reads a colon (`#fig:key`). A theorem is
 * numbered by the theorem filters of ~/.pandoc and of a book, which read a
 * colon in both systems (`#thm:key`).
 */
export function referenceLabelSeparator(
  family: ReferenceFamily,
  system: CrossReferenceSystem,
): ":" | "-" {
  const crossrefFamily = CROSSREF_FAMILIES.some((candidate) => candidate === family);
  return system === "quarto" && crossrefFamily ? "-" : ":";
}

export function referenceKeyParts(key: string): ReferenceKeyParts | undefined {
  const colon = key.indexOf(":");
  const hyphen = key.indexOf("-");
  const separatorIndex = colon > 0 && (hyphen < 0 || colon < hyphen) ? colon : hyphen;
  if (separatorIndex <= 0 || separatorIndex >= key.length - 1) {
    return undefined;
  }

  const separator = key[separatorIndex];
  if (separator !== ":" && separator !== "-") {
    return undefined;
  }

  return {
    prefix: key.slice(0, separatorIndex),
    separator,
    remainder: key.slice(separatorIndex + 1),
  };
}

/**
 * The display name of every supported reference family, DERIVED from the two
 * registries that own family identity and presentation.
 *
 * AUTHORITY: deriving by iteration — instead of joining the registries against
 * a second, hand-maintained label table — is what makes a family ADDED to a
 * registry arrive with a display name. Each derived record has to satisfy the
 * shared family/display shape, and the public lookup walks those same records
 * rather than asserting that Object.fromEntries produced an exhaustive object.
 * A newly added registry entry therefore carries its display name through the
 * same expression that introduces its family identity.
 */
interface ReferenceFamilyDisplay {
  family: ReferenceFamily;
  displayName: string;
}

const REFERENCE_FAMILY_DISPLAYS = [
  ...PANDOC_CROSS_REFERENCE_EXAMPLES.map((example) => ({
    family: example.prefix,
    displayName: example.displayName,
  })),
  ...THEOREM_FAMILY_METADATA.map((metadata) => ({
    family: metadata.prefix,
    displayName: metadata.displayName,
  })),
] satisfies readonly ReferenceFamilyDisplay[];

/**
 * The display name of a reference family ('thm' -> 'Theorem', 'fig' ->
 * 'Figure'): the single authority every reference view labels its rows from.
 * It is not the word of a reference: that word and its number depend on the
 * LaTeX template and come from the numbering (`reference-numbering.ts`).
 *
 * @param   {ReferenceFamily}  family  The reference family
 *
 * @return  {string}                   The capitalized display name
 */
export function referenceFamilyDisplayName(family: ReferenceFamily): string {
  for (const metadata of REFERENCE_FAMILY_DISPLAYS) {
    if (metadata.family === family) {
      return metadata.displayName;
    }
  }

  // ReferenceFamily is derived from the same two registries iterated above.
  // Reaching this point means those authorities no longer agree, so rendering
  // cannot fulfil its contract and must stop rather than return an empty label.
  throw new Error(`Reference family ${family} has no display metadata`);
}

/**
 * An exact authored character range within a document's markdown source.
 * `from` is inclusive, `to` is exclusive.
 */
export interface SourceRange {
  from: number;
  to: number;
}

/**
 * How a definition was authored: an explicit pandoc-crossref attribute id
 * (`{#fig:key}` on a figure, table caption, equation, heading, or listing), a
 * theorem-like fenced div (`::: {.theorem #thm:key}`), or the `\label{eq:key}`
 * of a row of raw TeX. Proof-like divs are never definitions.
 */
export type ReferenceSourceKind = "crossref-attr" | "theorem-div" | "tex-label";

/**
 * A single authored reference target.
 *
 * Contract details relied upon by the reference specs:
 *
 * - `range` spans the authored attribute that supplies the identifier (for
 *   `{#thm:key}` exactly `#thm:key`, for `{id="thm:key"}` exactly
 *   `id="thm:key"`), or the argument of a `\label`.
 * - `title` is the authored `title="…"` attribute for theorem divs, the
 *   caption text for tables, the alt text for figures, the `caption="…"`
 *   attribute for listings, the heading text for sections, and `undefined`
 *   when nothing was authored (equations). The property is always present.
 * - `previewSource` is the bounded authored excerpt shown in hovers: the
 *   complete fenced div block (opening `:::` line through the closing `:::`
 *   line) for theorem divs, the complete fenced code block for listings, the
 *   complete lines of the formula for equations, and otherwise the complete
 *   authored line bearing the id attribute.
 * - `enclosingSection` is the text of the nearest preceding heading (without
 *   its attribute block), or `undefined` when no heading precedes. The
 *   property is always present.
 */
export interface ReferenceDefinition {
  terms?: Array<{ selector: string; display: string }>;
  /** The full authored key, e.g. 'thm:main' (colons inside keys preserved) */
  key: string;
  family: ReferenceFamily;
  sourceKind: ReferenceSourceKind;
  documentPath: string;
  range: SourceRange;
  /**
   * The authored classes of the id-bearing attribute block (review B6):
   * `['theorem']` for `::: {.theorem #thm:key}`, empty when the block
   * authors no classes. Carried on the definition so consumers (e.g. the
   * class/prefix mismatch diagnostic) never re-parse previewSource, which
   * is a display excerpt, not a parsing surface.
   */
  classes: string[];
  title: string | undefined;
  previewSource: string;
  /**
   * The definitions that the document gives before the target for the TeX
   * commands in `previewSource`. The excerpt leaves its document, and its
   * formulas need them.
   */
  texDefinitions?: string;
  enclosingSection: string | undefined;
  sourceHash: string;
}

/**
 * What a LaTeX file adds to its LaTeX document: LaTeX reads a main file with
 * each file that it includes as one, and a reference finds a label in any of
 * them. Each name of a file is as written, and null when it has a macro in it,
 * so that only LaTeX knows the file.
 */
export interface LatexFile {
  /** Each label, also one whose key has no family. */
  labels: string[];
  /** The references to a key without a family; the others are `occurrences`. */
  references: TexLabel[];
  inputs: Array<string | null>;
  /** The main file that this one names for itself. */
  main?: string;
  /** Whether a LaTeX document starts with this file. */
  isMain: boolean;
  /** The documents whose labels this one finds too, each with a prefix (xr). */
  externals: Array<{ file: string | null; prefix: string }>;
}

/**
 * A `\label{…}` of TeX that is no `ReferenceDefinition`: one in a LaTeX file,
 * or one in the raw TeX of a Markdown document that Pandoc does not count,
 * such as that of a theorem environment. A reference in TeX finds it; a
 * `@key`, which Pandoc resolves, does not.
 */
export interface TexLabel {
  key: string;
  /** The argument of the command. */
  range: SourceRange;
}

/**
 * A single authored use of a reference key. Bibliography citations (keys
 * without a supported family prefix, e.g. `[@Ols04, Lem. 7.1]`) are never
 * occurrences.
 *
 * - `range` spans the authored `@key` token including the `@` sigil, or one
 *   key in the argument of a TeX command such as `\cref{thm:a,lem:b}`.
 * - `clusterRaw` is the authored cluster text: the `@key` token itself for
 *   bare occurrences, or the complete bracketed cluster (e.g.
 *   `[@thm:a; @lem:b]`) for bracketed occurrences, or the TeX command with
 *   its keys.
 */
export interface ReferenceOccurrence {
  /** What is around the key in `range`. Without it, an `@` is before the key. */
  wrapper?: { before: string; after: string };
  key: string;
  family: ReferenceFamily;
  range: SourceRange;
  syntaxKind: "bare" | "bracketed" | "tex";
  clusterRaw: string;
  documentPath: string;
  sourceHash: string;
}

/**
 * Project-membership status of a reference target relative to the active
 * Project: the target lives in the same file, in a file included in the
 * active Project, in an in-root file omitted from the active Project, in
 * another Project root, or in a standalone document outside any Project.
 * Status affects export warnings and insertion affordances, never whether
 * the editor can find or navigate to the target.
 */
export type ProjectReferenceStatus =
  | "same-file"
  | "in-active-project"
  | "omitted-from-active-project"
  | "another-project"
  | "standalone";

/**
 * One Project root visible to the reference layer (issue #1 Phase 7). This
 * is the pure projection of a DirDescriptor whose settings.project is
 * non-null: `rootPath` is the absolute directory path and `files` is the
 * ordered, project-relative (Unix-separator) ProjectSettings.files list.
 * Status computation takes these specs explicitly so it stays pure and
 * headless-testable — it never reads .ztr-directory files itself.
 */
export interface ProjectRootSpec {
  /** The absolute path of the Project's root directory */
  rootPath: string;
  /** The ordered project-relative export file list (ProjectSettings.files) */
  files: string[];
  /** The LaTeX template of the Project, if it has one that is not that of the settings */
  texTemplate?: string;
}

/**
 * The mechanical "append and continue" plan for inserting a reference to an
 * in-root file omitted from the active Project (issue #1 Phase 7).
 *
 * - `rootPath` is the active Project root whose ProjectSettings.files gains
 *   the appended entries (applied through the existing dir-settings surface:
 *   the 'update-project-properties' command -> FSAL.updateProject()).
 * - `appendFiles` lists the ordered project-relative paths to append: when
 *   the SOURCE document is itself omitted from the active Project it comes
 *   first, then the target — both are appended in one operation and BOTH are
 *   named in one confirmation toast.
 */
export interface AppendAndContinuePlan {
  /** The absolute root path of the active Project being amended */
  rootPath: string;
  /** Ordered project-relative paths to append to ProjectSettings.files */
  appendFiles: string[];
}

/**
 * The label of a theorem-like block whose prefix is no reference family, such
 * as `#q:main` on a `.question`. No reference can find the block, so it is no
 * definition; the lint names it where the document or another one refers to it.
 */
export interface MisnamedLabel {
  key: string;
  /** The label with the prefix that the class of the block takes. */
  corrected: string;
  range: SourceRange;
}

/**
 * An element of a document that a PDF numbers, or a heading. Those without a
 * label are here too, because the numbers after them depend on them.
 */
export type NumberedElement =
  | {
      kind: "heading";
      level: number;
      /** It has the class `unnumbered`, or it is in an element that has one number. */
      unnumbered?: true;
      /** It is in a list or a quote, and the outline does not list it. */
      unlisted?: true;
      label?: string;
    }
  | { kind: "theorem"; divClass: string; label?: string }
  | {
      kind: "fig";
      label?: string;
      /** The label of each image of a figure of many; null for an image without one */
      parts?: Array<string | null>;
    }
  | { kind: "eq" | "tbl" | "lst"; label?: string };

/**
 * The complete reference surface of one document. Definitions and
 * occurrences appear in document order. An open editor buffer completely
 * replaces the saved snapshot for the same document.
 */
export interface DocumentReferenceSnapshot {
  documentPath: string;
  sourceHash: string;
  definitions: ReferenceDefinition[];
  occurrences: ReferenceOccurrence[];
  texLabels: TexLabel[];
  /** Undefined for a Markdown document. */
  latex?: LatexFile;
  misnamed: MisnamedLabel[];
  /** The cited keys that start as a label does, with a prefix that is no reference family. */
  unknownPrefixes: string[];
  /** What the PDF of the document numbers, in the order of the text. */
  numbered: NumberedElement[];
  /** Where the block or the formula of each of them begins. */
  numberedAt: number[];
}

/** A position by its line and its column, both counted from zero. */
export interface LinePosition {
  line: number;
  column: number;
}

/**
 * The place of an author in a document: per-pane Back/Forward goes back to it,
 * and so does an editor that opens the document again. The text can be another
 * one by then, because the author dropped the unsaved part of it or another
 * program wrote the file. A place by line and column stays with its line, as the
 * view state of an editor of VS Code does (`ICodeEditorViewState`).
 */
export interface DocumentLocation {
  documentPath: string;
  /** Primary selection */
  selection: { anchor: LinePosition; head: LinePosition };
  /**
   * The first position that the viewport shows, and its distance from the top
   * of the viewport in pixels. The height of the text above it changes with the
   * width of the pane and with what is rendered; the place does not.
   */
  top: { position: LinePosition; margin: number };
  /** Collapsed fold ranges to restore */
  folds: SourceRange[];
  /** The length of the text that the folds belong to */
  textLength: number;
  /**
   * The mark that the editor of the document keeps at this place. It moves with
   * the text, as a mark of Vim does, so Back goes to the text that the author
   * left, also after lines came above it. An editor that made its state anew has
   * no such mark, and the line and the column say the place.
   */
  mark?: string;
}

/**
 * One previewed text replacement inside a workspace reference edit.
 */
export interface WorkspaceTextEdit {
  documentPath: string;
  range: SourceRange;
  insert: string;
}

/** The place of one definition in the present text of its document. */
export interface DefinitionPlace {
  documentPath: string;
  range: SourceRange;
}

/**
 * Conflict outcome of a workspace edit. Any concurrent-content mismatch
 * aborts the whole operation; there are no partial applications.
 */
export type WorkspaceEditConflict =
  | { status: "clean" }
  | {
      status: "conflict";
      documentPath: string;
      expectedSourceHash: string;
      actualSourceHash: string;
    };

/**
 * A previewed, hash-checked, atomic, undoable workspace edit (e.g. a
 * reference rename). Open buffers change through CodeMirror transactions and
 * remain unsaved; closed files change on disk.
 */
export interface WorkspaceReferenceEdit {
  /** The previewed edits, grouped over every affected document */
  edits: WorkspaceTextEdit[];
  /** Expected source hash per affected documentPath; mismatch aborts */
  expectedSourceHashes: Record<string, string>;
  /** Documents applied as open-buffer CodeMirror transactions */
  openBufferPaths: string[];
  /** Documents applied as closed-file disk writes */
  closedFilePaths: string[];
  /** The conflict result of the (attempted) application */
  conflict: WorkspaceEditConflict;
}
