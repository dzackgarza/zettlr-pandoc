/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        MarkdownEditor class
 * CVM-Role:        View
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This module contains the functionality to spin up a fully
 *                  functioning CodeMirror editor containing all the additional
 *                  API calls and hooks that Zettlr makes use of for its
 *                  powerful internal editor. The class's API provides a
 *                  multitude of options to tweak the editor to the specific
 *                  needs of different environments.
 *
 * END HEADER
 */

// Import our additional styles we need to put here since we don't have a Vue
// component for the editor itself.
import "@dzack/pandoc-editor/editor.css";

import { closeCompletion } from "@codemirror/autocomplete";
import { setDiagnosticsEffect } from "@codemirror/lint";
import { openSearchPanel } from "@codemirror/search";
import {
  type ChangeDesc,
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
  type StateEffect,
  Text,
  Transaction,
  type TransactionSpec,
} from "@codemirror/state";
// CodeMirror imports
import { closeHoverTooltips, Decoration, EditorView } from "@codemirror/view";
import { languageClient } from "@common/modules/language-client";
import type {
  EditorReferences,
  LanguageDocument,
} from "@common/modules/language-client/document-workspace";
import { mapAnnotationThroughChanges } from "@common/util/annotation-anchors";
import type { PhraseDictionaryEntry } from "@common/util/phrase-dictionary";
import { editsOf, mapSuggestionThroughChanges } from "@common/util/review-suggestion-anchors";
import { sharedStepEffect } from "@common/util/serialize-change-set";
import { boundedChangesBetween } from "@common/util/text-changes";
import type { PlacedAnnotationSet } from "@dts/common/document-collaboration";
import { DocumentType } from "@dts/common/documents";
import type { ProjectInfo } from "@dts/common/project-info";
import type { QuickTexCatalogue } from "@dts/common/quicktex";
import type { EditorCommandName } from "@dts/common/shortcut-names";
import type { UserSnippet } from "@dts/common/snippets";
import { foldEffect, foldState } from "@dzack/pandoc-editor/language";
import { type DocumentLocation, type SourceRange } from "@dzack/pandoc-editor/references/types";
import { darkModeEffect, useDarkModeEditor } from "@dzack/pandoc-editor/theme/dark-mode";
import { editorThemes } from "@dzack/pandoc-editor/theme/index";
import type { AnnotationSet } from "@dzack/pandoc-editor/types/annotation-domain";
import type { ReviewDiffSession } from "@dzack/pandoc-editor/types/review-diff";
import { texCommandsAt } from "@dzack/pandoc-editor/util/document-tex-commands";
import { parsePandocAttributes } from "@dzack/pandoc-editor/util/parse-pandoc-attributes";
// Keymaps/Input modes
/**
 * APIs
 */
import EventEmitter from "events";
import _ from "underscore";
import { phraseCompletionsUpdate, snippetsUpdate } from "./autocomplete";
// Utilities
import { copyAsHTML } from "./commands/copy-as-html";
// Custom commands
import { runEditorCommand } from "./commands/editor-commands";
import {
  type FormatResult,
  formatDocument,
  type MarkdownFormatter,
} from "./commands/format-document";
import { applyPandocDivOrSpan } from "./commands/markdown";
import { moveSection, type SectionMove, sameHeading } from "./commands/move-section";
import { externalLintAgain, lintNow } from "./diagnostics/external-linter-adapter";
import { languageToolState, updateLTState } from "./diagnostics/language-tool-state";
// Main configuration
import {
  type CoreExtensionOptions,
  getJSONExtensions,
  getMarkdownExtensions,
  getTexExtensions,
  getYAMLExtensions,
  inputModeCompartment,
} from "./editor-extension-sets";
import { activeTikz } from "./plugins/active-tikz-block";
import { clickListeners } from "./plugins/click-listeners";
import {
  collaborationControls,
  type MountCollaborationControl,
} from "./plugins/collaboration-controls";
import {
  type ConfirmReferenceLabelOutcome,
  type CreateReferenceLabelIntent,
  type CreateReferenceLabelRequest,
  confirmReferenceLabelInsertion,
  openCreateReferenceLabelEffect,
} from "./plugins/create-reference-label";
import {
  documentReferencesField,
  showDocumentReferences,
} from "./plugins/document-references-field";
import { changesSinceVersion } from "./plugins/document-version";
import { type EditorDocument, editorDocument } from "./plugins/editor-document";
import { editorMetadataFacet } from "./plugins/editor-metadata";
import { emacsPlugin } from "./plugins/emacs-mode";
import { formatDocumentEffect } from "./plugins/format-document-effect";
import { jumps, jumpTo, leavesPlace } from "./plugins/jump";
import { openPandocQuickHelpEffect } from "./plugins/pandoc-quick-help-effect";
import { placeMarks } from "./plugins/place-marks";
import { projectInfoField, projectInfoUpdateEffect } from "./plugins/project-info-field";
import { openReferenceSearchEffect } from "./plugins/reference-search-effect";
import {
  DocumentConnection,
  type PullUpdateCallback,
  type PushUpdateCallback,
  reloadStateEffect,
} from "./plugins/remote-doc";
import {
  getReviewChunksState,
  reviewChunksBroadcast,
  reviewChunksExtension,
} from "./plugins/review-chunks";
import { ServerAnswer } from "./plugins/server-answer";
import { placedRecordsField, recordsPlacedEffect } from "./plugins/shown-documents";
import { textStatistics } from "./plugins/statistics-fields";
import {
  annotationChipClickedEffect,
  clearAnnotationDraftEffect,
  setActiveAnnotationEffect,
  setAnnotationDraftEffect,
  setAnnotationSessionEffect,
  showResolvedAnnotationsEffect,
} from "./plugins/text-annotations";
import { tableOfContents } from "./plugins/toc-field";
import { vimPlugin } from "./plugins/vim-mode";
import {
  showWikilinkResolutions,
  wikilinkResolutionsField,
} from "./plugins/wikilink-resolutions-field";
import { workspaceSearchEffect, workspaceSearchField } from "./plugins/workspace-search-matches";
import { EMPTY_QUICKTEX, quickTexUpdate } from "./quicktex";
import { syncCitationData } from "./renderers/render-citations";
import { type DiagnosticCounts, diagnosticCounts } from "./statusbar/diagnostics";
import { insertEmptyTable } from "./table-editor/commands/tables";
import { TikzEditConnection } from "./tikz-edit-client";
import { tikzEditSessionsField } from "./tikz-edit-sessions";
import { citationSourceChanged } from "./util/citation-source";
import {
  cloneEditorConfiguration,
  configField,
  configUpdateEffect,
  type EditorConfiguration,
  type EditorWindowConfiguration,
  getDefaultConfig,
} from "./util/configuration";
import { pasteAsPlain } from "./util/paste-as-plain";
import { PlaceSender } from "./util/place-sender";
import {
  captureDocumentLocation,
  markLocation,
  scrollToLocation,
  selectLocation,
  startOfBody,
} from "./util/reference-navigation";
import type { ToCEntry } from "./util/table-of-contents";

