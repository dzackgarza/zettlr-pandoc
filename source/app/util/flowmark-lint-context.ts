import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import { language } from "@dzack/pandoc-editor/references/generated/authoring";
import {
  QUARTO_FAMILY_ALIASES,
  REFERENCEABLE_DIV_CLASSES,
  THEOREM_CLASS_TO_PREFIX,
  THEOREM_FAMILY_METADATA,
} from "@dzack/pandoc-editor/references/pandoc-quick-reference";
import { semanticTerm } from "@dzack/pandoc-editor/references/semantic-term";
import { hashDocumentSource } from "@dzack/pandoc-editor/references/source-hash";
import {
  type DocumentReferenceSnapshot,
  REFERENCE_FAMILIES,
  type ReferenceDefinition,
  type ReferenceFamily,
  type ReferenceOccurrence,
} from "@dzack/pandoc-editor/references/types";
import { SEMANTIC_DIV_CLASSES } from "@dzack/pandoc-editor/util/pandoc-div-model";
import type { FlowmarkWikilinkResolution } from "source/workspace-service/links/ipc-contract";
import type { TikzCompilerFinding } from "./tikz-compiler-findings";

export interface FlowmarkLintContextSource {
  homeDirectory: string;
  env: NodeJS.ProcessEnv;
  macroSources: readonly string[];
  macroAliases: readonly string[];
}

/** What a lint of one document reads besides the text and the shared sources. */
export interface FlowmarkLintDocumentOptions {
  /** Without it, Flowmark reads the `bibliography` metadata of the document. */
  bibliographies?: string[];
  projectRoots?: string[];
  references?: FlowmarkReferenceContext;
  /** What each wikilink target of the document names. */
  wikilinks?: Record<string, FlowmarkWikilinkResolution>;
  /** What the TeX compiler says about the figures of the document. */
  tikzFindings?: TikzCompilerFinding[];
}

type FlowmarkResolution =
  | { status: "resolved" | "missing" }
  | { status: "duplicate"; definitions: { documentPath: string }[] };

export interface FlowmarkReferenceContext {
  snapshot: {
    documentPath: string;
    sourceHash: string;
    definitions: ReferenceDefinition[];
    /** A key without a family is there only for a LaTeX file, which has such labels. */
    occurrences: Array<Omit<ReferenceOccurrence, "family"> & { family: ReferenceFamily | "" }>;
    unknownPrefixes: string[];
  };
  resolutions: Record<string, FlowmarkResolution>;
  terms?: Record<string, string[]>;
  /**
   * The blocks of other documents that this one refers to by a label with an
   * unknown prefix, such as `q:main` for a `.question`.
   */
  misnamed_labels: Record<string, { documentPath: string; corrected: string }>;
}

/** The documents that define each label, and what each document defines. */
export interface WorkspaceDefinitions {
  sites: ReadonlyMap<string, readonly string[]>;
  /** The documents that give a block each label with an unknown prefix. */
  misnamed: ReadonlyMap<string, readonly string[]>;
  /** The documents that give each label in TeX, where only a reference in TeX finds it. */
  texLabels: ReadonlyMap<string, readonly string[]>;
  snapshots: ReadonlyMap<string, DocumentReferenceSnapshot>;
}

