/**
 * Mounts the production ReferenceSearchView (the launcher's reference search) with a
 * real workspace snapshot for the Chromium input probe
 * (reference-search-overlay-probe.mjs).
 *
 * The probe delivers the raw fixture documents; this entry runs the REAL
 * extractor over them, mounts the overlay with the resulting workspace
 * definitions, and records every jump intent the component emits.
 *
 * Component contract exercised here (locked red by
 * test/reference-search-overlay.spec.ts):
 *
 * - default export of source/win-main/launcher/ReferenceSearchView.vue
 * - props: { search: (text, matches, signal) => Promise } — asks the language
 *   server for the definitions that match the typed text; the entry answers
 *   from the table of the server
 * - the overlay autofocuses its query <input> on mount, so real keyboard
 *   input lands in it without programmatic focus
 * - every result row element carries data-reference-key and
 *   data-reference-path attributes and shows `Type — title`, key, and path
 * - Enter (or click) on the selected row emits a 'jump' event whose payload
 *   is { key, documentPath, range } for the chosen definition (the
 *   documents-provider open-file + selection jump PRECISION lands in
 *   Phase 5; the emitted intent object is the assertion target now)
 */

import "./provision-renderer-window-seams";

import type {
  DefinitionMatches,
  DefinitionQuery,
  ListedDefinition,
} from "@common/language-server/document-references";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import type {
  ProjectRootSpec,
  ReferenceDefinition,
  ReferenceOccurrence,
  SourceRange,
} from "@dzack/pandoc-editor/references/types";
import { createPinia } from "pinia";
import ReferenceSearchView from "source/win-main/launcher/ReferenceSearchView.vue";
import { ReferenceTable } from "source/workspace-service/references/reference-table";
import { createApp, nextTick } from "vue";
import editorConfig from "./fixtures/editor-config.json";
import { provideWindowConfig } from "./window-config-double";

// The preview of a row reads the configuration of the window.
provideWindowConfig(editorConfig);

interface ProbeDocument {
  path: string;
  content: string;
}

/** The US-16 ranking context of the plain scene (review A3). */
interface ProbeSearchContext {
  activeDocumentPath: string;
  projectRoots: ProjectRootSpec[];
}

interface JumpIntent {
  key: string;
  documentPath: string;
  range: SourceRange;
}

interface MountReport {
  componentAvailable: boolean;
  componentFailure: string | null;
  expectedIntent: JumpIntent | null;
}

interface ProbeRow {
  key: string | null;
  documentPath: string | null;
  /** The row's Project marker status attribute (review A3), if marked */
  projectStatus: string | null;
  text: string;
}

/** One expected citing location, computed with the real extractor. */
interface CitingLocation {
  documentPath: string;
  range: SourceRange;
  clusterRaw: string;
}

interface KeyedMountReport {
  componentAvailable: boolean;
  componentFailure: string | null;
  expectedCitingLocations: CitingLocation[];
}

interface KeyedProbeRow {
  documentPath: string | null;
  from: number | null;
  text: string;
}

interface ReadingProbeState {
  keys: Array<string | null>;
  highlighted: string | null;
  /** What the list says without a row, or below its rows. */
  message: string;
}

declare global {
  interface Window {
    referenceSearchProbeMount: (
      documents: ProbeDocument[],
      context?: ProbeSearchContext,
    ) => Promise<MountReport>;
    referenceSearchProbeState: () => {
      query: string | null;
      helpAffordancePresent: boolean;
      rows: ProbeRow[];
    };
    referenceSearchProbeJumpIntents: () => JumpIntent[];
    referenceSearchProbeOpenHelpCount: () => number;
    referenceSearchProbeMountKeyed: (
      documents: ProbeDocument[],
      key: string,
    ) => Promise<KeyedMountReport>;
    referenceSearchProbeKeyedState: () => {
      query: string | null;
      mode: string | null;
      rows: KeyedProbeRow[];
    };
    referenceSearchProbeOverlayPresent: () => boolean;
    referenceSearchProbeMountReading: () => void;
    referenceSearchProbeShown: () => Promise<ReadingProbeState>;
    referenceSearchProbeRead: (
      documents: ProbeDocument[],
      last: boolean,
    ) => Promise<ReadingProbeState>;
  }
}