/** The names that the language server protocol has for the document types. */
const LANGUAGE_IDS: Record<DocumentType, string> = {
  [DocumentType.Markdown]: "markdown",
  [DocumentType.LaTeX]: "latex",
  [DocumentType.YAML]: "yaml",
  [DocumentType.JSON]: "json",
};

/**
 * This is basically the old Codemirror 5 way of representing positions. While
 * Codemirror 6 is way more efficient describing everything as a string offset,
 * the line/ch representation makes a lot of sense for the users, so we keep
 * offering that here.
 */
export interface UserReadablePosition {
  line: number;
  ch: number;
}

/** What the LanguageTool linter is doing, for the window's status bar. */
export type LanguageToolStatus =
  | { state: "off" }
  | { state: "running" }
  | { state: "error"; message: string }
  | { state: "idle"; language: string; overrideLanguage: string; supportedLanguages: string[] };

/**
 * Everything the window's status bar shows about the active editor, derived
 * once here from the editor state on every document update.
 */
export interface DocumentInfo {
  /** The counts of the document, once the language server counted it */
  words: number | undefined;
  chars: number | undefined;
  cursor: UserReadablePosition;
  /** The cursor's offset in the document */
  offset: number;
  selections: Array<{
    anchor: UserReadablePosition;
    head: UserReadablePosition;
  }>;
  readabilityMode: boolean;
  diagnostics: DiagnosticCounts;
  languageTool: LanguageToolStatus;
  /** The project the document belongs to, if any */
  project: ProjectInfo | undefined;
}

export type FetchDoc = (
  filePath: string,
) => Promise<{ content: string; type: DocumentType; startVersion: number }>;

/**
 * This interface is used to provide the editor with an API of where to fetch
 * the documents from. The remote could be, e.g., either behind a websocket or
 * an IPC bridge.
 */
export interface DocumentAuthorityAPI {
  /**
   * Used to fetch the document from the document authority
   */
  fetchDoc: FetchDoc;
  /**
   * Used to read the place that the author had in the document, in this pane
   * or else in the pane that showed the document last
   */
  fetchPlace: (filePath: string, leafId: string) => Promise<DocumentLocation | undefined>;
  /**
   * Used to keep the place of the author in the document
   */
  keepPlace: (location: DocumentLocation, leafId: string) => void;
  /**
   * Used to give the history of the pane a place that the author leaves, by a
   * jump inside the document or for another document
   */
  leavePlace: (
    location: DocumentLocation,
    pane: { windowId: string; leafId: string },
    jump: boolean,
  ) => void;
  /**
   * Used to pull new updates from the document authority
   */
  pullUpdates: PullUpdateCallback;
  /**
   * Used to push updates to the document authority
   */
  pushUpdates: PushUpdateCallback;
}

/**
 * One open document of a pane, with everything the editor knows about it: the
 * text, the undo history, the selection, the folds, the review and the
 * annotations are fields of its editor state.
 *
 * A pane has one editor view and gives it to each of its documents. The
 * document that the view shows (`show`) has its state in the view. Each other
 * document has its state here (`hide`), with the scroll position, and stays
 * connected to the document authority: an update that another editor or
 * another program makes goes into the state, and no view does work for it.
 */
export default class MarkdownEditor extends EventEmitter implements EditorDocument {
  /** Whether the view of the pane shows this document. */
  private shown = false;
  /** The state of the document while the view does not show it. */
  private hiddenState: EditorState = EditorState.create();
  /** The scroll position of the document while the view does not show it. */
  private hiddenScroll: StateEffect<unknown> | null = null;
  /** Sends the place of the author when they rest at it. */
  private readonly placeSender = new PlaceSender(() => {
    this.sendPlace();
  });
  /** Whether the pane closed the document. */
  private closed = false;
  /** The link to the document authority, for the state that is loaded. */
  private connection: DocumentConnection | null = null;
  /** The link to the external editors of the diagrams of the document. */
  private tikzEdits: TikzEditConnection | null = null;
  /** This document at the language server of the workspace. */
  private languageDocument: LanguageDocument | null = null;
  /** The answers of the language server that the state shows. */
  private serverAnswers: Array<Pick<ServerAnswer<unknown>, "textChanged" | "close">> = [];
  /**
   * The absolute path to the document represented by this MainEditor instance.
   *
   * @var {string}
   */
  private readonly representedDocument: string;
  /**
   * The API method used to synchronize the document with an authority.
   *
   * @var {DocumentAuthorityAPI}
   */
  private readonly authority: DocumentAuthorityAPI;
  /**
   * The configuration that loadDocument() builds the state from. Once the
   * state exists, its configField owns the configuration.
   *
   * @var {EditorConfiguration}
   */
  private pendingConfig: EditorConfiguration;

  /**
   * Resolves when the initial document has been installed into CodeMirror.
   * Consumers must handle rejection and surface it to the user.
   */
  public readonly ready: Promise<void>;

  /**
   * Whether the editor holds its document. Before the first load ends, the
   * state is empty, without a language and without a syntax tree.
   */
  private _documentLoaded = false;

  /**
   * The database cache for the various autocompletes.
   *
   * @var {any}
   */
  private readonly databaseCache: {
    snippets: UserSnippet[];
    phrases: PhraseDictionaryEntry[];
    quickTex: QuickTexCatalogue;
  };

  private readonly reviewDiffCompartment: Compartment;

  /** The review and the annotations of the document, as the main process sent them. */
  private reviewDiffSession: ReviewDiffSession | null = null;
  private annotations: (AnnotationSet & Partial<PlacedAnnotationSet>) | null = null;
  /** Whether one of the two names a version that the editor has not got yet. */
  private recordsWait = false;
  /**
   * Whether the editor loads its document. A document that main loaded again
   * starts at version 0, so until the load ends a version of the records can
   * be one of another text than that of the state.
   */
  private documentLoads = true;

  /** Holds the inline review and annotation controls once a host supplies them. */
  private readonly collaborationControlsCompartment = new Compartment();
  private collaborationControlMount: MountCollaborationControl | null = null;

