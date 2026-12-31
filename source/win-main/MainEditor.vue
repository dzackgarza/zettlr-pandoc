<template>
  <div
    ref="mainEditorWrapper"
    class="main-editor-wrapper"
    :data-leaf-id="props.leafId"
    role="region"
    :aria-label="activePath === null ? undefined : `Editing ${pathBasename(activePath)}`"
    :style="{ 'font-size': `${fontSize}px` }"
    :class="{
      'code-file': !isMarkdown,
      fullscreen: distractionFree,
      'tikz-live-preview-open': tikzPreviewTarget !== null
    }"
  >
    <SplitterGroup direction="horizontal" class="main-editor-workspace">
      <!-- No default size: the editor takes what the preview panel leaves,
           which is all of the group while no preview is open. -->
      <SplitterPanel :min-size="20">
        <div ref="editorHost" class="main-editor-host" />
      </SplitterPanel>
      <SplitterResizeHandle
        v-if="tikzPreviewTarget !== null"
        class="tikz-editor-resize-handle"
        aria-label="Resize TikZ preview pane"
      />
      <SplitterPanel
        v-if="tikzPreviewTarget !== null"
        :default-size="42"
        :min-size="20"
      >
        <TikzPreviewPane
          :preview="tikzPreview"
          :host="tikzPreviewHost"
          :theme="configStore.config.darkMode ? 'dark' : 'light'"
        >
          <template #actions>
            <button
              type="button"
              class="tikz-edit-external"
              :disabled="!tikzPreviewEditable"
              :title="tikzPreviewEditable ? '' : 'Visual TikZ Editor opens a diagram whose source is one range of the document. Move this diagram out of the quote or list.'"
              @click="editActiveTikzExternally()"
            >
              {{ EDIT_IN_VISUAL_TIKZ_EDITOR }}
            </button>
          </template>
        </TikzPreviewPane>
      </SplitterPanel>
    </SplitterGroup>
    <WorkspaceEditPreviewDialog
      v-if="renamePreviewPrompt !== undefined"
      :title="trans('Rename reference')"
      :description="trans('Each use of the reference gets the new key. Nothing changes until you apply.')"
      :documents="renamePreviewPrompt.documents"
      @apply="void runRecoverably(applyWorkspaceRename, trans('Workspace rename'))"
      @cancel="cancelWorkspaceRename()"
    >
      <template #identity>
        <p class="identity">
          <code data-rename-old-key>{{ renamePreviewPrompt.intent.oldKey }}</code>
          <span class="arrow">→</span>
          <code data-rename-new-key>{{ renamePreviewPrompt.intent.newKey }}</code>
        </p>
      </template>
    </WorkspaceEditPreviewDialog>
    <AnnotationCreateDialog
      v-if="annotationComposerRequest !== null"
      :editor="annotationComposerRequest.document.editor"
      :document-path="annotationComposerRequest.document.path"
      :from="annotationComposerRequest.from"
      :to="annotationComposerRequest.to"
      :quoted-text="annotationComposerRequest.quotedText"
      @saved="closeAnnotationComposer()"
      @close="closeAnnotationComposer()"
    />
    <InlineCollaborationControls
      v-if="shownDocument !== null"
      :document-path="shownDocument.path"
      :blocks="collaborationBlocks"
      @reveal-range="revealRange($event)"
      @reattach="reattachAnnotation($event)"
      @step-chunk="stepReviewChunk($event)"
    />
  </div>
</template>

<script setup lang="ts">
/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        Editor
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This displays the main editor for the app. A pane has one
 *                  editor view, and this component gives it the document of
 *                  the active tab. Each document that the pane showed has a
 *                  MarkdownEditor, which holds its state (undo history,
 *                  selection, scroll position, folds, review, annotations)
 *                  until its tab closes. The values that come from the
 *                  window and the workspace go to the document that the view
 *                  shows, and to another document when its tab becomes active.
 *
 * END HEADER
 */

import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { isCommandId, runRegisteredEditorCommand } from "@common/commands/command-registry";
import { trans } from "@common/i18n-renderer";
import MarkdownEditor from "@common/modules/markdown-editor";
import {
  ipcMarkdownFormatter,
  surfaceFormatResult,
} from "@common/modules/markdown-editor/commands/format-document-ipc";
import {
  type ActiveTikzBlock,
  activeTikzField,
} from "@common/modules/markdown-editor/plugins/active-tikz-block";
import { ANNOTATE_SELECTION_EVENT } from "@common/modules/markdown-editor/plugins/annotate-selection";
import type { CollaborationControl } from "@common/modules/markdown-editor/plugins/collaboration-controls";
import {
  type ConfirmReferenceLabelOutcome,
  type CreateReferenceLabelIntent,
  type CreateReferenceLabelRequest,
  confirmReferenceLabelInsertion,
} from "@common/modules/markdown-editor/plugins/create-reference-label";
import type { ReferenceKeyEditPromptIntent } from "@common/modules/markdown-editor/plugins/reference-key-edit-prompt";
import type { ReferenceSearchRequest } from "@common/modules/markdown-editor/plugins/reference-search-effect";
import { unconfirmedEdits } from "@common/modules/markdown-editor/plugins/remote-doc";
import {
  selectNextReviewChunk,
  selectPreviousReviewChunk,
} from "@common/modules/markdown-editor/plugins/review-chunks";
import {
  EDIT_IN_VISUAL_TIKZ_EDITOR,
  editTikzInVisualEditor,
} from "@common/modules/markdown-editor/tikz-edit-client";
import { tikzFigures } from "@common/modules/markdown-editor/tikz-render-client";
import { type EditorWindowConfiguration } from "@common/modules/markdown-editor/util/configuration";
import { documentAuthorityIPCAPI } from "@common/modules/markdown-editor/util/ipc-api";
import { saveBuffer } from "@common/modules/markdown-editor/util/save-buffer";
import showPopupMenu, {
  type AnyMenuItem,
} from "@common/modules/window-register/application-menu-helper";
import { workspaceService } from "@common/modules/workspace-service";
import { documentCitationDatabase } from "@common/util/document-citation-database";
import { documentTitle } from "@common/util/document-title";
import { reportError } from "@common/util/error-reporting";
import { isTextFile } from "@common/util/file-extention-checks";
import makeValidUri from "@common/util/make-valid-uri";
import { onCitationDataChange } from "@common/util/rendered-citations";
import { runRecoverably } from "@common/util/run-recoverably";
import showToast from "@common/util/show-toast";
import WorkspaceEditPreviewDialog from "@common/vue/WorkspaceEditPreviewDialog.vue";
import { DP_EVENTS, type OpenDocument } from "@dts/common/documents";
import type { CodeFileDescriptor, DirDescriptor, MDFileDescriptor } from "@dts/common/fsal";
import type {
  CommitRenameOutcome,
  IssuedReferenceRenamePreview,
  UndoRenameOutcome,
} from "@dts/common/reference-rename";
import { isEditorCommandName } from "@dts/common/shortcut-names";
import type { TexCommandVocabulary } from "@dts/common/tex-vocabulary";
import { markdownToAST } from "@dzack/pandoc-editor/markdown-utils/index";
import type { CitationDatabase } from "@dzack/pandoc-editor/references/citation-database";
import { CITEPROC_MAIN_DB } from "@dzack/pandoc-editor/references/citation-database";
import type { ReferenceRenameRejection } from "@dzack/pandoc-editor/references/compute-reference-edits";
import { annotateCompletionEntries } from "@dzack/pandoc-editor/references/project-reference-status";
import type { WorkspaceReferenceState } from "@dzack/pandoc-editor/references/reference-index";
import type {
  DocumentLocation,
  ProjectRootSpec,
  ReferenceCompletionEntry,
  SourceRange,
} from "@dzack/pandoc-editor/references/types";
import type { WorkspaceEditDocumentPreview } from "@dzack/pandoc-editor/references/workspace-edit-preview";
import { renderingConfiguration } from "@dzack/pandoc-editor/settings";
import { tikzBlockHasContiguousSource } from "@dzack/pandoc-editor/tikz/source-block";
import type { AnnotationSet } from "@dzack/pandoc-editor/types/annotation-domain";
import { hasMarkdownExt } from "@dzack/pandoc-editor/util/file-extension";
import {
  pathBasename,
  pathDirname,
  resolvePath,
} from "@dzack/pandoc-editor/util/renderer-path-polyfill";
import { wikilinkTargetsIn } from "@dzack/pandoc-editor/util/wikilink-target";
import type { TikzPreviewHost } from "@dzack/tikz-render/host";
import {
  TikzLivePreviewController,
  type TikzLivePreviewTarget,
} from "@dzack/tikz-render/live-preview";
import TikzPreviewPane from "@dzack/tikz-render/ui/TikzPreviewPane.vue";
import { storeToRefs } from "pinia";
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from "reka-ui";
import type { WikilinkEdge } from "source/app/service-providers/links/ipc-contract";
import type { CustomEditorShortcut } from "source/common/modules/markdown-editor/keymaps/shortcuts";
import type {
  ProjectInfo,
  ProjectInfoNavigationItem,
} from "source/common/modules/markdown-editor/plugins/project-info-field";
import {
  useConfigStore,
  useDocumentCollaborationStore,
  useDocumentTreeStore,
  useTagsStore,
  useWindowStateStore,
  useWorkspaceStore,
} from "source/pinia";
import _ from "underscore";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, toRef, watch } from "vue";
import AnnotationCreateDialog from "./AnnotationCreateDialog.vue";
import type { CreateReferenceLabelDialogPrompt, EditorCommands } from "./component-contracts";
import InlineCollaborationControls, {
  type CollaborationBlock,
} from "./editor-collaboration/InlineCollaborationControls.vue";
import { resolveReattachSelection } from "./util/annotation-reattach-selection";
import getDocumentTitle from "./util/get-document-title";
import { invokeReferenceProviderRecoverably } from "./util/recoverable-reference-errors";
import surfaceDocumentLoadError from "./util/surface-document-load-error";