const recordedJumpIntents: JumpIntent[] = [];
/** Every 'open-help' emission of the overlay (review A2, US-06). */
let recordedOpenHelpCount = 0;

window.referenceSearchProbeMount = async (
  documents: ProbeDocument[],
  context?: ProbeSearchContext,
): Promise<MountReport> => {
  const definitions: ReferenceDefinition[] = documents.flatMap(
    (document) => extractReferences(document.path, document.content).definitions,
  );

  const target = definitions.find((definition) => definition.key === "lem:kodaira:embedding");
  const expectedIntent: JumpIntent | null =
    target === undefined
      ? null
      : { key: target.key, documentPath: target.documentPath, range: target.range };

  const table = new ReferenceTable();
  for (const { rootPath, ...project } of context?.projectRoots ?? []) {
    table.setProject(rootPath, project);
  }
  for (const document of documents) {
    table.setDocument(document.path, extractReferences(document.path, document.content));
  }
  const overlayApp = createApp(ReferenceSearchView, {
    search: async (text: string, matches: DefinitionQuery["matches"]) =>
      table.searchDefinitions({ text, matches, limit: 100 }, context?.activeDocumentPath),
    occurrencesOf: async () => [],
    onJump: (intent: JumpIntent) => {
      recordedJumpIntents.push(intent);
      // Mirror the overlay's OWNER (App.vue): its jump handler sets
      // showReferenceSearch to false and closes the overlay, so the probe's
      // post-Enter frame shows the real closed state (ledger C4).
      overlayApp.unmount();
    },
    onOpenHelp: () => {
      recordedOpenHelpCount++;
    },
  });
  overlayApp.use(createPinia()).mount("#app");

  await nextTick();
  await document.fonts.ready;
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

  return { componentAvailable: true, componentFailure: null, expectedIntent };
};

window.referenceSearchProbeState = () => {
  const input = document.querySelector<HTMLInputElement>(".reference-search-view input");
  const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-reference-key]"));
  return {
    query: input?.value ?? null,
    helpAffordancePresent:
      document.querySelector(".reference-search-view [data-open-help]") !== null,
    rows: rows.map((row) => ({
      key: row.getAttribute("data-reference-key"),
      documentPath: row.getAttribute("data-reference-path"),
      projectStatus: row.getAttribute("data-project-status"),
      text: row.textContent ?? "",
    })),
  };
};

window.referenceSearchProbeJumpIntents = () => recordedJumpIntents;

window.referenceSearchProbeOpenHelpCount = () => recordedOpenHelpCount;

window.referenceSearchProbeOverlayPresent = () => {
  return document.querySelector(".reference-search-view") !== null;
};

/**
 * The Phase 8 reverse-lookup scene (issue #1 Phase 4 badge contract): a
 * definition's `N references` count badge dispatches
 * openReferenceSearchEffect.of({ key }) and the overlay must open PRE-KEYED
 * on that definition, presenting the workspace CITING LOCATIONS of exactly
 * that key — occurrence rows with contextual snippets and jump actions —
 * instead of the definition list.
 *
 * Component contract exercised here (locked red by the keyed specs in
 * test/reference-search-overlay.spec.ts):
 *
 * - props gain: {
 *     occurrencesOf: (key) => Promise     — asks the language server for the
 *                                           references to a key,
 *     initialRequest: ReferenceSearchRequest — the relayed effect payload:
 *                                           null keeps today's definition
 *                                           search; { key } opens the
 *                                           reverse lookup
 *   }
 * - the overlay root carries data-search-mode='definitions' |
 *   'citing-locations'
 * - a keyed request pre-populates the query input with the key
 * - in citing-locations mode every row is an OCCURRENCE row carrying
 *   data-occurrence-path and data-occurrence-from, showing the authored
 *   cluster snippet and the citing document's path, listed in workspace
 *   document order
 * - Enter (or click) on a row emits a 'jump' intent
 *   { key, documentPath, range } for that CITING LOCATION (the occurrence's
 *   exact authored range, not the definition's)
 */