  /**
   * Opens a document in a pane. Immediately after instantiation the editor will
   * pull the document from the given authorityAPI and set it up. The view shows
   * the document after a call of `show`.
   *
   * @param  {EditorView}            instance             The view of the pane
   * @param  {string}                leafId               The ID of the leaf
   *                                                      this editor is part of
   * @param  {string}                windowId             The window's ID
   * @param  {string}                representedDocument  The absolute path to
   *                                                      the file that will be
   *                                                      loaded in this editor
   * @param  {DocumentAuthorityAPI}  authorityAPI         The authority API this
   *                                                      editor should use.
   *                                                      Should normally be the
   *                                                      IPC authority.
   */
  constructor(
    readonly instance: EditorView,
    readonly leafId: string,
    readonly windowId: string,
    representedDocument: string,
    authorityAPI: DocumentAuthorityAPI,
    windowConfiguration?: EditorWindowConfiguration,
  ) {
    super(); // Set up the event emitter

    this.authority = authorityAPI;
    this.representedDocument = representedDocument;

    // Since the editor state needs to be rebuilt from scratch sometimes, we
    // cache the autocomplete databases so that we don't have to re-fetch them
    // everytime.
    this.databaseCache = {
      snippets: [],
      phrases: [],
      quickTex: EMPTY_QUICKTEX,
    };
    this.reviewDiffCompartment = new Compartment();

    // Same goes for the config. Construction must start from the caller's
    // actual configuration, not from the defaults followed by an asynchronous
    // correction: the extension set (in particular the light/dark theme
    // compartment) is built during loadDocument(). Calling
    // setWindowConfiguration() here would also be invalid because the state has
    // no configuration yet.
    const initialConfig = getDefaultConfig();
    // TODO: This is bad style imho
    initialConfig.metadata.path = representedDocument;
    // The editor sorts and changes its configuration. It keeps a copy, so the
    // configuration of the caller stays as the caller made it.
    this.pendingConfig = cloneEditorConfiguration({ ...initialConfig, ...windowConfiguration });

    // Immediately begin loading the document. The owning renderer awaits this
    // promise so initialization failures cannot disappear into a console-only
    // catch while an empty view remains visible.
    this.ready = this.loadDocument();
  }

  /** The state of the document, in the view or behind another document. */
  get state(): EditorState {
    return this.shown ? this.instance.state : this.hiddenState;
  }

  /** Changes the state of the document, in the view or behind another one. */
  dispatch(transactions: readonly Transaction[]): void;
  dispatch(...specs: TransactionSpec[]): void;
  dispatch(...input: TransactionSpec[] | [readonly Transaction[]]): void {
    const [first] = input;
    const transactions: readonly Transaction[] = Array.isArray(first)
      ? first
      : first instanceof Transaction
        ? [first]
        : [this.state.update(...(input as TransactionSpec[]))];
    if (this.shown) {
      this.instance.dispatch(transactions);
      return;
    }

    const startState = this.hiddenState;
    for (const { state, docChanged, changes } of transactions) {
      this.hiddenState = state;
      if (docChanged) {
        this.hiddenScroll = this.hiddenScroll?.map(changes) ?? null;
      }
    }
    this.transactionsApplied(startState, transactions);
  }

  /** What each change of the state causes outside of the state. */
  private transactionsApplied(startState: EditorState, transactions: readonly Transaction[]): void {
    this.connection?.stateChanged(startState);
    this.languageDocument?.transactionsApplied(transactions);
    for (const transaction of transactions) {
      if (transaction.isUserEvent("undo") || transaction.isUserEvent("redo")) {
        for (const effect of transaction.effects) {
          // The authority takes back the others with the update itself.
          if (effect.is(sharedStepEffect) && effect.value.kind === "workspace-edit") {
            this.emit("workspace-edit-step", effect.value);
          }
        }
      }
    }
    if (transactions.some(({ docChanged }) => docChanged)) {
      for (const answer of this.serverAnswers) {
        answer.textChanged();
      }
    }
    if (this.recordsWait) {
      // The transactions can hold the version that the records are in. A view
      // takes no transaction while it updates.
      queueMicrotask(() => this.placeRecords());
    }
    if (
      transactions.some((transaction) =>
        transaction.effects.some((effect) => effect.is(reloadStateEffect)),
      )
    ) {
      // ATTENTION: The document state is out of sync with the document
      // authority, so we must reload it.
      this.reload().catch((error) => this.emit("document-load-error", error));
    }
  }

  /**
   * Shows the document in the view of the pane. The document that the view
   * shows until then must be hidden first.
   */
  show(): void {
    if (this.shown || this.closed) {
      return;
    }
    this.shown = true;
    this.instance.setState(this.hiddenState);
    if (this.hiddenScroll !== null) {
      this.instance.dispatch({ effects: this.hiddenScroll });
    }
  }

  /**
   * Takes the document out of the view, with the place of the author in it.
   * The view keeps the old state until it gets another one.
   */
  hide(): void {
    if (!this.shown) {
      return;
    }
    // A field inside the document (the YAML header, a table cell) gives its
    // text to the document when it loses the focus.
    const focused = this.instance.root.activeElement;
    if (
      focused instanceof HTMLElement &&
      focused !== this.instance.contentDOM &&
      this.instance.dom.contains(focused)
    ) {
      focused.blur();
    }
    this.closeTransientPanels();
    // A scroll position that the view has not applied yet is applied by the
    // measurement that this read of the layout causes.
    this.instance.lineBlockAtHeight(0);
    const place = this.sendPlace();
    if (place !== undefined) {
      this.leavePlace(place, false);
    }
    this.hiddenScroll = this.instance.scrollSnapshot();
    this.hiddenState = this.instance.state;
    this.shown = false;
  }

  /**
   * Sends the place of the author in the shown document to main, which keeps
   * it for the next editor of the document: in another pane, after the tab
   * closed and opened again, and after a restart.
   */
  private sendPlace(): DocumentLocation | undefined {
    this.placeSender.cancel();
    // A pane without a layout shows no text that could be at its top.
    if (!this.shown || !this._documentLoaded || this.instance.scrollDOM.clientHeight === 0) {
      return undefined;
    }
    const place = captureDocumentLocation(this.instance, this.representedDocument);
    this.authority.keepPlace(place, this.leafId);
    return place;
  }

  /** Marks a place that the author leaves, and gives it to the history of the pane. */
  private leavePlace(place: DocumentLocation, jump: boolean): void {
    const { windowId, leafId } = this;
    this.authority.leavePlace(markLocation(this.instance, place), { windowId, leafId }, jump);
  }

  /**
   * The list of completions and a hover of the shown text have a place in that
   * text. CodeMirror keeps a measurement that their plugin asked for across
   * `setState` and runs it against the new text, where the place can lie
   * beyond the end ("Invalid position"). They close before the view gets
   * another state, so that measurement has nothing to place.
   */
  private closeTransientPanels(): void {
    closeCompletion(this.instance);
    this.instance.dispatch({ effects: closeHoverTooltips });
  }