const ipcRenderer = window.ipc;

// Live-buffer reference state is owned by MAIN (issue #53): the document
// authority already streams every edit in through collab push-updates, and
// the references provider derives the live overlay from that authority
// text. This window reports nothing and keeps no per-document counters.

const props = defineProps<{
  leafId: string;
  windowId: string;
  /** The files that the pane has open. */
  openFiles: OpenDocument[];
  /** The file of the active tab. The editor shows it when it holds text. */
  activeFile: OpenDocument | null;
  editorCommands: EditorCommands;
  distractionFree: boolean;
}>();

const emit = defineEmits<{
  (e: "globalSearch", query: string): void;
  (e: "referenceSearch", request: ReferenceSearchRequest): void;
  (e: "createReferenceLabel", prompt: CreateReferenceLabelDialogPrompt): void;
  (e: "openPandocQuickHelp"): void;
}>();

const windowStateStore = useWindowStateStore();
const documentTreeStore = useDocumentTreeStore();
const workspaceStore = useWorkspaceStore();
const configStore = useConfigStore();
const tagStore = useTagsStore();
const collaborationStore = useDocumentCollaborationStore();

/** The path of the document of the active tab, if the tab holds text. */
const activePath = computed(() =>
  props.activeFile !== null && isTextFile(props.activeFile.path) ? props.activeFile.path : null,
);

/** One document of the pane, from the first time that its tab is active until its tab closes. */
interface PaneDocument {
  readonly path: string;
  readonly editor: MarkdownEditor;
  /** The first load of the document with everything that the editor shows of it. */
  loading: Promise<void> | null;
  descriptor: MDFileDescriptor | CodeFileDescriptor | undefined;
  /** The configuration of the window that the editor has. */
  configuration: EditorWindowConfiguration;
  /** True when the author started the lint again while another tab was active. */
  lintAgain: boolean;
  /** The targets whose resolutions the editor last asked for */
  wikilinkTargets: string;
  latestReferenceRequestId: number;
}

/** The documents of the pane, by path. */
const documents = new Map<string, PaneDocument>();
/** The one editor view of the pane. */
let editorView: EditorView | null = null;
/** The document whose state the view has. */
const shownDocument = shallowRef<PaneDocument | null>(null);

/**
 * This pane's own slice of the one cached DocumentCollaborationSession for
 * the document of the active tab — the only collaboration state this
 * component reads. Every other pane on the same document, and the annotations
 * panel, read the same store entry; nothing here pulls the sidecar or a
 * session of its own.
 */
const collaborationSession = computed(() =>
  activePath.value === null
    ? undefined
    : collaborationStore.sessionsByDocumentPath[activePath.value],
);

/**
 * The open selection-creation composer request (M6), or null when none is
 * open. Set by the ANNOTATE_SELECTION_EVENT DOM event the context menu's
 * "Annotate for AI…" entry dispatches on the editor's own DOM (bubbling up
 * to mainEditorWrapper, listened for below) — a plain DOM CustomEvent
 * rather than a CodeMirror StateEffect relay, so this composer needs no
 * change to the editor core or the annotation decoration plugin.
 */
const annotationComposerRequest = shallowRef<{
  document: PaneDocument;
  from: number;
  to: number;
  quotedText: string;
} | null>(null);

function requestAnnotationComposer(event: Event): void {
  const document = shownDocument.value;
  if (document === null) {
    return;
  }
  const { from, to } = (event as CustomEvent<{ from: number; to: number }>).detail;
  annotationComposerRequest.value = {
    document,
    from,
    to,
    quotedText: document.editor.state.sliceDoc(from, to),
  };
}

/**
 * Closes the composer, on Cancel or on a successful Save alike. A save
 * changes nothing locally: the provider's DP_EVENTS.DOCUMENT_COLLABORATION
 * broadcast is the only thing that moves collaboration state in this pane,
 * so closing is the whole of this handler.
 */
function closeAnnotationComposer(): void {
  annotationComposerRequest.value = null;
}

/**
 * The blocks this pane's editor has placed for review chunks, the review bar
 * and the open annotation thread. The editor calls
 * mountCollaborationControl when it places one and the returned function
 * when it drops it; InlineCollaborationControls renders into each.
 */
const collaborationBlocks = shallowRef<CollaborationBlock[]>([]);
let collaborationBlockSerial = 0;

function mountCollaborationControl(dom: HTMLElement, control: CollaborationControl): () => void {
  const block: CollaborationBlock = { key: ++collaborationBlockSerial, dom, control };
  collaborationBlocks.value = [...collaborationBlocks.value, block];
  return () => {
    collaborationBlocks.value = collaborationBlocks.value.filter((existing) => existing !== block);
  };
}

function revealRange(range: SourceRange): void {
  shownDocument.value?.editor.selectSourceRange(range);
}

function stepReviewChunk(direction: 1 | -1): void {
  if (editorView === null) {
    return;
  }
  if (direction === 1) {
    selectNextReviewChunk(editorView);
  } else {
    selectPreviousReviewChunk(editorView);
  }
  editorView.focus();
}

/**
 * Flowmark's TeX vocabulary (#118): the index and the packages of the lint
 * context. One request for the window; a rejected request stays, and the
 * dispatcher showed its failure one time.
 */
let texVocabularyRequest: Promise<TexCommandVocabulary> | null = null;

function giveTexVocabulary(editor: MarkdownEditor): void {
  texVocabularyRequest ??= ipcRenderer.invoke("application", {
    command: "tex-command-vocabulary",
  });
  texVocabularyRequest
    .then((vocabulary) => editor.setTexVocabulary(vocabulary))
    .catch((error) => reportError("Could not read the TeX vocabulary of Flowmark", error));
}
const activeTikzSource = shallowRef<ActiveTikzBlock | null>(null);

const tikzPreview = new TikzLivePreviewController(tikzFigures, reportError);
const tikzPreviewHost: TikzPreviewHost = {
  figureUrl: (figure) => makeValidUri(figure.svgPath),
  reportError,
};

function editActiveTikzExternally(): void {
  const block = activeTikzSource.value;
  const document = shownDocument.value;
  if (block === null || document === null) {
    return;
  }
  editTikzInVisualEditor(document.editor, {
    from: block.sourceFrom,
    to: block.sourceTo,
    language: block.language,
    docPath: document.path,
  }).catch((error: unknown) => {
    reportError("Could not open Visual TikZ Editor", error);
  });
}

/** Whether the document is the one that the author sees in this pane. */
function isActive(document: PaneDocument): boolean {
  return document === shownDocument.value && document.path === activePath.value;
}

function ownsWindowActiveState(document: PaneDocument): boolean {
  return isActive(document) && documentTreeStore.lastLeafId === props.leafId;
}

function updateActiveTikzSource(document: PaneDocument): void {
  if (!ownsWindowActiveState(document) || !hasMarkdownExt(document.path)) {
    return;
  }
  // A document that still loads has no Markdown extensions.
  activeTikzSource.value = document.editor.state.field(activeTikzField, false)?.active ?? null;
}

function publishActiveEditorState(document: PaneDocument): void {
  if (!ownsWindowActiveState(document)) {
    return;
  }
  windowStateStore.activeDocumentInfo = document.editor.documentInfo;
  windowStateStore.tableOfContents = document.editor.tableOfContents;
  updateActiveTikzSource(document);
}

function reportDocumentLoadError(path: string, error: unknown): void {
  surfaceDocumentLoadError(path, error, () => loadAgain(path));
}

/**
 * The action of the message of a failed load. A document that has its text
 * loads it again, the document of the active tab loads now, and for another
 * document the window opens the file.
 */
function loadAgain(path: string): void {
  const document = documents.get(path);
  if (document !== undefined) {
    reloadDocument(document);
  } else if (editorView !== null && path === activePath.value) {
    showActiveDocument();
  } else {
    ipcRenderer
      .invoke("documents-provider", {
        command: "open-file",
        payload: { path, windowId: props.windowId },
      })
      .catch((error: unknown) => reportError(error));
  }
}

function reloadDocument(document: PaneDocument): void {
  document.editor.reload().catch((error) => reportDocumentLoadError(document.path, error));
}

