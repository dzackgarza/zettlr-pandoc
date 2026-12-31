/**
 * Mounts the recoverable reference-error scene for the Chromium probe
 * (reference-error-surface-probe.mjs). Issue #1, Phase 8 red (workstream 5).
 *
 * The scene: a REAL CodeMirror editor is on screen, and a request for the
 * references of the workspace rejects, as it does when the language server
 * ends. The production boundary under test is
 * source/common/util/run-recoverably.ts.
 *
 * Contract exercised here (locked red by
 * test/reference-error-surface.spec.ts):
 *
 * - the failed invocation returns the typed outcome { status: 'failed' } —
 *   never fabricated data, never a rethrow;
 * - EXACTLY ONE closable error toast (the show-toast surface:
 *   #zettlr-toast-container .zettlr-toast.error) appears, naming the failed
 *   operation;
 * - clicking the toast dismisses it, leaving nothing behind;
 * - no error and no unhandled rejection ever reaches the window (an escaped
 *   rejection is what produces the uncloseable runtime-error overlay the
 *   contract forbids);
 * - the editor stays interactive throughout: real keyboard input typed
 *   after the dismissal lands in the document.
 */

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { type RecoverableOutcome, runRecoverably } from "@common/util/run-recoverably";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";

interface ToastState {
  text: string;
  isError: boolean;
  dismissLabel: string | null;
}

declare global {
  interface Window {
    errorSurfaceProbeRun: () => Promise<RecoverableOutcome<never>>;
    errorSurfaceProbeToastState: () => ToastState[];
    errorSurfaceProbeDismiss: () => boolean;
    errorSurfaceProbeFocusEditor: () => void;
    errorSurfaceProbeEditorText: () => string;
    errorSurfaceProbeUncaught: () => string[];
  }
}

const uncaught: string[] = [];
window.addEventListener("error", (event) => {
  uncaught.push(`error: ${String(event.error ?? event.message)}`);
});
window.addEventListener("unhandledrejection", (event) => {
  uncaught.push(`unhandledrejection: ${String(event.reason)}`);
});

// This visual renderer fixture intentionally runs without the app preload.
// Durable renderer-error logging is now part of the production recoverable
// boundary, so provide only that one preload seam here. Persistence itself is
// covered against the real LogProvider IPC handler in
// test/log-provider-write-failure.spec.ts; this scene remains responsible only
// for the toast/dismissal/interactivity surface.
Object.defineProperty(window, "ipc", {
  configurable: true,
  value: {
    invoke: async (channel: string, message: { command?: string }): Promise<unknown> => {
      if (channel === "log-provider" && message.command === "record-error") {
        return true;
      }
      throw new Error(
        `Unexpected IPC invoke in reference-error visual probe: ${channel}/${String(message.command)}`,
      );
    },
  },
});

const EDITOR_SEED = "The buffer under the failing index.\n";
let view: EditorView | null = null;

window.errorSurfaceProbeRun = async (): Promise<RecoverableOutcome<never>> => {
  // The real editor the user keeps working in while the index misbehaves.
  const host = document.createElement("div");
  host.id = "error-surface-editor";
  document.body.appendChild(host);
  view = new EditorView({
    state: EditorState.create({ doc: EDITOR_SEED, extensions: [markdownParser()] }),
    parent: host,
  });

  return await runRecoverably(async () => {
    throw new Error("The language server ended before it answered");
  }, "Loading workspace references");
};

window.errorSurfaceProbeToastState = (): ToastState[] => {
  return Array.from(
    document.querySelectorAll<HTMLElement>("#zettlr-toast-container .zettlr-toast"),
  ).map((toast) => ({
    text: toast.textContent ?? "",
    isError: toast.classList.contains("error"),
    dismissLabel: toast.querySelector("[aria-label]")?.getAttribute("aria-label") ?? null,
  }));
};

window.errorSurfaceProbeDismiss = (): boolean => {
  const toast = document.querySelector<HTMLElement>("#zettlr-toast-container .zettlr-toast");
  if (toast === null) {
    return false;
  }
  // The toast's own contract: its Dismiss button removes it.
  const dismiss = toast.querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]');
  if (dismiss === null) {
    return false;
  }
  dismiss.click();
  return true;
};

window.errorSurfaceProbeFocusEditor = (): void => {
  view?.focus();
};

window.errorSurfaceProbeEditorText = (): string => {
  return view?.state.doc.toString() ?? "";
};

window.errorSurfaceProbeUncaught = (): string[] => uncaught;