  /**
   * Returns the correct set of extensions for the given document
   *
   * @param   {string}        filePath      The file path
   * @param   {DocumentType}  type          The type of file we're dealing with
   * @param   {number}        startVersion  The initial synchronization number
   *
   * @return  {Extension[]}                 The extension set
   */
  private _getExtensions(filePath: string, type: DocumentType, startVersion: number): Extension[] {
    const editorInstance = this;

    const options: CoreExtensionOptions = {
      initialConfig: cloneEditorConfiguration(this.currentConfiguration()),
      filePath,
      startVersion,
      updateListener: (update) => {
        if (update.focusChanged && update.view.hasFocus) {
          this.emit("focus");
        }

        if (update.selectionSet || update.docChanged) {
          this.placeSender.schedule();
        }

        if (activeTikz(update.startState) !== activeTikz(update.state)) {
          this.emit("active-tikz");
        }

        if (citationSourceChanged(update.startState, update.state)) {
          this.emit("citation-source");
        }

        if (update.selectionSet) {
          this.emit("docUpdate");
        }

        for (const transaction of update.transactions) {
          for (const effect of transaction.effects) {
            if (effect.is(textStatistics.received)) {
              this.emit("docUpdate");
            }

            if (effect.is(tableOfContents.received)) {
              this.emit("outline");
            }

            // A lint set its diagnostics, so the counts of the document
            // info changed. Such a transaction changes no selection and no
            // word count.
            if (effect.is(setDiagnosticsEffect)) {
              this.emit("docUpdate");
            }

            // A count badge asked for the citing locations of its key
            // ({ key }): surface the request payload to the shell
            // (MainEditor.vue relays it up to App.vue's overlay).
            if (effect.is(openReferenceSearchEffect)) {
              this.emit("reference-search", effect.value);
            }

            // A gutter chip was clicked: the pane opens or closes that
            // annotation's inline thread. The editor never selects on its
            // own — it reports which chip was hit.
            if (effect.is(annotationChipClickedEffect)) {
              this.emit("annotation-selected", effect.value);
            }

            // Create-reference-label request (issue #1 Phase 6): surface
            // the typed request to the shell (MainEditor.vue relays it up
            // to App.vue's CreateReferenceLabelDialog mount).
            if (effect.is(openCreateReferenceLabelEffect)) {
              this.emit("create-reference-label", effect.value);
            }

            // Pandoc quick-help request (issue #1, review A2 / US-06): an
            // in-editor help link — the completion info panel — asked for
            // the searchable quick help; MainEditor.vue relays it up to
            // App.vue's PandocQuickHelp mount.
            if (effect.is(openPandocQuickHelpEffect)) {
              this.emit("pandoc-quick-help");
            }

            // A keystroke requested a flowmark format (issue #26). The actual
            // IPC format runs in the renderer (MainEditor.vue), which has
            // electron; the editor core only relays the request.
            if (effect.is(formatDocumentEffect)) {
              this.emit("format-document");
            }
          }
        }

        this.transactionsApplied(update.startState, update.transactions);
      },
      languageDocument: () => this.languageDocument,
      onWikiLink(url) {
        editorInstance.emit("zettelkasten-link", url);
      },
      onTag(tag) {
        editorInstance.emit("zettelkasten-tag", tag);
      },
      domEventsListeners: clickListeners(),
      renameListener: (intent) => {
        editorInstance.emit("rename-reference", intent);
      },
    };

    let extensions: Extension[];
    switch (type) {
      case DocumentType.Markdown:
        extensions = getMarkdownExtensions(options);
        break;
      case DocumentType.LaTeX:
        extensions = getTexExtensions(options);
        break;
      case DocumentType.YAML:
        extensions = getYAMLExtensions(options);
        break;
      case DocumentType.JSON:
        extensions = getJSONExtensions(options);
        break;
    }

    // Every load builds a fresh EditorState without records. `loadDocument`
    // places the review and the annotations in it.
    extensions.push(
      this.reviewDiffCompartment.of([]),
      this.collaborationControlsCompartment.of(
        this.collaborationControlMount === null
          ? []
          : collaborationControls(this.collaborationControlMount),
      ),
      editorDocument.of(this),
      placeMarks,
      leavesPlace.of((view) => {
        const place = captureDocumentLocation(view, this.representedDocument);
        return () => {
          this.leavePlace(place, true);
        };
      }),
      // This particular editor type needs access to the window and leaf IDs
      editorMetadataFacet.of({ windowId: this.windowId, leafId: this.leafId }),
      EditorView.domEventObservers({
        scroll: () => {
          this.placeSender.schedule();
        },
      }),
    );
    // The window styles a code file by a class of its content.
    if (type !== DocumentType.Markdown) {
      extensions.push(EditorView.contentAttributes.of({ class: "code" }));
    }
    return extensions;
  }

  /**
   * Installs the inline review and annotation controls, filled by `mount`
   * (see plugins/collaboration-controls.ts). The pane that shows this editor
   * supplies it; an editor without a host shows the change locators only.
   */
  setCollaborationControls(mount: MountCollaborationControl): void {
    this.collaborationControlMount = mount;
    if (this.collaborationControlsCompartment.get(this.state) !== undefined) {
      this.dispatch({
        effects: this.collaborationControlsCompartment.reconfigure(collaborationControls(mount)),
      });
    }
  }

  /**
   * Loads the document from main and sets up everything required to display and
   * edit it. The author comes back to the place that they left in it. A load into an editor that shows the document is a reload: the
   * author keeps their place (the caret, the scroll position, the folds) and
   * the focus stays where it is.
   */
  async loadDocument(): Promise<void> {
    this.documentLoads = true;
    const isReload = this._documentLoaded;
    const [{ content, type, startVersion }, keptPlace] = await Promise.all([
      this.authority.fetchDoc(this.representedDocument),
      isReload ? undefined : this.authority.fetchPlace(this.representedDocument, this.leafId),
    ]);
    if (this.closed) {
      return; // The author closed the document before its text arrived
    }
    const place = isReload ? this.placeIn(content) : null;
    const serverValues = [tableOfContents, textStatistics].flatMap((value) =>
      value.carriedFrom(this.state),
    );

    // The documents contents have changed, so we must recreate the state
    const state = EditorState.create({
      doc: Text.of(content.split("\n")),
      extensions: this._getExtensions(this.representedDocument, type, startVersion),
    });

    // The connections belong to the state that goes: they send its last
    // updates and end its external editors.
    this.closeConnections();
    if (this.shown) {
      if (isReload) {
        this.closeTransientPanels();
      }
      this.instance.setState(state);
    } else {
      this.hiddenState = state;
    }
    this.connection = new DocumentConnection(
      this,
      this.representedDocument,
      this.authority.pullUpdates,
      this.authority.pushUpdates,
    );
    this.languageDocument = languageClient.openDocument(
      this.representedDocument,
      LANGUAGE_IDS[type],
      this,
    );
    this.languageDocument.onDiagnosticsChanged = () => {
      this.dispatch({ effects: externalLintAgain.of(null) });
    };
    this.askLanguageServer(state, this.languageDocument);
    if (state.field(tikzEditSessionsField, false) !== undefined) {
      this.tikzEdits = new TikzEditConnection(this);
    }

    if (place !== null) {
      this.dispatch({
        selection: place.selection,
        effects: [...place.folds.map((fold) => foldEffect.of(fold)), ...serverValues],
      });
      if (this.shown) {
        this.dispatch({ effects: place.scroll });
      } else {
        this.hiddenScroll = place.scroll;
      }
    } else if (keptPlace !== undefined) {
      this.goToLocation(keptPlace);
    } else {
      this.dispatch({ selection: { anchor: startOfBody(state) } });
    }

    // Ensure the theme switcher picks the state change up; this somehow doesn't
    // properly work after the document has been mounted to the DOM.
    this.dispatch({ effects: configUpdateEffect.of(this.currentConfiguration()) });

    // Provide the cached databases to the state (can be overridden by the
    // caller afterwards by calling setCompletionDatabase)
    const cachedDatabases: Array<StateEffect<unknown>> = [
      snippetsUpdate.of(this.databaseCache.snippets),
      phraseCompletionsUpdate.of(this.databaseCache.phrases),
      quickTexUpdate.of(this.databaseCache.quickTex),
    ];
    this.dispatch({ effects: cachedDatabases });

    // The records can arrive before the text, and the new state has none of
    // those that the editor showed before.
    this.documentLoads = false;
    this.placeRecords();

    this._documentLoaded = true;
    this.emit("loaded");
  }