/**
 * The navigation payload of the last ACTIVE_FILE event for this leaf
 * (issue #1 Phase 5): either the DocumentLocation of a restored Back/Forward
 * history entry, or the definition targetRange of a cross-file reference
 * jump. Applied once the editor for that file is loaded (or immediately when
 * it already is), then cleared.
 */
type PendingNavigation = {
  filePath: string;
  location?: DocumentLocation;
  targetRange?: SourceRange;
};
let pendingNavigation: PendingNavigation | null = null;

function carryRangeNavigation(): void {
  const carried = documentTreeStore.pendingRangeNavigation;
  if (
    pendingNavigation === null &&
    carried?.leafId === props.leafId &&
    carried.filePath === activePath.value
  ) {
    pendingNavigation = { filePath: carried.filePath, targetRange: carried.range };
  }
}

/**
 * Applies (and clears) the pending navigation payload when the view shows
 * the file it belongs to.
 */
function applyPendingNavigation(): void {
  carryRangeNavigation();
  const carried = documentTreeStore.pendingRangeNavigation;
  const navigation = pendingNavigation;
  const document = shownDocument.value;
  if (
    navigation === null ||
    document === null ||
    !isActive(document) ||
    document.loading !== null ||
    documentTreeStore.pendingTreeUpdates !== 0 ||
    navigation.filePath !== document.path
  ) {
    return;
  }
  const { location, targetRange } = navigation;
  pendingNavigation = null;
  if (carried?.leafId === props.leafId && carried.filePath === document.path) {
    documentTreeStore.pendingRangeNavigation = undefined;
  }

  if (location !== undefined) {
    document.editor.restoreDocumentLocation(location);
  } else if (targetRange !== undefined) {
    document.editor.selectSourceRange(targetRange);
  }
}

// EVENT LISTENERS
const stopCiteprocUpdates = onCitationDataChange(() => {
  const document = shownDocument.value;
  if (document?.descriptor?.type !== "file") {
    return; // Nothing to do
  }
  const { id } = document.descriptor;

  documentCitationDatabase(document.path)
    .then(async (library) => {
      await updateCitationKeys(document, library);
      document.editor.setMetadata({ path: document.path, id, library });
      document.editor.syncCitationData();
    })
    .catch((e) => {
      reportError("Could not update citation keys", e);
    });
});

// Combined @-completion label feed (issue #1). Mirrors the citation-keys
// feed above: whenever main broadcasts changed workspace references, fetch
// the snapshot and push the typed 'references' completion database.
// updateReferenceEntries() itself routes provider failures through the
// recoverable-error boundary (closable toast, typed outcome); this catch
// only guards against unexpected renderer-side faults.
const stopReferenceUpdates = ipcRenderer.on("references", (_event) => {
  if (shownDocument.value === null) {
    return;
  }
  updateReferenceEntries(shownDocument.value).catch((e) => {
    reportError("Could not update workspace reference entries", e);
  });
});

/**
 * Whether a save is for the document of this editor. The editor that holds
 * the focus saves. When no editor of the window holds it (the focus is on a
 * message, in the file manager or in a sidebar), the save is for the active
 * document of the pane that the author used last: a save never does nothing
 * while a document is open.
 */
function savesThisDocument(document: PaneDocument): boolean {
  if (document.editor.hasFocusWithin()) {
    return true;
  }
  const focusInAnEditor = window.document.activeElement?.closest(".cm-editor") != null;
  return !focusInAnEditor && ownsWindowActiveState(document);
}

const stopShortcuts = ipcRenderer.on("shortcut", (event, command) => {
  const document = shownDocument.value;
  if (document === null) {
    return;
  }
  const { editor, path } = document;

  if (command === "save-file") {
    if (!savesThisDocument(document)) {
      return; // The save is for another editor
    }
    const doSave = (): void => {
      void saveBuffer(editor, path);
    };

    // Format-on-save (issue #26): when enabled for a Markdown file, run flowmark
    // over the buffer first. The format is a single undo step, so one undo
    // reverts an unwanted auto-format. The save then holds the format with the
    // other edits of the buffer, so the file gets the formatted bytes.
    //
    // A formatter that reports a typed failure (flowmark absent, bad exit) left
    // the buffer untouched, surfaceFormatResult tells the author why, and the
    // save proceeds on the unchanged text.
    if (configStore.config.editor.formatOnSave && hasMarkdownExt(path)) {
      editor
        .runFormatter(ipcMarkdownFormatter(path))
        .then((result) => {
          surfaceFormatResult(result);
          doSave();
        })
        .catch((e) => {
          reportError(
            `[MainEditor] Format-on-save for ${path} did not complete; the file was NOT saved`,
            e,
          );
          showToast(
            trans(
              'Could not save "%s": format-on-save did not complete, so nothing was written. Press save again.',
              pathBasename(path),
            ),
            "error",
            12000,
          );
        });
    } else {
      doSave();
    }
    return;
  }

  if (!editor.hasFocusWithin()) {
    return; // The other shortcuts act on the editor that holds the focus
  }

  if (command === "search") {
    editor.toggleSearchPanel();
  } else if (command === "toggle-typewriter-mode") {
    editor.hasTypewriterMode = !editor.hasTypewriterMode;
  } else if (command === "copy-as-html") {
    editor.copyAsHTML();
  } else if (command === "paste-as-plain") {
    editor.pasteAsPlainText();
  }
});

const stopDocumentUpdates = ipcRenderer.on("documents-update", (e, payload) => {
  const { event, context } = payload;
  if (
    event === DP_EVENTS.ACTIVE_FILE &&
    context.leafId === props.leafId &&
    context.filePath !== undefined &&
    (context.location !== undefined || context.targetRange !== undefined)
  ) {
    // The activation carries a navigation payload (issue #1 Phase 5): a
    // Back/Forward-restored DocumentLocation or a cross-file reference jump
    // landing range. Record it, and apply it right away when the editor for
    // that file is already loaded (otherwise the 'loaded' hook applies it
    // after the remount).
    pendingNavigation = {
      filePath: context.filePath,
      location: context.location,
      targetRange: context.targetRange,
    };
    applyPendingNavigation();
  }

  const document = context.filePath === undefined ? undefined : documents.get(context.filePath);
  if (document === undefined) {
    return;
  }

  if (event === DP_EVENTS.FILE_REMOTELY_CHANGED) {
    // A document of this pane has been changed remotely. This event indicates
    // that the document provider has already reloaded the document and we only
    // need to tell the main editor to reload it as well.
    //
    // Drop the review first. notifyRemoteChange closed the provider-owned review
    // when it accepted the external edit, so this pane's session is already dead;
    // leaving it set would let the reload restore accept/reject controls over the
    // externally reloaded text. Rejecting one of those phantom chunks would
    // reinstate the stale review reference, and with the provider's review gone
    // the save gate would not stop that text being written over the external
    // edit.
    document.editor.clearReviewDiffSession();
    reloadDocument(document);
  } else if (event === DP_EVENTS.FILE_SAVED) {
    // The file has been saved to disk. This means we should probably update the
    // descriptor to know of, e.g., library changes.
    updateDescriptor(document).catch((err) => reportError(err));
  }
  // Collaboration state (annotations, review) is not handled here: it
  // reaches this pane through the document-collaboration store and the
  // `collaborationSession` watcher below, not through this raw event.
});

const stopReloads = ipcRenderer.on("reload-editors", (_e) => {
  for (const document of documents.values()) {
    reloadDocument(document);
  }
});

// Update the file database whenever links have been updated
const stopLinkUpdates = ipcRenderer.on("links", (_e) => {
  if (shownDocument.value !== null) {
    refreshFileDatabase(shownDocument.value);
  }
});

// The author started the lint again (the Problems view). The document of
// the active tab lints its text again; another document does it when its tab
// becomes active.
const stopLintRetries = ipcRenderer.on("document-lint-retried", (_e) => {
  for (const document of documents.values()) {
    if (document === shownDocument.value) {
      document.editor.lintAgain();
    } else {
      document.lintAgain = true;
    }
  }
});

// MOUNTED HOOK
onMounted(() => {
  mainEditorWrapper.value?.addEventListener(ANNOTATE_SELECTION_EVENT, requestAnnotationComposer);
  editorView = new EditorView({ parent: editorHost.value ?? undefined });
  showActiveDocument();
});

onBeforeUnmount(() => {
  for (const stop of [
    stopCiteprocUpdates,
    stopReferenceUpdates,
    stopShortcuts,
    stopDocumentUpdates,
    stopReloads,
    stopLinkUpdates,
    stopLintRetries,
  ]) {
    stop();
  }
  refreshDocumentRequests.cancel();
  tikzPreview.dispose();
  mainEditorWrapper.value?.removeEventListener(ANNOTATE_SELECTION_EVENT, requestAnnotationComposer);
  for (const document of documents.values()) {
    document.editor.close();
  }
  documents.clear();
  editorView?.destroy();
  editorView = null;
});

// Another tab is active. The document that the view shows leaves it while
// the pane still has its layout, because the document keeps its scroll
// position. The document of the new tab comes into the view after the pane
// changed: an image or a PDF takes the place of the editor, and an editor
// without a place cannot scroll.
watch(activePath, () => {
  activeTikzSource.value = null;
  annotationComposerRequest.value = null;
  shownDocument.value?.editor.hide();
  void nextTick().then(showActiveDocument);
});