window.referenceSearchProbeMountKeyed = async (
  documents: ProbeDocument[],
  key: string,
): Promise<KeyedMountReport> => {
  const snapshots = documents.map((document) => extractReferences(document.path, document.content));
  const occurrences: ReferenceOccurrence[] = snapshots.flatMap((snapshot) => snapshot.occurrences);

  const expectedCitingLocations: CitingLocation[] = occurrences
    .filter((occurrence) => occurrence.key === key)
    .map((occurrence) => ({
      documentPath: occurrence.documentPath,
      range: occurrence.range,
      clusterRaw: occurrence.clusterRaw,
    }));

  const keyedApp = createApp(ReferenceSearchView, {
    search: async () => ({ definitions: [], total: 0 }),
    occurrencesOf: async (asked: string) =>
      occurrences.filter((occurrence) => occurrence.key === asked),
    initialRequest: { key },
    onJump: (intent: JumpIntent) => {
      recordedJumpIntents.push(intent);
      // Mirror App.vue: the citing-location jump closes the overlay too.
      keyedApp.unmount();
    },
  });
  keyedApp.use(createPinia()).mount("#app");

  await nextTick();
  await document.fonts.ready;
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

  return { componentAvailable: true, componentFailure: null, expectedCitingLocations };
};

window.referenceSearchProbeKeyedState = () => {
  const overlay = document.querySelector<HTMLElement>(".reference-search-view");
  const input = document.querySelector<HTMLInputElement>(".reference-search-view input");
  const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-occurrence-path]"));
  return {
    query: input?.value ?? null,
    mode: overlay?.getAttribute("data-search-mode") ?? null,
    rows: rows.map((row) => {
      const from = row.getAttribute("data-occurrence-from");
      return {
        documentPath: row.getAttribute("data-occurrence-path"),
        from: from === null ? null : Number(from),
        text: row.textContent ?? "",
      };
    }),
  };
};

/**
 * The overlay over a workspace whose files are still being read: the spec says
 * which documents are read at each step, and whether they are all.
 */
let answerReading: (documents: ProbeDocument[], last: boolean) => void = () => {};

window.referenceSearchProbeMountReading = () => {
  createApp(ReferenceSearchView, {
    search: async (
      text: string,
      matches: DefinitionQuery["matches"],
      _signal: AbortSignal,
      onPart: (part: DefinitionMatches) => void,
    ) =>
      await new Promise<DefinitionMatches>((resolve) => {
        answerReading = (documents, last) => {
          const table = new ReferenceTable();
          for (const document of documents) {
            table.setDocument(document.path, extractReferences(document.path, document.content));
          }
          const found = table.searchDefinitions({ text, matches, limit: 100 }, undefined);
          if (last) {
            resolve(found);
          } else {
            onPart(found);
          }
        };
      }),
    occurrencesOf: async () => [],
    onJump: (intent: JumpIntent) => {
      recordedJumpIntents.push(intent);
    },
  })
    .use(createPinia())
    .mount("#app");
};

/** What the overlay of `referenceSearchProbeMountReading` shows after its next frame. */
window.referenceSearchProbeShown = async () => {
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  const rows = [...document.querySelectorAll("[data-reference-key]")];
  return {
    keys: rows.map((row) => row.getAttribute("data-reference-key")),
    highlighted:
      rows
        .find((row) => row.hasAttribute("data-highlighted"))
        ?.getAttribute("data-reference-key") ?? null,
    message: document.querySelector(".launcher-empty, .launcher-notice")?.textContent?.trim() ?? "",
  };
};

window.referenceSearchProbeRead = async (documents, last) => {
  answerReading(documents, last);
  return await window.referenceSearchProbeShown();
};