  /**
   * The place of the author in the text of the document, as a place in
   * `content`: each position goes through the changes from the present text to
   * `content`.
   */
  private placeIn(content: string): {
    scroll: StateEffect<unknown>;
    selection: EditorSelection;
    folds: Array<{ from: number; to: number }>;
  } {
    const { state } = this;
    const changes = boundedChangesBetween(state.doc.toString(), content);
    const scroll = (this.shown ? this.instance.scrollSnapshot() : this.hiddenScroll)?.map(changes);
    const folds: Array<{ from: number; to: number }> = [];
    (state.field(foldState, false) ?? Decoration.none)
      .map(changes)
      .between(0, content.length, (from, to) => {
        folds.push({ from, to });
      });
    return {
      scroll: scroll ?? EditorView.scrollIntoView(0),
      selection: state.selection.map(changes),
      folds,
    };
  }

  /**
   * This function allows to reload the full editor contents: after a setting
   * changed that requires extensions to be fully reloaded, and after another
   * program changed the file of the document.
   */
  async reload(): Promise<void> {
    await this.loadDocument();
  }

  /**
   * Closes the document: its last updates go to the document authority, and
   * the view can take another document. NOTE: After calling this, DO NO LONGER
   * USE THIS CLASS INSTANCE! Instantiate it anew!
   */
  close(): void {
    this.hide();
    this.closeConnections();
    this.closed = true;
    this.placeSender.end();
  }

  /**
   * Puts the label of the dialog into its target, unless the target is gone or
   * has a label by now.
   */
  async createReferenceLabel(
    request: CreateReferenceLabelRequest,
    { insertText }: CreateReferenceLabelIntent,
  ): Promise<ConfirmReferenceLabelOutcome> {
    // The author waits for the definitions of the text that the label goes into.
    const { languageDocument } = this;
    let answer: EditorReferences | undefined;
    while (answer === undefined && languageDocument !== null) {
      answer = await languageDocument.references();
      if (this.languageDocument !== languageDocument) {
        break;
      }
    }
    if (answer === undefined || this.languageDocument !== languageDocument) {
      return { status: "stale", reason: "target-vanished" };
    }
    showDocumentReferences(this, answer);
    const outcome = confirmReferenceLabelInsertion(this, request);
    if (outcome.status === "applied") {
      const { from, to, prefix, suffix } = outcome.insertion;
      this.dispatch({ changes: { from, to, insert: prefix + insertText + suffix } });
    }
    return outcome;
  }

  /** Keeps what the state shows of the workspace the answer of the language server. */
  private askLanguageServer(state: EditorState, languageDocument: LanguageDocument): void {
    if (state.field(wikilinkResolutionsField, false) !== undefined) {
      const wikilinks = new ServerAnswer(
        async () => await languageDocument.wikilinkTargets(),
        (resolutions) => {
          showWikilinkResolutions(this, resolutions);
        },
        "Could not resolve the wikilinks",
      );
      languageDocument.onLinksChanged = () => {
        wikilinks.ask();
      };
      this.serverAnswers.push(wikilinks);
    }
    if (state.field(documentReferencesField, false) !== undefined) {
      const references = new ServerAnswer(
        async () => await languageDocument.references(),
        (answer) => {
          showDocumentReferences(this, answer);
        },
        "Could not read the references of the document",
      );
      languageDocument.onReferencesChanged = () => {
        references.ask();
        this.dispatch({ effects: tableOfContents.outdated.of(null) });
      };
      this.serverAnswers.push(references);
    }
  }

  private closeConnections(): void {
    this.connection?.close();
    this.connection = null;
    for (const answer of this.serverAnswers) {
      answer.close();
    }
    this.serverAnswers = [];
    this.languageDocument?.close();
    this.languageDocument = null;
    this.tikzEdits?.close();
    this.tikzEdits = null;
  }

  /**
   * Marks the matches of the workspace search in the text.
   *
   * @param  pattern  The global expression of the search, or none for no marks
   */
  markWorkspaceSearch(pattern: RegExp | null): void {
    // A document that is still loading has no marks: its window gives them
    // when the text is there.
    const marked = this.state.field(workspaceSearchField, false);
    if (marked !== undefined && marked !== pattern) {
      this.dispatch({ effects: workspaceSearchEffect.of(pattern) });
    }
  }

  /**
   * Pastes the clipboard contents as plain text, regardless of any formatted
   * text present.
   */
  pasteAsPlainText(): void {
    pasteAsPlain(this.instance);
  }

  /**
   * Copies the current editor contents into the clipboard as HTML
   */
  copyAsHTML(): void {
    copyAsHTML(this.instance);
  }

  /**
   * Jumps to a specific line: the cursor lands at its start and the line is
   * scrolled to the centre. Nothing is selected — a jump from the outline
   * or a book chapter is a place to start typing, and a
   * selection there would be replaced by the first keystroke.
   *
   * @param  {number} line The line to pull into view
   */
  jtl(line: number): void {
    const { doc } = this.state;
    const { from } = doc.line(Math.max(1, Math.min(line, doc.lines)));
    this.dispatch({
      selection: { anchor: from },
      effects: EditorView.scrollIntoView(from, { y: "center" }),
      annotations: jumps.of(true),
    });
    this.focus();
  }

  /**
   * Restores the DocumentLocation of a Back or Forward step (issue #1 Phase 5):
   * the selection, the folds and the text at the top of the viewport.
   *
   * @param   {DocumentLocation}  location  The location to restore
   */
  restoreDocumentLocation(location: DocumentLocation): void {
    this.goToLocation(location);
    this.focus();
  }

  /** Puts the author at a location, in the view or behind another document. */
  private goToLocation(location: DocumentLocation): void {
    this.dispatch(selectLocation(this.state, location));
    const scroll = scrollToLocation(this.state, location);
    if (this.shown) {
      this.dispatch({ effects: scroll });
    } else {
      this.hiddenScroll = scroll;
    }
  }