// A document whose tab closed leaves the pane.
watch(
  () => props.openFiles,
  (files) => {
    const open = new Set(files.map((file) => file.path));
    for (const document of documents.values()) {
      if (!open.has(document.path)) {
        document.editor.close();
        documents.delete(document.path);
        pendingJumpLines.delete(document.path);
      }
    }
  },
);

watch(
  () => documentTreeStore.pendingRangeNavigation,
  () => {
    void nextTick().then(applyPendingNavigation);
  },
);
watch(
  () => documentTreeStore.pendingTreeUpdates,
  (count) => {
    if (count === 0) {
      void nextTick().then(applyPendingNavigation);
    }
  },
);

// The focus event reaches this pane before main moves lastLeafId here, so
// the pane's own events are refused ownership until that move lands. Publish
// once it does, or the window keeps the previous pane's document info.
watch(
  () => documentTreeStore.lastLeafId,
  (leafId) => {
    if (leafId === props.leafId && shownDocument.value !== null) {
      publishActiveEditorState(shownDocument.value);
      applyPendingNavigation();
    }
  },
);

// DATA SETUP
const mainEditorWrapper = ref<HTMLDivElement | null>(null);
const editorHost = ref<HTMLDivElement | null>(null);

// COMPUTED PROPERTIES
const useH1 = computed<boolean>(() => configStore.config.fileNameDisplay.includes("heading"));
const useTitle = computed<boolean>(() => configStore.config.fileNameDisplay.includes("title"));
const fontSize = computed<number>(() => configStore.config.editor.fontSize);
const globalSearchResults = computed(() => windowStateStore.searchResults);
const snippets = computed(() => windowStateStore.snippets);
const quickTex = computed(() => windowStateStore.quickTex);
const phraseCompletions = computed(() => windowStateStore.phraseCompletions);
const tags = computed(() => tagStore.tags);
const isMarkdown = computed(() => activePath.value !== null && hasMarkdownExt(activePath.value));
const tikzPreviewEditable = computed(
  () => activeTikzSource.value !== null && tikzBlockHasContiguousSource(activeTikzSource.value),
);
const tikzPreviewTarget = computed<TikzLivePreviewTarget | null>(() =>
  activeTikzSource.value === null || shownDocument.value === null
    ? null
    : {
        ...activeTikzSource.value,
        docPath: shownDocument.value.path,
        authoredSource: shownDocument.value.editor.state.sliceDoc(
          activeTikzSource.value.sourceFrom,
          activeTikzSource.value.sourceTo,
        ),
      },
);
watch(tikzPreviewTarget, (target) => {
  tikzPreview.setTarget(target);
});

const editorConfiguration = computed<EditorWindowConfiguration>(() => {
  // We update everything, because not so many values are actually updated
  // right after setting the new configurations. Plus, the user won't update
  // everything all the time, but rather do one initial configuration, so
  // even if we incur a performance penalty, it won't be noticed that much.
  const { appLang, editor, display, zkn, darkMode, shortcuts, darkModeEditor } = configStore.config;
  return {
    ...renderingConfiguration({ display, editor }),
    appLang,
    indentUnit: editor.indentUnit,
    indentWithTabs: editor.indentWithTabs,
    alwaysIndentLineOnTab: editor.alwaysIndentLineOnTab,
    autoCloseBrackets: editor.autoCloseBrackets,
    autocorrect: {
      active: editor.autoCorrect.active,
      matchWholeWords: editor.autoCorrect.matchWholeWords,
      magicQuotes: {
        primary: editor.autoCorrect.magicQuotes.primary,
        secondary: editor.autoCorrect.magicQuotes.secondary,
      },
      replacements: editor.autoCorrect.replacements,
    },
    autocompleteSuggestEmojis: editor.autocompleteSuggestEmojis,
    autocompleteWithEnter: editor.autocompleteWithEnter,
    autocompleteWithTab: editor.autocompleteWithTab,
    boldFormatting: editor.boldFormatting,
    italicFormatting: editor.italicFormatting,
    highlightFormatting: editor.highlightFormatting,
    muteLines: configStore.config.muteLines,
    citeStyle: editor.citeStyle,
    readabilityAlgorithm: editor.readabilityAlgorithm,
    idRE: zkn.idRE,
    idGen: zkn.idGen,
    zknLinkFormat: zkn.linkFormat,
    zknAddFileTitle: zkn.linkAddFileTitle,
    linkWithIDIfPossible: zkn.linkWithIDIfPossible,
    inputMode: editor.inputMode,
    // The editor only needs to know if it should use languageTool
    lintLanguageTool: editor.lint.languageTool.active,
    distractionFree: props.distractionFree,
    darkMode,
    darkModeEditor,
    highlightWhitespace: editor.showWhitespace,
    showMarkdownLineNumbers: editor.showMarkdownLineNumbers,
    countChars: editor.countChars,
    shortcuts: Object.entries(shortcuts.editor)
      .map(([name, shortcut]) => ({ name, shortcut }))
      .filter((shortcut): shortcut is CustomEditorShortcut => shortcut.shortcut !== undefined),
  } satisfies EditorWindowConfiguration;
});

// BEGIN: PROJECT INFO
function projectInfoOf(path: string): ProjectInfo | null {
  // If this file is part of a project, the project must be defined in any
  // containing folder -> traverse up the file tree until we have found one.
  let dir = workspaceStore.descriptorMap.get(pathDirname(path)) as DirDescriptor | undefined;

  while (dir !== undefined && dir.settings.project === null) {
    dir = workspaceStore.descriptorMap.get(dir.dir) as DirDescriptor | undefined;
  }

  if (dir === undefined || dir.settings.project === null) {
    return null; // No project found in the tree
  }

  // Check if this file is part of the project.
  const absPaths = dir.settings.project.files.map((p) => resolvePath(dir.path, p));
  if (!absPaths.includes(path)) {
    return null;
  }

  const extractedMetadata = absPaths
    .map((p) => workspaceStore.descriptorMap.get(p))
    .filter((descriptor): descriptor is MDFileDescriptor => descriptor?.type === "file")
    .map((descriptor) => ({
      wordCount: descriptor.wordCount,
      charCount: descriptor.charCount,
      path: descriptor.path,
      displayName: documentTitle(descriptor),
    }));

  const metadataByPath = new Map(extractedMetadata.map((file) => [file.path, file]));
  const makeChapter = (
    relativePath: string,
  ): Extract<ProjectInfoNavigationItem, { kind: "chapter" }> | null => {
    const absolutePath = resolvePath(dir.path, relativePath);
    const metadata = metadataByPath.get(absolutePath);
    return metadata === undefined
      ? null
      : { kind: "chapter", path: metadata.path, displayName: metadata.displayName };
  };

  const navigation =
    dir.settings.project.manifest.kind === "quarto"
      ? dir.settings.project.manifest.navigation.flatMap((item): ProjectInfoNavigationItem[] => {
          if (item.kind === "chapter") {
            const entry = makeChapter(item.path);
            return entry === null ? [] : [entry];
          }

          // The file of a part gives the part its title, and it is the first
          // document of the part.
          const partFile = item.kind === "part-file" ? makeChapter(item.path) : null;
          const title =
            item.kind === "part" ? item.title : (partFile?.displayName ?? pathBasename(item.path));
          return [
            {
              kind: "part" as const,
              title,
              chapters: [partFile, ...item.chapters.map(makeChapter)].filter(
                (entry): entry is Extract<ProjectInfoNavigationItem, { kind: "chapter" }> =>
                  entry !== null,
              ),
            },
          ];
        })
      : extractedMetadata.map((file) => ({
          kind: "chapter" as const,
          path: file.path,
          displayName: file.displayName,
        }));

  // It is! So now we can return the proper project info.
  return {
    name: dir.settings.project.title,
    files: extractedMetadata.map((p) => ({ path: p.path, displayName: p.displayName })),
    navigation,
    wordCount: extractedMetadata.map((p) => p.wordCount).reduce((p, c) => p + c, 0),
    charCount: extractedMetadata.map((p) => p.charCount).reduce((p, c) => p + c, 0),
  };
}

// END: PROJECT INFO

// External commands/"event" system
watch(toRef(props.editorCommands, "jumpToLine"), () => {
  const data = props.editorCommands.data;
  if (typeof data !== "object" || data === undefined || !("lineNumber" in data)) {
    return; // The toggled command carried no jump payload
  }

  // Execute a jtl-command if this pane has the file
  if (props.openFiles.some((file) => file.path === data.filePath)) {
    pendingJumpLines.set(data.filePath, data.lineNumber);
    applyPendingJump();
  }
});

/**
 * The document that a command of the window acts on: the shown document of
 * the pane that the author used last. This pane, even though it may be
 * focused, can be another one.
 * See https://github.com/Zettlr/Zettlr/issues/4361
 */
function commandTarget(): MarkdownEditor | null {
  const document = shownDocument.value;
  return document !== null && ownsWindowActiveState(document) ? document.editor : null;
}