export function flowmarkReferenceContext(
  documentPath: string,
  text: string,
  workspace: WorkspaceDefinitions,
): FlowmarkReferenceContext {
  const known = workspace.snapshots.get(documentPath);
  const snapshot =
    known?.sourceHash === hashDocumentSource(text) ? known : extractReferences(documentPath, text);
  const { sourceHash, definitions, unknownPrefixes } = snapshot;
  const ownTexLabels = new Set(snapshot.texLabels.map(({ key }) => key));
  const definedKeys = new Set(definitions.map(({ key }) => key));
  // Flowmark resolves a label, not a reference. A label that only TeX gives is
  // missing to each `@key`, and no reference in TeX to it is a finding.
  const occurrences = snapshot.occurrences.filter(
    ({ key, syntaxKind }) =>
      syntaxKind !== "tex" ||
      definedKeys.has(key) ||
      workspace.sites.has(key) ||
      !(ownTexLabels.has(key) || workspace.texLabels.has(key)),
  );
  const ownSites = new Map<string, string[]>();
  for (const definition of definitions) {
    const sites = ownSites.get(definition.key);
    if (sites === undefined) {
      ownSites.set(definition.key, [documentPath]);
    } else {
      sites.push(documentPath);
    }
  }

  const resolve = (key: string): FlowmarkResolution => {
    const workspaceSites = workspace.sites.get(key);
    const own = ownSites.get(key);
    const sites = [
      ...(workspaceSites === undefined
        ? []
        : workspaceSites.filter((site) => site !== documentPath)),
      ...(own === undefined ? [] : own),
    ].sort();
    if (sites.length === 0) {
      return { status: "missing" };
    }
    if (sites.length === 1) {
      return { status: "resolved" };
    }
    return { status: "duplicate", definitions: sites.map((site) => ({ documentPath: site })) };
  };
  const keys = new Set([...ownSites.keys(), ...occurrences.map((occurrence) => occurrence.key)]);
  const resolved = new Map(
    [...keys].map((key): [string, FlowmarkResolution] => [key, resolve(key)]),
  );
  if ([...resolved.values()].some((resolution) => resolution.status === "missing")) {
    for (const key of workspace.sites.keys()) {
      const resolution = resolved.get(key) ?? resolve(key);
      if (resolution.status !== "missing") {
        resolved.set(key, resolution);
      }
    }
  }

  const resolutions = Object.fromEntries(
    [...resolved].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  const terms = new Map<string, string[]>();
  const requested = new Set(
    occurrences.flatMap((occurrence) =>
      semanticTerm(occurrence.clusterRaw) ? [occurrence.key] : [],
    ),
  );
  for (const file of new Set([...requested].flatMap((key) => workspace.sites.get(key) ?? []))) {
    const snapshot = workspace.snapshots.get(file);
    if (!snapshot || file === documentPath) continue;
    for (const definition of snapshot.definitions) {
      if (!requested.has(definition.key) || definition.terms === undefined) continue;
      const keys = terms.get(definition.key) ?? [];
      keys.push(...definition.terms.map((form) => form.selector));
      terms.set(definition.key, keys);
    }
  }
  const misnamed: FlowmarkReferenceContext["misnamed_labels"] = {};
  for (const key of unknownPrefixes) {
    const [site] = (workspace.misnamed.get(key) ?? []).filter((file) => file !== documentPath);
    const label = workspace.snapshots.get(site)?.misnamed.find((block) => block.key === key);
    if (label !== undefined) {
      misnamed[key] = { documentPath: site, corrected: label.corrected };
    }
  }
  return {
    snapshot: { documentPath, sourceHash, definitions, occurrences, unknownPrefixes },
    resolutions,
    terms: Object.fromEntries(terms),
    misnamed_labels: misnamed,
  };
}

export const FLOWMARK_HOST_VOCABULARY = {
  packages: ["amsmath", "amssymb"],
  references: {
    reference_families: [...REFERENCE_FAMILIES],
    theorem_families: THEOREM_FAMILY_METADATA.map((metadata) => metadata.prefix),
    family_aliases: Object.fromEntries(
      QUARTO_FAMILY_ALIASES.map((alias) => [alias.prefix, alias.family]),
    ),
    referenceable_div_classes: [...REFERENCEABLE_DIV_CLASSES],
    proof_div_classes: Object.entries(SEMANTIC_DIV_CLASSES)
      .filter(([, family]) => family === "proof")
      .map(([name]) => name),
    theorem_class_to_prefix: { ...THEOREM_CLASS_TO_PREFIX },
    term_prefix: language.terms.prefix,
  },
};

export function flowmarkTexContext(
  source: Pick<
    FlowmarkLintContextSource,
    "homeDirectory" | "env" | "macroSources" | "macroAliases"
  >,
  projectRoots: string[] | undefined,
): Record<string, unknown> {
  return {
    home_directory: source.homeDirectory,

    ...(source.env.TEXINPUTS === undefined ? {} : { texinputs: source.env.TEXINPUTS }),
    ...(projectRoots === undefined ? {} : { project_roots: projectRoots }),
    macro_sources: [...source.macroSources],
    macro_aliases: [...source.macroAliases],
    packages: [...FLOWMARK_HOST_VOCABULARY.packages],
  };
}

export function buildFlowmarkLintContext(
  source: FlowmarkLintContextSource,
  options: FlowmarkLintDocumentOptions = {},
): Record<string, unknown> {
  return {
    tex: flowmarkTexContext(source, options.projectRoots),
    references: {
      ...FLOWMARK_HOST_VOCABULARY.references,
      ...(options.bibliographies === undefined ? {} : { bibliographies: options.bibliographies }),
      ...(options.references === undefined ? {} : options.references),
    },
    ...(options.wikilinks === undefined ? {} : { wikilinks: { resolutions: options.wikilinks } }),
    compiler: {
      tikz: {
        diagnostics: options.tikzFindings ?? [],
      },
    },
  };
}