  /**
   * Puts the caret at the given source range and marks it (issue #1
   * Phase 5): the landing step of a cross-file reference jump, targeting the
   * authored definition id token.
   *
   * @param   {SourceRange}  range  The range to go to
   */
  goToSourceRange(range: SourceRange): void {
    const docLength = this.state.doc.length;
    if (range.from < 0 || range.to > docLength || range.from > range.to) {
      return; // The document changed since the range was computed.
    }

    jumpTo(this, range);
    this.focus();
  }

  /**
   * Moves a section to another place in the outline.
   *
   * @param   {SectionMove}  move  The move, in the table that the outline showed
   */
  async moveSection(move: SectionMove): Promise<void> {
    const toc = await this.languageDocument?.tableOfContents();
    if (toc === undefined) {
      return;
    }
    const section = sameHeading(move.toc, move.section, toc);
    const landing = sameHeading(move.toc, move.landing, toc);
    if (section === -1 || landing === -1) {
      return; // The text lost the heading since the outline showed it.
    }
    moveSection(
      toc,
      toc[section].line,
      toc[landing]?.line ?? -1,
    )({
      state: this.state,
      dispatch: (transaction) => this.dispatch([transaction]),
    });
  }

  /**
   * Opens the find bar, or gives the keyboard to its field when it is open.
   */
  openSearchPanel() {
    openSearchPanel(this.instance);
  }

  /**
   * Replaces the part of the configuration that the window owns.
   *
   * @param   {EditorWindowConfiguration}  windowConfiguration  The window's configuration
   */
  setWindowConfiguration(windowConfiguration: EditorWindowConfiguration): void {
    this.applyConfiguration({ ...this.currentConfiguration(), ...windowConfiguration });
  }

  /**
   * Replaces the metadata of the document that the editor shows.
   *
   * @param   {EditorConfiguration['metadata']}  metadata  The document's metadata
   */
  setMetadata(metadata: EditorConfiguration["metadata"]): void {
    this.applyConfiguration({ ...this.currentConfiguration(), metadata });
  }

  /**
   * The configuration in force: the state's configField, or, before
   * loadDocument() has built the state, the configuration it will build from.
   * Commands that dispatch to the state directly change the configField, so
   * no other copy may be read once the state exists.
   */
  private currentConfiguration(): EditorConfiguration {
    const field = this.state.field(configField, false);
    return field === undefined ? this.pendingConfig : field;
  }

  /**
   * Applies a full configuration: to the state when it exists, otherwise to
   * the configuration that loadDocument() builds the state from.
   *
   * @param   {EditorConfiguration}  newConfig  The full new configuration
   */
  private applyConfiguration(newConfig: EditorConfiguration): void {
    this.onConfigUpdate(newConfig, this.currentConfiguration());
    const config = cloneEditorConfiguration(newConfig);
    if (this.state.field(configField, false) === undefined) {
      this.pendingConfig = config;
      return;
    }
    this.dispatch({ effects: configUpdateEffect.of(config) });
  }

  /**
   * Reconfigures the compartments that depend on the configuration.
   *
   * @param   {EditorConfiguration}  newConfig  The full new configuration
   * @param   {EditorConfiguration}  oldConfig  The configuration it replaces
   */
  private onConfigUpdate(newConfig: EditorConfiguration, oldConfig: EditorConfiguration): void {
    const inputModeChanged = newConfig.inputMode !== oldConfig.inputMode;
    const darkModeChanged = newConfig.darkMode !== oldConfig.darkMode;
    const editorModeChanged = newConfig.darkModeEditor !== oldConfig.darkModeEditor;
    const themeChanged = newConfig.theme !== oldConfig.theme;

    // Third: The input mode, if applicable
    if (inputModeChanged) {
      if (newConfig.inputMode === "emacs") {
        this.dispatch({
          effects: inputModeCompartment.reconfigure(emacsPlugin()),
        });
      } else if (newConfig.inputMode === "vim") {
        const vimFactory: unknown = vimPlugin;
        if (typeof vimFactory !== "function") {
          throw new TypeError("The Vim editor extension factory is unavailable.");
        }
        const createVimExtension = vimFactory as () => Extension;
        this.dispatch({
          effects: inputModeCompartment.reconfigure(createVimExtension()),
        });
      } else {
        this.dispatch({
          effects: inputModeCompartment.reconfigure([]),
        });
      }
    }

    // Fourth: Switch theme, if applicable
    if (darkModeChanged || editorModeChanged || themeChanged) {
      this.dispatch({
        effects: darkModeEffect.of({
          darkMode: useDarkModeEditor(newConfig.darkMode, newConfig.darkModeEditor),
          ...editorThemes[newConfig.theme],
        }),
      });
    }
  }

  /**
   * Returns an option with the given name as it is configured on the instance.
   *
   * @param   {string}  name  The name of the key to request
   *
   * @return  {any}           The value of the key
   */
  getOption(name: string) {
    const config = this.currentConfiguration();
    if (name in config) {
      return config[name as keyof EditorConfiguration];
    }
  }

  /**
   * Runs a named command on the underlying CodeMirror instance. The names are
   * the editor half of the typed shortcut names: the Insert and Format menus
   * send them, and so does the launcher through those menu items.
   *
   * @param   {EditorCommandName}  cmd  The command to run
   */
  runCommand(cmd: EditorCommandName): void {
    runEditorCommand(this.instance, cmd);
  }

  /**
   * Replaces the main selection with arbitrary text
   *
   * @param   {string}  text  The text to replace the selection with
   */
  replaceSelection(text: string): void {
    const transaction = this.state.replaceSelection(text);
    this.dispatch(transaction);
    this.focus();
  }

  /**
   * Insert a fenced div, `::: {#id}`,
   * or bracketed span, `[my text]{#id}`
   * around the main selection.
   *
   * @param   {string}  type        The type of div to insert
   * @param   {string}  identifier  Identifier attribute. Spaces are replaced with a hyphen `-`
   * @param   {string}  classes     Class attributes. Words are prepended with `.`
   * @param   {string}  attributes  Key=Value attributes.
   */
  insertPandocDivOrSpan(type: "div" | "span", attributes: string): void {
    applyPandocDivOrSpan(this.instance, type, parsePandocAttributes(attributes));
  }

  /**
   * Inserts a table with empty cells, with the caret in the first one.
   *
   * @param   {number}  rows  The number of rows
   * @param   {number}  cols  The number of columns
   */
  insertTable(rows: number, cols: number): void {
    insertEmptyTable(this.instance, rows, cols);
  }

  /**
   * Issues a focus command to the underlying instance
   */
  focus(): void {
    if (this.shown) {
      this.instance.focus();
    }
  }

  /**
   * Whether the underlying Codemirror instance is currently focused
   *
   * @return  {boolean} The focus status
   */
  hasFocus(): boolean {
    return this.shown && this.instance.hasFocus;
  }