watch(toRef(props.editorCommands, "moveSection"), () => {
  const data = props.editorCommands.data;
  if (typeof data === "object" && data !== undefined && "from" in data) {
    commandTarget()?.moveSection(data.from, data.to);
  }
});

watch(toRef(props.editorCommands, "executeCommand"), () => {
  const editor = commandTarget();
  const data = props.editorCommands.data;
  if (editor === null || typeof data !== "string") {
    return; // The toggled command carried no editor command name
  }
  if (isEditorCommandName(data)) {
    editor.runCommand(data);
  } else if (isCommandId(data)) {
    runRegisteredEditorCommand(data, editor.instance);
  } else {
    throw new Error(`The editor received an unknown command: ${data}`);
  }
  editor.focus();
});

/**
 * S8/I6: the thread's Reattach names only the annotation — the replacement
 * range is whatever the owner has selected in THIS pane, the one whose
 * thread was clicked. There is no arming step and no background guess: an
 * empty selection means the owner has not picked a location yet, so this
 * refuses with a toast that says exactly that, rather than silently doing
 * nothing or fabricating a point range.
 */
function reattachAnnotation(annotationId: string): void {
  const document = shownDocument.value;
  if (document === null) {
    return;
  }
  const selection = resolveReattachSelection(document.editor);
  if (!selection.ok) {
    showToast(
      trans("Select the new location for this annotation, then click Reattach again."),
      "error",
    );
    return;
  }
  collaborationStore
    .reattachAnnotation(document.path, annotationId, () => {
      const { state } = document.editor;
      const { from, to } = state.selection.main;
      return { from, to, edits: unconfirmedEdits(state, document.path) };
    })
    .then((result) => {
      if ("ok" in result && !result.ok) {
        showToast(result.message, "error");
      }
    })
    .catch((err) => reportError("[MainEditor] Could not reattach the annotation", err));
}

watch(toRef(props.editorCommands, "replaceSelection"), () => {
  const data = props.editorCommands.data;
  if (typeof data === "string") {
    commandTarget()?.replaceSelection(data);
  }
});

// The status bar's LanguageTool language choice, for the last focused pane.
watch(toRef(props.editorCommands, "setLanguageToolLanguage"), () => {
  const data = props.editorCommands.data;
  if (typeof data === "string") {
    commandTarget()?.setLanguageToolLanguage(data);
  }
});

watch(toRef(props.editorCommands, "insertPandoc"), () => {
  const data = props.editorCommands.data;
  if (
    typeof data === "object" &&
    data !== undefined &&
    "type" in data &&
    (data.type === "div" || data.type === "span")
  ) {
    const editor = commandTarget();
    editor?.insertPandocDivOrSpan(data.type, data.attributes);
    editor?.focus();
  }
});

// WATCHERS
// How the window names a file changed, or the workspace changed: the shown
// document reads again what it shows of the workspace.
watch([useH1, useTitle], () => {
  if (shownDocument.value !== null) {
    refreshFileDatabase(shownDocument.value);
  }
});
watch(storeToRefs(workspaceStore).descriptorMap, () => {
  if (shownDocument.value !== null) {
    refreshWorkspaceState(shownDocument.value);
  }
});

watch([editorConfiguration, snippets, quickTex, phraseCompletions, tags], () => {
  if (shownDocument.value !== null) {
    giveWindowValues(shownDocument.value);
  }
});

watch(globalSearchResults, () => {
  // TODO: I don't like that we need a timeout here.
  setTimeout(() => {
    if (shownDocument.value !== null) {
      highlightSearchResults(shownDocument.value);
    }
  }, 200);
});

// The store is the only thing that moves review state in this pane: a
// session appearing starts (or re-syncs) the review-diff widgets, and a
// session disappearing clears them.
watch(
  () => collaborationSession.value?.review,
  () => {
    if (shownDocument.value !== null && isActive(shownDocument.value)) {
      giveReview(shownDocument.value);
    }
  },
);

const EMPTY_ANNOTATION_SET: AnnotationSet = { generation: 0, items: [] };

// Annotations are never absent on a session (unlike review), so this just
// forwards the current set — the editor's own field only distinguishes and
// re-renders locators, never mutates them.
// The store gives a new set object only for a changed set, so the editor
// draws its locators again only then. The selection and the resolved switch
// each have a watcher of their own: a change of one is one effect in the
// editor.
watch(
  () => collaborationSession.value?.annotations,
  () => {
    if (shownDocument.value !== null && isActive(shownDocument.value)) {
      giveAnnotations(shownDocument.value);
    }
  },
);

watch(
  () => collaborationStore.selectedAnnotationId,
  (selectedAnnotationId) => {
    shownDocument.value?.editor.setActiveAnnotation(selectedAnnotationId);
  },
);

watch(
  () => collaborationStore.showResolved,
  (showResolved) => {
    shownDocument.value?.editor.setShowResolvedAnnotations(showResolved);
  },
);

// METHODS
/** Gives the document the values of the window that it shows or completes from. */
function giveWindowValues(document: PaneDocument): void {
  const { editor } = document;
  if (!_.isEqual(editorConfiguration.value, document.configuration)) {
    document.configuration = editorConfiguration.value;
    editor.setWindowConfiguration(editorConfiguration.value);
  }
  editor.setCompletionDatabase("tags", tags.value);
  editor.setCompletionDatabase("snippets", snippets.value);
  editor.setCompletionDatabase("phrases", phraseCompletions.value);
  editor.setQuickTexCatalogue(quickTex.value);
}

function giveReview({ editor, path }: PaneDocument): void {
  const review = collaborationStore.sessionsByDocumentPath[path]?.review;
  if (review === undefined) {
    editor.clearReviewDiffSession();
  } else {
    editor.startReviewDiffSession(review);
  }
}

function giveAnnotations({ editor, path }: PaneDocument): void {
  editor.setAnnotations(
    collaborationStore.sessionsByDocumentPath[path]?.annotations ?? EMPTY_ANNOTATION_SET,
  );
}

function giveCollaborationState(document: PaneDocument): void {
  giveReview(document);
  giveAnnotations(document);
  document.editor.setActiveAnnotation(collaborationStore.selectedAnnotationId);
  document.editor.setShowResolvedAnnotations(collaborationStore.showResolved);
}

/** Opens a document in the view of the pane and starts its load. */
function openDocument(path: string, view: EditorView): PaneDocument {
  const configuration = editorConfiguration.value;
  const editor = new MarkdownEditor(
    view,
    props.leafId,
    props.windowId,
    path,
    documentAuthorityIPCAPI,
    configuration,
  );
  const document: PaneDocument = {
    path,
    editor,
    loading: null,
    descriptor: undefined,
    configuration,
    lintAgain: false,
    wikilinkTargets: "",
    latestReferenceRequestId: 0,
  };
  documents.set(path, document);
  listenToEditor(document);
  document.loading = loadDocument(document)
    .catch((error) => reportDocumentLoadError(path, error))
    .finally(() => {
      document.loading = null;
    });
  return document;
}

