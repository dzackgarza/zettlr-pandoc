import { markdownToAST } from "@dzack/pandoc-editor/markdown-utils/index";
import {
  extractReferences,
  hashDocumentSource,
} from "@dzack/pandoc-editor/references/extract-references";
import {
  QUARTO_FAMILY_ALIASES,
  REFERENCEABLE_DIV_CLASSES,
  THEOREM_CLASS_TO_PREFIX,
  THEOREM_FAMILY_METADATA,
} from "@dzack/pandoc-editor/references/pandoc-quick-reference";
import type { WorkspaceReferenceState } from "@dzack/pandoc-editor/references/reference-index";
import { semanticTerm } from "@dzack/pandoc-editor/references/semantic-term";
import {
  type DocumentReferenceSnapshot,
  REFERENCE_FAMILIES,
  type ReferenceDefinition,
  type ReferenceOccurrence,
} from "@dzack/pandoc-editor/references/types";
import type { TikzRenderRequest } from "@dzack/pandoc-editor/tikz/types";
import { SEMANTIC_DIV_CLASSES } from "@dzack/pandoc-editor/util/pandoc-div-model";
import type { WikilinkReading } from "@dzack/pandoc-editor/util/wikilink-resolution";
import { wikilinkTargetsIn } from "@dzack/pandoc-editor/util/wikilink-target";
import type { TikzCheckResult } from "source/workspace-service/tikz/ipc-contract";
import { collectTikzCompilerFindings } from "./tikz-compiler-findings";

/** Asks the owner of the TikZ figures how a figure compiles. */
export type CheckTikzFigure = (
  request: TikzRenderRequest,
  signal?: AbortSignal,
) => Promise<TikzCheckResult>;

export interface FlowmarkLintContextSource {
  homeDirectory: string;
  env: NodeJS.ProcessEnv;
  macroSources: readonly string[];
  macroAliases: readonly string[];
  wikilinks?: WikilinkReading;
  checkTikzFigure: CheckTikzFigure;
}

export interface FlowmarkLintDocumentOptions {
  bibliographies?: string[];
  projectRoots?: string[];

  references?: FlowmarkReferenceContext;
  /** Aborts when a newer version of the document replaces this one. */
  signal?: AbortSignal;
}

type FlowmarkResolution =
  | { status: "resolved" | "missing" }
  | { status: "duplicate"; definitions: { documentPath: string }[] };

export interface FlowmarkReferenceContext {
  snapshot: {
    documentPath: string;
    sourceHash: string;
    definitions: ReferenceDefinition[];
    occurrences: ReferenceOccurrence[];
  };
  resolutions: Record<string, FlowmarkResolution>;
  terms?: Record<string, string[]>;
}

export interface WorkspaceDefinitions {
  sites: ReadonlyMap<string, readonly string[]>;
  snapshots: ReadonlyMap<string, DocumentReferenceSnapshot>;
}

export function workspaceDefinitions(
  referenceState: WorkspaceReferenceState,
): WorkspaceDefinitions {
  const sites = new Map<string, string[]>();
  const snapshots = new Map<string, DocumentReferenceSnapshot>();
  for (const snapshot of referenceState.snapshots) {
    snapshots.set(snapshot.documentPath, snapshot);
    for (const definition of snapshot.definitions) {
      const known = sites.get(definition.key);
      if (known === undefined) {
        sites.set(definition.key, [snapshot.documentPath]);
      } else {
        known.push(snapshot.documentPath);
      }
    }
  }
  return { sites, snapshots };
}

export function flowmarkReferenceContext(
  documentPath: string,
  text: string,
  workspace: WorkspaceDefinitions,
): FlowmarkReferenceContext {
  const known = workspace.snapshots.get(documentPath);
  const { sourceHash, definitions, occurrences } =
    known?.sourceHash === hashDocumentSource(text) ? known : extractReferences(documentPath, text);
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
  return {
    snapshot: { documentPath, sourceHash, definitions, occurrences },
    resolutions,
    terms: Object.fromEntries(terms),
  };
}

export type FlowmarkWikilinkResolution =
  | { status: "resolved"; path: string; canonical: string; relative: boolean }
  | { status: "ambiguous"; candidates: { path: string; canonical: string }[] }
  | { status: "missing" };

export function wikilinkResolutions(
  text: string,
  documentPath: string,
  { index, linkFormat }: WikilinkReading,
): Record<string, FlowmarkWikilinkResolution> {
  return Object.fromEntries(
    wikilinkTargetsIn(markdownToAST(text, null, linkFormat)).map(
      (target): [string, FlowmarkWikilinkResolution] => {
        const resolution = index.resolve(target, documentPath);
        if (resolution.status !== "ambiguous") {
          return [target, resolution];
        }
        return [
          target,
          {
            status: "ambiguous",
            candidates: resolution.candidates.map((path) => ({
              path,
              canonical: index.canonical(path),
            })),
          },
        ];
      },
    ),
  );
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

export async function buildFlowmarkLintContext(
  text: string,
  documentPath: string,
  source: FlowmarkLintContextSource,
  options: FlowmarkLintDocumentOptions = {},
): Promise<Record<string, unknown>> {
  const tikzCompileDiagnostics = await collectTikzCompilerFindings(
    text,
    documentPath,
    async (request) => await source.checkTikzFigure(request, options.signal),
  );

  return {
    tex: flowmarkTexContext(source, options.projectRoots),
    references: {
      ...FLOWMARK_HOST_VOCABULARY.references,
      ...(options.bibliographies === undefined ? {} : { bibliographies: options.bibliographies }),
      ...(options.references === undefined ? {} : options.references),
    },
    ...(source.wikilinks === undefined
      ? {}
      : { wikilinks: { resolutions: wikilinkResolutions(text, documentPath, source.wikilinks) } }),
    compiler: {
      tikz: {
        diagnostics: tikzCompileDiagnostics,
      },
    },
  };
}
