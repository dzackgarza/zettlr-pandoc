/**
 * Mounts the production combined `@` completion surface for isolated visual
 * capture (issue #1, ledger C4). Follows the
 * editor-reference-chips-visual-entry.ts pattern: a REAL EditorView carries
 * the PRODUCTION autocomplete extension array (autocomplete/index.ts ),
 * the citation database is fed through its production effect, the labels are
 * the answer of the language server's own completion, and startCompletion()
 * opens the real tooltip DOM.
 *
 * The capture driver (reference-completion-visual-capture.mjs) uses the
 * exposed completionProbe* helpers to select specific options (for the
 * label info panel with its quick-help link and for the disabled
 * another-Project entry) and to prove the disabled entry's inert apply.
 */

import "./provision-renderer-window-seams";

import {
  acceptCompletion,
  currentCompletions,
  moveCompletionSelection,
  selectedCompletion,
  startCompletion,
} from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { defaultDark, defaultLight, editorTheme } from "@dzack/pandoc-editor/theme/editor";
import { autocomplete } from "source/common/modules/markdown-editor/autocomplete";
import { configField } from "source/common/modules/markdown-editor/util/configuration";
import "@dzack/pandoc-editor/editor.css";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import type { ProjectRootSpec } from "@dzack/pandoc-editor/references/types";
import loadIcons from "source/common/modules/window-register/load-icons";
import { AnsweredReferences } from "./document-references-seam";
import { openWindowWorkspaceService } from "./window-workspace-service";

declare global {
  interface Window {
    captureReady: Promise<void>;
    /** Moves the completion selection to the option with this label. */
    completionProbeSelect: (
      label: string,
    ) => Promise<{ selected: boolean; seen: Array<string | null> }>;
    /** The labels of every option on the open surface, in order. */
    completionProbeOptionLabels: () => string[];
    /** Accepts the selected option and reports the resulting document. */
    completionProbeAccept: () => string;
    /** The current document text. */
    completionProbeDoc: () => string;
  }
}

/** The works of the bibliography. */
const WORKS: CSLItem[] = [
  {
    id: "Ols04",
    type: "article-journal",
    author: [{ family: "Olsson" }],
    title: "Semistable degenerations and period spaces for polarized K3 surfaces",
  },
  {
    id: "Kod63",
    type: "article-journal",
    author: [{ family: "Kodaira" }],
    title: "On compact analytic surfaces II",
  },
  {
    id: "BHPV04",
    type: "book",
    author: [{ family: "Barth" }, { family: "Hulek" }, { family: "Peters" }],
    title: "Compact complex surfaces",
  },
];

/** ProjectA definitions: same-file/in-active-Project label entries. */
const theorems = `# Structural results

::: {.theorem #thm:torelli title="Torelli for Enriques"}
Two complex Enriques surfaces are isomorphic if and only if their period
points agree in the quotient of the type IV domain.
:::

$$ q(x) = x^2 $$ {#eq:intersection-form}
`;

const cobleTable = `# Coble lattices

| Lattice | Signature |
|---------|-----------|
| $U$     | $(1,1)$   |

: Coble lattices of Halphen type {#tbl:coble-lattices}
`;

/** The ProjectB definition: the disabled another-Project entry. */
const otherPaper = `# Companion paper

::: {.lemma #lem:kodaira:embedding title="Kodaira embedding for Halphen pencils"}
The linear system of a Halphen pencil of index two embeds the blown-up
plane whenever the base points are in general position.
:::
`;

/** The citing document being edited: the completion opens after its \`@\`. */
const citing = `# Halphen surfaces of index two

A Halphen surface of index two arises from a pencil of plane sextics with
nine double base points.

The input is @`;

const ACTIVE_PATH = "ProjectA/Halphen_Surfaces.md";

const PROJECT_ROOTS: ProjectRootSpec[] = [
  {
    rootPath: "ProjectA",
    files: ["Theorems.md", "Coble_Lattice_Table.md", "Halphen_Surfaces.md"],
  },
  {
    rootPath: "ProjectB",
    files: ["Other_Paper.md"],
  },
];

const workspace = new AnsweredReferences(
  [
    extractReferences("ProjectA/Theorems.md", theorems),
    extractReferences("ProjectA/Coble_Lattice_Table.md", cobleTable),
    extractReferences("ProjectB/Other_Paper.md", otherPaper),
  ],
  PROJECT_ROOTS,
  WORKS,
);

let view: EditorView;

async function mount(): Promise<void> {
  // The list also asks for the prose completions, and shows when each source answered.
  const notAsked = (): never => {
    throw new Error("The visual scene asks the dictionary for prose completions only");
  };
  const service = openWindowWorkspaceService((registry) => {
    registry.handle("dictionary-provider", {
      "get-prose-completions": () => ({ authored: [], language: [] }),
      "get-user-dictionary": notAsked,
      "set-user-dictionary": notAsked,
      suggest: notAsked,
      add: notAsked,
      "open-dictionary-folder": notAsked,
      "add-prose-completion": notAsked,
      "open-prose-completion-file": notAsked,
    });
  });
  Object.defineProperty(window, "ipc", {
    configurable: true,
    writable: true,
    value: {
      invoke: async (channel: string) => {
        throw new Error(`The visual scene has no main process for the channel ${channel}`);
      },
      on: () => () => {},
      send: (_channel: string, nonce: string) => {
        service.givePort(nonce);
      },
    },
  });
  await loadIcons();
  const dark = document.body.dataset.dark === "true";
  const query = new URLSearchParams(window.location.search).get("query") ?? "";
  const documentText = citing + query;

  const state = EditorState.create({
    doc: documentText,
    selection: { anchor: documentText.length },
    extensions: [
      markdownParser(),
      configField,
      EditorView.lineWrapping,
      editorTheme,
      dark ? defaultDark : defaultLight,
      autocomplete,
      workspace.requests(ACTIVE_PATH, () => view.state.doc),
    ],
  });

  const host = document.querySelector<HTMLElement>("#editor");
  if (host === null) {
    throw new Error("Visual capture host is missing");
  }

  view = new EditorView({ state, parent: host });

  await document.fonts.ready;
  view.focus();
  startCompletion(view);

  // The completion surface opens asynchronously; wait for the real tooltip
  // DOM rather than a fixed delay, and fail loudly if it never appears.
  for (let i = 0; i < 100; i++) {
    if (document.querySelector(".cm-tooltip-autocomplete") !== null) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("The completion tooltip never appeared");
}

window.completionProbeOptionLabels = () => {
  return currentCompletions(view.state).map((option) => option.label);
};

window.completionProbeSelect = async (
  label: string,
): Promise<{ selected: boolean; seen: Array<string | null> }> => {
  const seen: Array<string | null> = [];
  for (let i = 0; i < 20; i++) {
    const current = selectedCompletion(view.state)?.label ?? null;
    seen.push(current);
    if (current === label) {
      return { selected: true, seen };
    }
    moveCompletionSelection(true)(view);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  return { selected: false, seen };
};

window.completionProbeAccept = (): string => {
  acceptCompletion(view);
  return view.state.doc.toString();
};

window.completionProbeDoc = (): string => {
  return view.state.doc.toString();
};

window.captureReady = mount();
