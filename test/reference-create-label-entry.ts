/**
 * Mounts the production Create-reference-label dialog and an editor with the
 * offer to rename an edited label for the Chromium input probe
 * (reference-create-label-probe.mjs).
 *
 * The probe delivers the raw fixture documents; this entry runs the REAL
 * extractor over them for the workspace key set.
 *
 * Dialog contract exercised here (locked red by
 * test/reference-create-label.spec.ts):
 *
 * - default export of source/win-main/CreateReferenceLabelDialog.vue
 * - props: {
 *     family: ReferenceFamily        — FIXED by the invoking context (the
 *                                      editor context menu names the family;
 *                                      the dialog never lets it change),
 *     proposedSlug: string           — the editable initial slug proposal,
 *     existingKeys: string[]         — every workspace definition key (the
 *                                      production host asks the language
 *                                      server for these; the probe supplies the
 *                                      same data extracted with the real
 *                                      extractor at the same seam)
 *   }
 * - root element carries class 'create-reference-label-dialog'
 * - the fixed prefix renders in '[data-family-prefix]' as 'thm:' (never an
 *   input)
 * - the slug <input> gets the keyboard on mount with proposedSlug selected,
 *   so real keyboard input replaces it without programmatic focus
 * - '[data-verdict]' reports at each edit whether family + ':' + slug can be
 *   created, as attribute value 'invalid' (Pandoc does not read it as one
 *   key) | 'taken' | 'available'
 * - the confirm button '[data-confirm]' is enabled, and Enter in the slug
 *   input confirms, only when the verdict is 'available'
 * - once the dialog is gone, real keyboard input goes to the field that had
 *   the keyboard before it
 * - confirming emits one 'create' event whose payload is the SEAM this
 *   probe records: { key, insertText, clipboardText } with
 *   insertText === '#' + key (the explicit label token the host inserts at
 *   the target) and clipboardText === '@' + key (what the host copies and
 *   confirms with a toast). Insertion position, clipboard write, and toast
 *   are host-owned and out of the dialog's contract.
 *
 * Offer contract exercised here (#340): once the main selection has left an
 * edited definition id whose key differs from the one before the edit, the
 * editor shows one button, which leaves the keyboard in the text. A press of it
 * names the document, both keys and the id token with its '#'.
 */

import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import markdownParser from "@dzack/pandoc-editor/parser/markdown-parser";
import { extractReferences } from "@dzack/pandoc-editor/references/extract-references";
import referenceRenameOffer, {
  type ReferenceRenameIntent,
} from "source/common/modules/markdown-editor/plugins/reference-rename-offer";
import CreateReferenceLabelDialog from "source/win-main/CreateReferenceLabelDialog.vue";
import { createApp, nextTick } from "vue";

interface ProbeDocument {
  path: string;
  content: string;
}

interface CreateIntent {
  key: string;
  insertText: string;
  clipboardText: string;
}

interface DialogMountReport {
  componentAvailable: boolean;
  componentFailure: string | null;
}

interface DialogState {
  prefix: string | null;
  slug: string | null;
  verdict: string | null;
  confirmDisabled: boolean | null;
}

interface RenameOfferReport {
  /** The offers in the editor before the selection left the label, and after. */
  offersShown: [number, number];
  /** Whether the text has the keyboard after the press of the offer. */
  textHasKeyboard: boolean;
  intents: ReferenceRenameIntent[];
}

declare global {
  interface Window {
    createLabelProbeMount: (documents: ProbeDocument[]) => Promise<DialogMountReport>;
    createLabelProbeState: () => DialogState;
    createLabelProbeCreateIntents: () => CreateIntent[];
    renameOfferProbeRun: (document: ProbeDocument) => Promise<RenameOfferReport>;
  }
}

const recordedCreateIntents: CreateIntent[] = [];

window.createLabelProbeMount = async (documents: ProbeDocument[]): Promise<DialogMountReport> => {
  const existingKeys = documents
    .flatMap((document) => extractReferences(document.path, document.content).definitions)
    .map((definition) => definition.key);

  const text = document.createElement("textarea");
  text.id = "text";
  document.body.append(text);
  text.focus();

  const dialog = createApp(CreateReferenceLabelDialog, {
    family: "thm",
    proposedSlug: "torelli",
    separator: ":",
    existingKeys,
    onCreate: (intent: CreateIntent) => {
      recordedCreateIntents.push(intent);
      dialog.unmount();
    },
  });
  dialog.mount("#app");

  await nextTick();
  await document.fonts.ready;
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

  return { componentAvailable: true, componentFailure: null };
};

window.createLabelProbeState = (): DialogState => {
  const input = document.querySelector<HTMLInputElement>(".create-reference-label-dialog input");
  const prefix = document.querySelector<HTMLElement>("[data-family-prefix]");
  const verdict = document.querySelector<HTMLElement>("[data-verdict]");
  const confirm = document.querySelector<HTMLButtonElement>("[data-confirm]");
  return {
    prefix: prefix?.textContent?.trim() ?? null,
    slug: input?.value ?? null,
    verdict: verdict?.getAttribute("data-verdict") ?? null,
    confirmDisabled: confirm === null ? null : confirm.disabled,
  };
};

window.createLabelProbeCreateIntents = () => recordedCreateIntents;

window.renameOfferProbeRun = async (probeDocument: ProbeDocument): Promise<RenameOfferReport> => {
  const intents: ReferenceRenameIntent[] = [];
  const host = document.createElement("div");
  host.id = "rename-offer-scene";
  document.body.appendChild(host);
  const view = new EditorView({
    state: EditorState.create({
      doc: probeDocument.content,
      extensions: [
        markdownParser(),
        referenceRenameOffer({
          documentPath: probeDocument.path,
          onRename: (intent) => intents.push(intent),
        }),
      ],
    }),
    parent: host,
  });
  view.focus();
  const offers = () => host.querySelectorAll<HTMLElement>(".reference-rename-offer");
  const painted = async (): Promise<void> => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  };

  // Append '-v2' to the authored definition id '#thm:torelli', with the
  // selection at the end of the edited token, and then leave the token.
  const token = "#thm:torelli";
  const editAt = probeDocument.content.indexOf(token) + token.length;
  view.dispatch({
    changes: { from: editAt, to: editAt, insert: "-v2" },
    selection: { anchor: editAt + "-v2".length },
  });
  await painted();
  const shownInside = offers().length;
  view.dispatch({ selection: { anchor: 0 } });
  await painted();
  const shownOutside = offers().length;
  offers()[0]?.click();
  await painted();

  return {
    offersShown: [shownInside, shownOutside],
    textHasKeyboard: view.hasFocus,
    intents,
  };
};