/** Connects the events of a document to the window. */
function listenToEditor(document: PaneDocument): void {
  const { editor, path } = document;

  editor.on("document-load-error", (error) => reportDocumentLoadError(path, error));

  // Update the document info on corresponding events
  editor.on("loaded", () => {
    // The state of a load holds no annotations and no review.
    giveCollaborationState(document);
    if (ownsWindowActiveState(document)) {
      publishActiveEditorState(document);
      // A pane navigation may have arrived before this editor finished
      // loading its document (issue #1 Phase 5); restore it now.
      applyPendingNavigation();
    }
  });

  editor.on("change", () => {
    refreshDocumentRequests();
    if (ownsWindowActiveState(document)) {
      windowStateStore.tableOfContents = editor.tableOfContents;
      updateActiveTikzSource(document);
    }
  });

  editor.on("cursorActivity", () => {
    if (ownsWindowActiveState(document)) {
      updateActiveTikzSource(document);
    }
  });

  editor.on("docUpdate", () => {
    if (ownsWindowActiveState(document)) {
      windowStateStore.activeDocumentInfo = editor.documentInfo;
    }
  });

  editor.on("focus", () => {
    ipcRenderer
      .invoke("documents-provider", {
        command: "focus-leaf",
        payload: {
          leafId: props.leafId,
          windowId: props.windowId,
        },
      })
      .catch((err) => reportError(err));

    // NOTE: The lastLeafId will be changed in the documentTreeStore in response
    // to an event from main (DP_EVENTS.ACTIVE_FILE) which will be emitted as a
    // result of our focus-leaf event above.
    if (ownsWindowActiveState(document)) {
      windowStateStore.tableOfContents = editor.tableOfContents;
    }
  });

  editor.on("zettelkasten-link", (linkContents: string) => {
    ipcRenderer
      .invoke("application", {
        command: "force-open",
        payload: {
          linkContents,
          sourcePath: path,
          newTab: undefined, // let open-file command decide based on preferences
          leafId: props.leafId,
          windowId: props.windowId,
        },
      })
      .catch((err) => reportError(err));

    if (configStore.config.zkn.autoSearch) {
      emit("globalSearch", linkContents);
    }
  });

  editor.on("zettelkasten-tag", (tag: string) => {
    emit("globalSearch", tag);
  });

  // A count badge asked for the citing locations of its key ({ key },
  // issue #1 Phase 8); relay the request payload up the component tree to
  // App.vue.
  editor.on("reference-search", (request: ReferenceSearchRequest) => {
    emit("referenceSearch", request);
  });

  // A gutter chip was clicked: open that annotation's inline thread, or
  // close it when it is the one already open, as an editor comment glyph
  // toggles its thread.
  editor.on("annotation-selected", (annotationId: string) => {
    collaborationStore.selectAnnotation(
      collaborationStore.selectedAnnotationId === annotationId ? null : annotationId,
    );
  });

  editor.setCollaborationControls(mountCollaborationControl);

  // An in-editor help link (the completion info panel, issue #1 review A2)
  // requested the searchable Pandoc quick help: relay up to App.vue's
  // PandocQuickHelp mount — the same surface the Help menu opens.
  editor.on("pandoc-quick-help", () => {
    emit("openPandocQuickHelp");
  });

  // A keystroke (Mod-Alt-l) requested a flowmark format (issue #26). Run the
  // IPC format here in the renderer and surface any absence/error as a toast.
  editor.on("format-document", () => {
    editor
      .runFormatter(ipcMarkdownFormatter(path))
      .then(surfaceFormatResult)
      .catch((e) => {
        reportError("Format document failed", e);
      });
  });

  // The context menu (or command registry) requested the create-label
  // dialog for a resolved target (issue #1 Phase 6): relay the typed
  // request up to App.vue's dialog mount together with the closure that
  // performs the insertion once the dialog confirms a key. The closure
  // re-resolves the target in the CURRENT document (issue #1 Phase 8): the
  // dialog is modal only visually, so the request-time offsets are never
  // applied verbatim, and a stale target inserts nothing.
  editor.on("create-reference-label", (request: CreateReferenceLabelRequest) => {
    emit("createReferenceLabel", {
      family: request.family,
      proposedSlug: request.proposedSlug,
      documentPath: path,
      applyCreate: (intent: CreateReferenceLabelIntent): ConfirmReferenceLabelOutcome => {
        const outcome = confirmReferenceLabelInsertion(editor, request);
        if (outcome.status === "applied") {
          const { from, to, prefix, suffix } = outcome.insertion;
          editor.dispatch({ changes: { from, to, insert: prefix + intent.insertText + suffix } });
        }
        return outcome;
      },
    });
  });

  // The selection left a directly edited definition-id token (issue #1
  // Phase 6): offer the workspace rename. Declining does nothing further —
  // the local edit stays and the reference diagnostics flag the stale uses.
  editor.on("reference-key-edit-prompt", (intent: ReferenceKeyEditPromptIntent) => {
    promptWorkspaceRename(document, intent);
  });
}

/**
 * Loads a document, and everything that the editor shows of it.
 */
async function loadDocument(document: PaneDocument): Promise<void> {
  const { editor, path } = document;
  try {
    await editor.ready;
  } catch (error) {
    // The pane has no text for the tab, and the next activation loads again.
    editor.close();
    if (documents.get(path) === document) {
      documents.delete(path);
    }
    if (shownDocument.value === document) {
      showNoDocument();
    }
    throw error;
  }
  if (documents.get(path) !== document) {
    return; // The tab closed
  }

  giveWindowValues(document);
  giveTexVocabulary(editor);
  highlightSearchResults(document);
  await updateDescriptor(document);
  refreshFileDatabase(document);
  editor.projectInfo = projectInfoOf(path);
  await updateReferenceEntries(document);

  // Pull this document's collaboration session: a no-op if another pane
  // already cached it, a single IPC read if this is the first pane to ask.
  collaborationStore
    .ensureSession(path)
    .catch((err) => reportError("Could not fetch the collaboration session", err));
}

/**
 * Reads the descriptor of the document, which names its bibliography, and
 * gives the editor what it uses of both.
 */
async function updateDescriptor(document: PaneDocument): Promise<void> {
  const { editor, path } = document;
  const descriptor = await workspaceService.invoke("workspace-index", {
    command: "get-descriptor",
    payload: path,
  });
  if (descriptor.type !== "file" && descriptor.type !== "code") {
    throw new Error(`${path} is not a Markdown or code file`);
  }
  document.descriptor = descriptor;

  const library = descriptor.type === "file" ? await documentCitationDatabase(path) : undefined;
  if (library !== undefined) {
    updateCitationKeys(document, library).catch((e) =>
      reportError("Could not update citation keys", e),
    );
  }

  // Provide the editor instance with updated metadata
  editor.setMetadata({
    path,
    id: descriptor.type === "file" ? descriptor.id : "",
    library: library ?? CITEPROC_MAIN_DB,
  });
}

function refreshFileDatabase(document: PaneDocument): void {
  updateFileDatabase(document).catch((err) => reportError("Could not update file database", err));
}

/** Reads again the values that the editor derives from the workspace descriptors. */
function refreshWorkspaceState(document: PaneDocument): void {
  document.editor.projectInfo = projectInfoOf(document.path);
  refreshFileDatabase(document);
}

/**
 * Gives a document whose tab became active again what the window and the
 * workspace changed while the tab was not active.
 */
function refreshShownDocument(document: PaneDocument): void {
  giveWindowValues(document);
  giveCollaborationState(document);
  highlightSearchResults(document);
  refreshWorkspaceState(document);
  document.editor.syncCitationData();
  updateReferenceEntries(document).catch((err) =>
    reportError("Could not update workspace reference entries", err),
  );

  if (document.descriptor?.type === "file") {
    documentCitationDatabase(document.path)
      .then(async (library) => await updateCitationKeys(document, library))
      .catch((err) => reportError("Could not update citation keys", err));
  }
}

/**
 * A tab can become active without the user asking for it: a file that is
 * removed or renamed on disk activates its neighbour. The editor must not
 * take the keyboard from a text entry that the user types into elsewhere,
 * such as a sidebar filter or the editor of another pane.
 */
function isTypingOutsideLeaf(): boolean {
  const active = window.document.activeElement;
  if (!(active instanceof HTMLElement)) {
    return false;
  }
  const isTextEntry =
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement ||
    active.isContentEditable;
  if (!isTextEntry) {
    return false;
  }
  const leaf = active.closest<HTMLElement>("[data-leaf-id]");
  return leaf?.dataset.leafId !== props.leafId;
}

/**
 * Takes the view out of the pane: the active tab holds no text, or its load
 * failed. An empty editor would look like the text of that tab.
 */
function showNoDocument(): void {
  shownDocument.value = null;
  editorView?.dom.remove();
  editorView?.setState(EditorState.create());
}

/** Gives the view the document of the active tab. */
function showActiveDocument(): void {
  if (editorView === null) {
    return;
  }
  const path = activePath.value;
  if (path === null) {
    showNoDocument();
    return;
  }

  if (!editorView.dom.isConnected) {
    editorHost.value?.appendChild(editorView.dom);
  }
  const document = documents.get(path) ?? openDocument(path, editorView);
  document.editor.show();
  shownDocument.value = document;
  if (document.loading !== null) {
    void document.loading.then(() => {
      documentShown(document);
    });
    return;
  }

  documentShown(document);
  refreshShownDocument(document);
  if (document.lintAgain) {
    document.lintAgain = false;
    document.editor.lintAgain();
  }
}

/** The view shows a document with its text: the window and the caret follow it. */
function documentShown(document: PaneDocument): void {
  if (!isActive(document)) {
    return; // Another tab became active before the load ended
  }
  publishActiveEditorState(document);
  applyPendingNavigation();
  applyPendingJump();
  if (!document.editor.hasFocus() && !isTypingOutsideLeaf()) {
    document.editor.focus();
  }
}

/**
 * The lines that the window sent for the documents of this pane. The window
 * sends the line of a `[[file#heading]]` link when the tab of the file
 * exists, and the editor gets the text of the file later: a jump in an
 * editor without that text finds no such line. The line waits here until the
 * view shows the document with its text.
 */
const pendingJumpLines = new Map<string, number>();

/** Jumps to the line that waited for the shown document. */
function applyPendingJump(): void {
  const document = shownDocument.value;
  if (document === null || !isActive(document) || document.loading !== null) {
    return;
  }
  const lineNumber = pendingJumpLines.get(document.path);
  if (lineNumber !== undefined) {
    pendingJumpLines.delete(document.path);
    document.editor.jtl(lineNumber);
  }
}

/** A CSL name field: persons carry family names, institutions a literal. */
interface CSLNameField {
  family?: unknown;
  literal?: unknown;
}

/** Narrows a CSL item's author/editor field to a usable name list. */
function isNameList(value: unknown): value is CSLNameField[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === "object" && entry !== null)
  );
}

/** The year (or literal date) of a CSL item's issued field, if present. */
function formatIssuedDate(issued: unknown): string {
  if (typeof issued !== "object" || issued === null) {
    return "";
  }

  const dateParts = (issued as { "date-parts"?: unknown })["date-parts"];
  if (Array.isArray(dateParts) && Array.isArray(dateParts[0])) {
    const year: unknown = dateParts[0][0];
    if (typeof year === "number" || typeof year === "string") {
      return ` (${year})`;
    }
  }

  const literal = (issued as { literal?: unknown }).literal;
  if (typeof literal === "string" || typeof literal === "number") {
    return ` (${literal})`;
  }

  return "";
}