  /**
   * Whether any element (including the editor, but also any widgets or other
   * elements inside the entire editor DOM element) has currently focus.
   *
   * @return  {boolean} The focus status
   */
  hasFocusWithin(): boolean {
    return this.shown && this.instance.dom.contains(document.activeElement);
  }

  /* Sets the project info field of the editor state to the provided value.
   *
   * @param   {ProjectInfo|null}  info  The data
   */
  set projectInfo(info: ProjectInfo | null) {
    if (!_.isEqual(info, this.projectInfo)) {
      this.dispatch({ effects: projectInfoUpdateEffect.of(info) });
    }
  }

  get projectInfo(): ProjectInfo | null {
    // Only the Markdown extension set carries the field; another editor has
    // no project.
    const info = this.state.field(projectInfoField, false);
    return info === undefined ? null : info;
  }

  /**
   * Sets an autocomplete database of given type to a new value. A database
   * that equals the one the editor has causes no transaction.
   *
   * @param   {String}  type      The type of the database
   * @param   {Object}  database  The show-hint-addon compatible database
   */
  setCompletionDatabase(type: "snippets", database: UserSnippet[]): void;
  setCompletionDatabase(type: "phrases", database: PhraseDictionaryEntry[]): void;
  setCompletionDatabase(type: string, database: unknown): void {
    if (!Array.isArray(database)) {
      throw new TypeError(`Completion database for ${type} must be an array.`);
    }

    switch (type) {
      case "snippets":
        if (_.isEqual(database, this.databaseCache.snippets)) return;
        this.databaseCache.snippets = database as UserSnippet[];
        this.dispatch({
          effects: snippetsUpdate.of(this.databaseCache.snippets),
        });
        break;
      case "phrases":
        if (_.isEqual(database, this.databaseCache.phrases)) return;
        this.databaseCache.phrases = database as PhraseDictionaryEntry[];
        this.dispatch({
          effects: phraseCompletionsUpdate.of(this.databaseCache.phrases),
        });
        break;
    }
  }

  setQuickTexCatalogue(catalogue: QuickTexCatalogue): void {
    if (catalogue === this.databaseCache.quickTex) return;
    this.databaseCache.quickTex = catalogue;
    this.dispatch({ effects: quickTexUpdate.of(catalogue) });
  }

  /**
   * Draws the citations again when the citation database changed after the
   * editor drew them.
   */
  syncCitationData(): void {
    syncCitationData(this);
  }

  /** Shows a review that the main process sent, over the text of this editor. */
  startReviewDiffSession(session: ReviewDiffSession): void {
    if (session.documentPath !== this.representedDocument) {
      return;
    }

    // A frozen review's anchors index the text it was made in, not this
    // buffer. Its recovery actions live in the annotations panel.
    if (session.frozen) {
      this.clearReviewDiffSession();
      return;
    }

    // A different review replaces the shown one at once, also when its text
    // is not here yet. The same review keeps its chunks on screen until then.
    if (this.reviewDiffSession !== null && this.reviewDiffSession.id !== session.id) {
      this.clearReviewDiffSession();
    }
    this.reviewDiffSession = session;
    this.placeRecords();
  }

  /**
   * Draws the review and the annotations at their places in the text of this
   * editor. Their positions are in the version of the document that they
   * name, so each one goes through the changes since that version. While the
   * editor has not got that version, the records wait for the update that
   * brings it.
   */
  private placeRecords(): void {
    const { annotations, reviewDiffSession: review } = this;
    if (this.documentLoads) {
      return; // The end of the load places the records.
    }
    const placed = this.state.field(placedRecordsField);

    this.recordsWait = false;
    if (annotations !== null && placed.annotations !== annotations) {
      const changes = this.changesSince(annotations.documentVersion);
      if (changes !== undefined) {
        this.dispatch({
          effects: [
            recordsPlacedEffect.of({ annotations }),
            setAnnotationSessionEffect.of({
              ...annotations,
              items: annotations.items.map((item) =>
                changes.reduce((moved, change) => {
                  const { anchor, changed } = mapAnnotationThroughChanges(moved.anchor, change);
                  return changed ? { ...moved, anchor } : moved;
                }, item),
              ),
            }),
          ],
        });
      }
    }
    if (review !== null && placed.review !== review) {
      const changes = this.changesSince(review.documentVersion);
      if (changes !== undefined) {
        this.placeReview(review, changes);
      }
    }
  }

  /** The changes since a version of the document. Without them the records wait. */
  private changesSince(
    documentVersion: number | null | undefined,
  ): readonly ChangeDesc[] | undefined {
    // The empty set has no version, because it has no position.
    if (documentVersion === undefined) {
      return [];
    }
    const changes =
      documentVersion === null ? undefined : changesSinceVersion(this.state, documentVersion);
    this.recordsWait ||= changes === undefined;
    return changes;
  }

  private placeReview(review: ReviewDiffSession, changes: readonly ChangeDesc[]): void {
    const steps = changes.map((change) => ({ change, edits: editsOf(change) }));
    const suggestions = review.suggestions.flatMap((suggestion) => {
      let moved = suggestion;
      for (const { change, edits } of steps) {
        const { destroyed, anchors, seam } = mapSuggestionThroughChanges(moved, change, edits);
        if (destroyed) {
          return [];
        }
        moved = { ...moved, anchors, seam };
      }
      return [moved];
    });
    // The review-diff-active styling scope rides in the extension itself
    // (an editorAttributes facet), so installing the compartment is what
    // styles the pane: nothing here to keep in sync. A later broadcast of
    // the same review is an effect on the installed field: each chunk that
    // the broadcast does not change keeps its decorations and its control,
    // so a broadcast costs work for the chunks that it changed (#57).
    const isInstalled = getReviewChunksState(this.state) !== undefined;
    this.dispatch({
      effects: [
        recordsPlacedEffect.of({ review }),
        isInstalled
          ? reviewChunksBroadcast.of(suggestions)
          : this.reviewDiffCompartment.reconfigure(reviewChunksExtension({ suggestions })),
      ],
    });
  }

  clearReviewDiffSession(sessionId?: string): void {
    if (
      this.reviewDiffSession === null ||
      (sessionId !== undefined && this.reviewDiffSession.id !== sessionId)
    ) {
      return;
    }
    this.reviewDiffSession = null;
    if (getReviewChunksState(this.state) !== undefined) {
      this.dispatch({
        effects: [
          recordsPlacedEffect.of({ review: undefined }),
          this.reviewDiffCompartment.reconfigure([]),
        ],
      });
    }
  }

  /**
   * Replaces the visible annotation set with the given broadcast. Always
   * present: an annotation-only document reports an empty set. A set that
   * names no version of the document has no position in it.
   */
  setAnnotations(annotations: AnnotationSet & Partial<PlacedAnnotationSet>): void {
    this.annotations = annotations;
    this.placeRecords();
  }