async function updateCitationKeys(
  document: PaneDocument,
  library: CitationDatabase,
): Promise<void> {
  const items = (
    await workspaceService.invoke("citeproc-provider", {
      command: "get-items",
      payload: { database: library },
    })
  ).map((item) => {
    // Get a rudimentary author list. Precedence are authors, then editors.
    // Fallback: Container title.
    let authors = "";
    const authorSrc = isNameList(item.author)
      ? item.author
      : isNameList(item.editor)
        ? item.editor
        : [];

    if (authorSrc.length > 0) {
      authors = authorSrc
        .map((author) => {
          if (typeof author.family === "string") {
            return author.family;
          } else if (typeof author.literal === "string") {
            return author.literal;
          } else {
            return undefined;
          }
        })
        .filter((elem) => elem !== undefined)
        .join(", ");
    } else if (typeof item["container-title"] === "string") {
      authors = item["container-title"];
    }

    let title = "";
    if (typeof item.title === "string") {
      title = item.title;
    } else if (typeof item["container-title"] === "string") {
      title = item["container-title"];
    }

    const date = formatIssuedDate(item.issued);

    // This is just a very crude representation of the citations.
    return {
      citekey: item.id,
      displayText: `${authors}${date} - ${title}`,
    };
  });

  document.editor.setCompletionDatabase("citations", items);
}

/**
 * Fetches the merged workspace reference state, selects the current file's
 * snapshot, and pushes its definitions as the typed 'references' completion
 * database (issue #1 Phase 3).
 */
/**
 * Every Project root visible in the workspace, projected to the pure
 * ProjectRootSpec shape the reference-status computation consumes (issue #1
 * Phase 7): a DirDescriptor with non-null settings.project maps to its
 * absolute path plus the ordered project-relative ProjectSettings.files list.
 */
function collectProjectRoots(): ProjectRootSpec[] {
  return workspaceStore.projectDirectories.map((directory) => ({
    rootPath: directory.path,
    files: [...directory.settings.project.files],
  }));
}

async function updateReferenceEntries(document: PaneDocument): Promise<void> {
  const requestId = ++document.latestReferenceRequestId;
  // Routed through the recoverable-error boundary (issue #1 Phase 8): a
  // failed fetch surfaces one closable toast and the editor keeps its last
  // known reference state — never a fabricated fallback, never an
  // uncloseable overlay.
  const outcome = await invokeReferenceProviderRecoverably(
    async (channel, message) => await ipcRenderer.invoke(channel, message),
    { command: "get-snapshot" },
    trans("Loading workspace references"),
  );
  if (outcome.status === "failed" || requestId !== document.latestReferenceRequestId) {
    return;
  }
  const state = outcome.value;

  // The provider serves the whole merged workspace state; the completion
  // database for this editor is fed from EVERY document's definitions,
  // annotated with their Project-membership status relative to this editor's
  // document and the visible Project roots (issue #1 Phase 7).
  const projectRoots = collectProjectRoots();

  const rawEntries: ReferenceCompletionEntry[] = state.snapshots
    .flatMap((candidate) => candidate.definitions)
    .map((definition) => ({
      key: definition.key,
      family: definition.family,
      title: definition.title,
      documentPath: definition.documentPath,
      sourceKind: definition.sourceKind,
      previewSource: definition.previewSource,
    }));
  const entries = annotateCompletionEntries(rawEntries, document.path, projectRoots);

  // The main-process reference provider owns the live buffer overlay. Do not
  // extract a parallel snapshot from the renderer: that would let an editor
  // pane diverge from the authority used by citing and rename operations.
  const liveSnapshot = state.snapshots.find(
    (candidate) => candidate.documentPath === document.path,
  );
  if (liveSnapshot === undefined) {
    document.editor.setCompletionDatabase("references", entries);
    return;
  }
  const workspace = state.snapshots;
  document.editor.setWorkspaceReferences(
    {
      snapshot: liveSnapshot,
      workspaceOccurrences: workspace.flatMap((candidate) => candidate.occurrences),
      resolutions: state.resolutions,
      projectRoots,
    },
    entries,
  );
}

/**
 * Describes a typed rename rejection as closable-toast material.
 *
 * @param   {ReferenceRenameRejection}  reason  The typed rejection
 *
 * @return  {string}                            The user-facing message
 */
function describeRenameRejection(reason: ReferenceRenameRejection): string {
  switch (reason.kind) {
    case "malformed-key":
      return trans('Cannot rename: "%s" is not a valid reference key.', reason.newKey);
    case "family-changed":
      return trans(
        'Cannot rename: the reference type cannot change from "%s:" to "%s:".',
        reason.oldFamily,
        reason.newFamily,
      );
    case "collision":
      return trans(
        "Cannot rename: %s is already defined in %s.",
        reason.newKey,
        reason.definitionPaths.join(", "),
      );
    case "unknown-key":
      return trans("Cannot rename: %s is not defined anywhere in this workspace.", reason.oldKey);
  }
}

/**
 * Offers the workspace rename for a directly edited definition id via a
 * non-blocking popup anchored at the edited token. Declining does nothing:
 * the local edit stays and the diagnostics flag the stale uses.
 *
 * @param   {PaneDocument}                  document  The document of the definition
 * @param   {ReferenceKeyEditPromptIntent}  intent    The prompt intent
 */
function promptWorkspaceRename(document: PaneDocument, intent: ReferenceKeyEditPromptIntent): void {
  const { state, instance } = document.editor;
  if (!isActive(document) || intent.documentPath !== document.path) {
    return;
  }

  const coords = instance.coordsAtPos(Math.min(intent.range.from, state.doc.length));
  const items: AnyMenuItem[] = [
    {
      label: trans('Rename "%s" to "%s" across the workspace…', intent.oldKey, intent.newKey),
      id: "apply-workspace-rename",
      type: "normal",
      action: () => {
        // A failed rename protocol run surfaces through the recoverable
        // boundary (review B8): one closable error toast, never a silent
        // console-only line.
        void runRecoverably(async () => {
          await runWorkspaceRename(document, intent);
        }, trans("Workspace rename"));
      },
    },
    {
      label: trans("Keep this edit only"),
      id: "decline-workspace-rename",
      type: "normal",
      action: () => {
        /* Declining does nothing further */
      },
    },
  ];
  showPopupMenu({ x: coords?.left ?? 0, y: coords?.bottom ?? 0 }, items);
}

/**
 * The pending rename preview shown by the dialog (#6): the confirmed
 * intent, the id under which the main process keeps the previewed edit,
 * and each changed line of each document. Nothing commits while this is
 * pending — Apply commits the edit of the id, Cancel restores the authored
 * local edit.
 */
interface RenamePreviewPrompt {
  document: PaneDocument;
  intent: ReferenceKeyEditPromptIntent;
  id: string;
  documents: WorkspaceEditDocumentPreview[];
}

const renamePreviewPrompt = shallowRef<RenamePreviewPrompt | undefined>(undefined);

/**
 * Runs the confirmed workspace rename protocol up to the PREVIEW (#6):
 * withdraws the local token edit (the atomic workspace rename owns the
 * whole change), previews, and shows each changed line of each document in
 * the workspace edit preview dialog. Nothing commits here — Apply in the
 * dialog commits, Cancel restores the authored edit. A rejection and a
 * failed preview restore the authored edit too; a rejection shows its
 * reason in a message, a failure rejects to the caller, which shows it.
 *
 * @param   {PaneDocument}                  document  The document of the definition
 * @param   {ReferenceKeyEditPromptIntent}  intent    The confirmed intent
 */
async function runWorkspaceRename(
  document: PaneDocument,
  intent: ReferenceKeyEditPromptIntent,
): Promise<void> {
  const { editor, path } = document;

  // Withdraw the local definition edit so the previewed rename computes
  // and applies the complete, consistent workspace edit set.
  editor.dispatch({
    changes: { from: intent.range.from, to: intent.range.to, insert: "#" + intent.oldKey },
  });
  // The preview reads the text of the document authority, so the request
  // holds the withdrawal.
  const preview: IssuedReferenceRenamePreview = await ipcRenderer
    .invoke("application", {
      command: "preview-reference-rename",
      payload: {
        oldKey: intent.oldKey,
        newKey: intent.newKey,
        edits: unconfirmedEdits(editor.state, path),
      },
    })
    .catch((error: Error) => {
      restoreAuthoredKey(editor, intent);
      throw error;
    });

  if (preview.status === "rejected") {
    restoreAuthoredKey(editor, intent);
    showToast(describeRenameRejection(preview.reason), "error");
    return;
  }

  renamePreviewPrompt.value = { document, intent, id: preview.id, documents: preview.documents };
}

/**
 * Puts the key that the author wrote back in place of the withdrawn one,
 * when the definition still holds the withdrawn key.
 */