  /** Gives one annotation's marker and highlight the stronger "active" treatment; `null` clears it. */
  setActiveAnnotation(annotationId: string | null): void {
    this.dispatch({ effects: setActiveAnnotationEffect.of(annotationId) });
  }

  /** Shows the transient drafting treatment over a range the creation composer is drafting. */
  setAnnotationDraft(range: { from: number; to: number }): void {
    this.dispatch({ effects: setAnnotationDraftEffect.of(range) });
  }

  /** Clears the drafting treatment — the composer saved or was cancelled. */
  clearAnnotationDraft(): void {
    this.dispatch({ effects: clearAnnotationDraftEffect.of(null) });
  }

  /** Toggles whether resolved annotations render at all. */
  setShowResolvedAnnotations(show: boolean): void {
    this.dispatch({ effects: showResolvedAnnotationsEffect.of(show) });
  }

  /* * * * * * * * * * * *
   * GETTERS AND SETTERS *
   * * * * * * * * * * * */

  /**
   * The table of contents that the language server gave last. The editor emits
   * `outline` when it gets a new one.
   *
   * @return {Array} An array containing objects with all headings
   */
  get tableOfContents(): ToCEntry[] | undefined {
    const { state } = this;
    return state.field(tableOfContents.field, false)?.map((entry) => ({
      ...entry,
      texDefinitions: texCommandsAt(state, Math.min(entry.pos, state.doc.length)).usedBy(
        entry.text,
      ),
    }));
  }

  /**
   * Returns info about the editor instance
   *
   * @return  {Object}  An object containing, e.g., words, chars, selections.
   */
  get documentInfo(): DocumentInfo {
    // First, we need the main selection's main offset in the document and
    // compute the correct line number for that offset, in order to arrive at
    // a cursor position.
    const mainOffset = this.state.selection.main.head;
    const line = this.state.doc.lineAt(mainOffset);
    const project = this.state.field(projectInfoField, false);
    const counts = this.state.field(textStatistics.field, false);
    return {
      words: counts?.words,
      chars: counts?.chars,
      cursor: { line: line.number, ch: mainOffset - line.from + 1 }, // Chars are still zero-based
      offset: mainOffset,
      readabilityMode: this.readabilityMode,
      diagnostics: diagnosticCounts(this.state),
      languageTool: this.languageToolStatus,
      project: project === null || project === undefined ? undefined : project,
      selections: this.state.selection.ranges
        // Remove cursor-only positions
        .filter((sel) => !sel.empty)
        // Then map to user readable ranges
        .map((sel) => {
          // Analogous to how we determine the cursor position we do it here for
          // each selection present.
          const anchorLine = this.state.doc.lineAt(sel.anchor);
          const headLine = this.state.doc.lineAt(sel.head);
          return {
            anchor: {
              line: anchorLine.number,
              ch: sel.from - anchorLine.from + 1,
            },
            head: { line: headLine.number, ch: sel.to - headLine.from + 1 },
          };
        }),
    };
  }

  /**
   * Whether the editor is currently in typewriter
   *
   * @return  {Boolean}  True if typewriter mode is active
   */
  get hasTypewriterMode(): boolean {
    return this.currentConfiguration().typewriterMode;
  }

  /**
   * Activates or deactivates typewriter mode
   *
   * @param   {Boolean}  shouldBeTypewriter  True or False
   */
  set hasTypewriterMode(shouldBeTypewriter: boolean) {
    this.applyConfiguration({ ...this.currentConfiguration(), typewriterMode: shouldBeTypewriter });
  }

  /**
   * Determines whether the editor is in distraction free mode
   *
   * @return  {boolean}  True or false
   */
  get distractionFree(): boolean {
    return this.currentConfiguration().distractionFree;
  }

  /**
   * Sets the editor into or out of distraction free
   *
   * @param   {boolean}  shouldBeFullscreen  Whether the editor should be in distraction free
   */
  set distractionFree(shouldBeFullscreen: boolean) {
    this.applyConfiguration({
      ...this.currentConfiguration(),
      distractionFree: shouldBeFullscreen,
    });
  }

  /**
   * Returns whether or not the readability mode is currently active
   *
   * @return  {boolean}  True if the readability mode is active
   */
  get readabilityMode(): boolean {
    return this.currentConfiguration().readabilityMode;
  }

  /**
   * Sets the readability mode
   *
   * @param   {boolean}  shouldBeReadability  Whether or not the mode should be active
   */
  set readabilityMode(shouldBeReadability: boolean) {
    this.applyConfiguration({
      ...this.currentConfiguration(),
      readabilityMode: shouldBeReadability,
    });
  }

  /** What the LanguageTool linter is doing right now, from its state field. */
  get languageToolStatus(): LanguageToolStatus {
    const state = this.state;
    const ltState = state.field(languageToolState, false);
    if (!this.currentConfiguration().lintLanguageTool || ltState === undefined) {
      return { state: "off" };
    }
    if (ltState.running) {
      return { state: "running" };
    }
    if (ltState.lastError !== undefined) {
      return { state: "error", message: ltState.lastError };
    }
    const checked = ltState.overrideLanguage ?? ltState.lastLanguage;
    return {
      state: "idle",
      language: checked === "auto" ? ltState.lastDetectedLanguage : checked,
      overrideLanguage: checked,
      supportedLanguages: ltState.supportedLanguages,
    };
  }

  /**
   * Overrides the language LanguageTool checks the document in ('auto' to
   * detect it) and lints again.
   *
   * @param   {string}  language  A language code, or 'auto'
   */
  setLanguageToolLanguage(language: string): void {
    this.dispatch({ effects: updateLTState.of({ overrideLanguage: language }) });
    if (this.shown) {
      lintNow(this.instance);
    }
  }

  /**
   * Returns the current contents of the editor
   *
   * @return  {String}  The editor contents
   */
  get value(): string {
    return [...this.state.doc.iterLines()].join("\n");
  }

  /** Whether the editor holds its document (the event `loaded` was sent). */
  get documentLoaded(): boolean {
    return this._documentLoaded;
  }

  /**
   * Formats the current document with the injected formatter (issue #26),
   * applying the result as a single undo step that keeps the caret and what
   * the author types meanwhile at their place in the text. A typed failure
   * leaves the buffer untouched and is returned to the caller — the
   * renderer surfaces it. The formatter is injected so this class (part of the
   * shared editor core) shows no message of its own.
   *
   * @param   {MarkdownFormatter}      formatter  The formatter to run.
   *
   * @return  {Promise<FormatResult>}             The typed format result.
   */
  async runFormatter(formatter: MarkdownFormatter): Promise<FormatResult> {
    return formatDocument(this.instance, formatter, this.languageDocument);
  }

  /**
   * Retrieves the document represented by this editor instance.
   *
   * @return  {string}  the absolute path to the document.
   */
  get documentPath(): string {
    return this.representedDocument;
  }
}