function restoreAuthoredKey(editor: MarkdownEditor, intent: ReferenceKeyEditPromptIntent): void {
  const from = intent.range.from;
  const to = from + ("#" + intent.oldKey).length;
  if (editor.state.doc.sliceString(from, to) === "#" + intent.oldKey) {
    editor.dispatch({ changes: { from, to, insert: "#" + intent.newKey } });
  }
}

/**
 * Cancels the pending rename at the preview stage: nothing was committed,
 * and the user's authored key edit is restored so declining here equals
 * declining the original prompt (the diagnostics flag the stale uses).
 */
function cancelWorkspaceRename(): void {
  const prompt = renamePreviewPrompt.value;
  renamePreviewPrompt.value = undefined;
  if (prompt !== undefined) {
    restoreAuthoredKey(prompt.document.editor, prompt.intent);
  }
}

/**
 * Applies the previewed workspace rename (the dialog's Apply all): the
 * hash-fenced atomic commit and the confirmation toast carrying the
 * reachable Undo (issue #1, review A5 / US-17). The central document
 * authority applies every open-buffer transaction and acknowledges it
 * before the command returns; every renderer receives the resulting collab
 * update. Conflicts surface as closable toasts.
 */
async function applyWorkspaceRename(): Promise<void> {
  const prompt = renamePreviewPrompt.value;
  renamePreviewPrompt.value = undefined;
  if (prompt === undefined) {
    return;
  }
  const { intent, id, documents } = prompt;

  const outcome: CommitRenameOutcome = await ipcRenderer.invoke("application", {
    command: "commit-reference-rename",
    payload: { id },
  });

  if (outcome.status === "conflict") {
    showToast(
      trans(
        "Rename aborted: %s changed concurrently. No document was modified.",
        outcome.conflict.documentPath,
      ),
      "error",
    );
    return;
  }

  showToast(
    trans("Renamed %s to %s across %s documents.", intent.oldKey, intent.newKey, documents.length),
    "info",
    8000,
    {
      label: trans("Undo"),
      onAction: () => {
        undoWorkspaceRename().catch((err) => reportError("Workspace rename undo failed", err));
      },
    },
  );
}

/**
 * Invokes the production rename-undo route (issue #1, review A5): the
 * 'application' channel's 'undo-reference-rename' command reaches the
 * reference provider's one-shot, hash-fenced undoRename(). The document
 * authority applies and acknowledges every open-buffer inverse before the
 * command returns; conflicts and a consumed record surface as closable
 * toasts.
 */
async function undoWorkspaceRename(): Promise<void> {
  const outcome: UndoRenameOutcome = await ipcRenderer.invoke("application", {
    command: "undo-reference-rename",
  });

  if (outcome.status === "no-pending-undo") {
    showToast(trans("Nothing to undo: no workspace rename is pending."), "error");
    return;
  }

  if (outcome.status === "conflict") {
    showToast(
      trans(
        "Undo aborted: %s changed after the rename. No document was modified.",
        outcome.conflict.documentPath,
      ),
      "error",
    );
    return;
  }

  showToast(trans("Workspace rename undone."));
}

async function updateFileDatabase(document: PaneDocument): Promise<void> {
  // Get all our files ...
  const fileDatabase: Array<{ filename: string; displayName: string; id: string }> = [];

  // ... under the wikilink target each one is written as, and the links that
  // name no document yet
  const linkTargets: Record<string, string> = await ipcRenderer.invoke("link-provider", {
    command: "get-link-targets",
  });
  const linkDatabase: Record<string, WikilinkEdge[]> = await ipcRenderer.invoke("link-provider", {
    command: "get-link-database",
  });

  for (const file of workspaceStore.descriptorMap.values()) {
    if (file.type !== "file") {
      continue;
    }
    const target = linkTargets[file.path];
    if (target === undefined) {
      continue; // Not part of an indexed workspace yet
    }
    fileDatabase.push({ filename: target, displayName: getDocumentTitle(file), id: file.id });
  }

  const unresolved = new Set(
    Object.values(linkDatabase)
      .flat()
      .filter((edge) => edge.path === undefined)
      .map((edge) => edge.target),
  );
  for (const target of unresolved) {
    fileDatabase.push({ filename: target, displayName: target, id: "" });
  }

  document.editor.setCompletionDatabase("files", fileDatabase);
  await updateWikilinkResolutions(document, true);
}

// The requests that follow from the text of the document. Each reads the
// whole document, so they wait until the author stops typing.
const refreshDocumentRequests = _.debounce(() => {
  if (shownDocument.value !== null) {
    updateWikilinkResolutions(shownDocument.value, false).catch((error) =>
      reportError("Could not resolve the wikilinks", error),
    );
  }
}, 200);

/**
 * Asks the link provider how the wikilink targets of the document resolve,
 * for the wikilink chips. Without `force`, it asks only when the set of
 * targets changed; with it (the workspace changed), always.
 */
async function updateWikilinkResolutions(document: PaneDocument, force: boolean): Promise<void> {
  const { editor, path } = document;
  // The links of the syntax tree of the editor, which reads them with the
  // link format of the settings. The request waits for the whole tree.
  const { state } = editor;
  const tree = ensureSyntaxTree(state, state.doc.length, Number.POSITIVE_INFINITY);
  if (tree === null) {
    throw new Error(`The editor of ${path} has no Markdown syntax tree`);
  }
  const targets = wikilinkTargetsIn(markdownToAST(state.doc.toString(), tree));
  const key = targets.join("\n");
  if (!force && key === document.wikilinkTargets) {
    return;
  }
  document.wikilinkTargets = key;
  const resolutions = await ipcRenderer.invoke("link-provider", {
    command: "resolve-wikilinks",
    payload: { sourcePath: path, targets },
  });
  editor.setWikilinkResolutions(new Map(Object.entries(resolutions)));
}

function highlightSearchResults({ editor, path }: PaneDocument): void {
  const result = globalSearchResults.value.find((r) => r.documentPath === path);
  // The provider reports every match as offsets into the whole document.
  editor.highlightRanges(
    result === undefined
      ? []
      : result.matches.map((match) => EditorSelection.range(match.range.from, match.range.to)),
  );
}
</script>

<style lang="less">
// Editor Geometry

// Editor margins left and right for all breakpoints in both fullscreen and
// normal mode.
@editor-margin-fullscreen-sm:  50px;
@editor-margin-fullscreen-md:   5vw;
@editor-margin-fullscreen-lg:  10vw;
@editor-margin-fullscreen-xl:  20vw;
@editor-margin-fullscreen-xxl: 30vw;

.main-editor-wrapper {
  width: 100%;
  height: 100%;
  overflow-x: hidden;
  overflow-y: auto;
  background-color: #ffffff;
  transition: 0.2s background-color ease;
  position: relative;

  .main-editor-workspace {
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    display: flex;
    overflow: hidden;
  }

  .main-editor-host {
    flex: 1 1 auto;
    width: 100%;
    min-width: 0;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    // The size container of the side padding of the scroller.
    container-type: inline-size;

    > .cm-editor { width: 100%; }
  }

  .tikz-edit-external {
    min-height: 36px;
    padding: 4px 12px;
    border: 1px solid currentColor;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;

    &:hover:not(:disabled) { background: color-mix(in srgb, currentColor 8%, transparent); }
    &:disabled { opacity: 0.4; cursor: not-allowed; }
  }

  .tikz-editor-resize-handle {
    flex: 0 0 5px;
    cursor: col-resize;
    background: #d5d5d5;

    &[data-resize-handle-state="hover"],
    &[data-resize-handle-state="drag"] { background: #808080; }
  }

  .cm-editor {
    // 50 px on each side from a pane of 600 px, 8 px up to a pane of 300 px:
    // a narrow pane gives its width to the text column.
    .cm-scroller { padding: 50px ~"clamp(8px, 14cqi - 34px, 50px)"; }
    .cm-content { min-width: 0; }
  }

  // If a code file is loaded, we need to display the editor contents in monospace.
  &.code-file .cm-editor {
    font-family: Inconsolata, monospace;

    // Reset the margins for code files
    .cm-scroller { padding: 0px; }
  }
}

body.dark .main-editor-wrapper {
  background-color: #2b2b2c;
}

// CodeMirror fullscreen
.main-editor-wrapper.fullscreen {
  // This makes the editor pane show "fullscreen" on top over the rest of the UI
  // except the toolbar (due to a position: relative on the window content div).
  position: absolute;
  top: 0;

  .cm-scroller {
    @media(min-width: 1301px) { padding: 0 @editor-margin-fullscreen-xxl; }
    @media(max-width: 1300px) { padding: 0 @editor-margin-fullscreen-xl; }
    @media(max-width: 1100px) { padding: 0 @editor-margin-fullscreen-lg; }
    @media(max-width: 1000px) { padding: 0 @editor-margin-fullscreen-md; }
    @media(max-width:  800px) { padding: 0 @editor-margin-fullscreen-sm; }

  }
}

body.darwin {
    .main-editor-wrapper.fullscreen {
      border-top: 1px solid #d5d5d5;
  }

  &.dark {
    .main-editor-wrapper.fullscreen {
      border-top-color: #505050;
    }
  }
}

</style>
