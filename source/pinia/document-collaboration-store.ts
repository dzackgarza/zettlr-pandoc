/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        useDocumentCollaborationStore
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The renderer's one cache of DocumentCollaborationSession
 *                  snapshots, keyed by document path. Every pane and the
 *                  annotations panel read a document's collaboration state
 *                  from here — never from a per-pane IPC pull, and never
 *                  from the sidecar. A document's session enters the cache
 *                  exactly once, through whichever caller asks for it
 *                  first (ensureSession), and every subsequent change
 *                  reaches every caller through the same
 *                  DP_EVENTS.DOCUMENT_COLLABORATION broadcast this store is
 *                  the sole listener for. The answer to a read never
 *                  replaces the session of a broadcast that arrived after
 *                  the store sent that read.
 *
 *                  The workspace panel also asks this store for one merged
 *                  projection spanning loaded workspace paths, including
 *                  detached sidecars supplied by DocumentManager.
 *
 *                  A session has no text and does not arrive again when the
 *                  author types. For a document that this window shows, the
 *                  current places of its annotations and its suggestions are
 *                  those that its editor holds (plugins/shown-documents.ts);
 *                  for each other document they are those of the session.
 *                  selectedAnnotationId names the annotation whose thread
 *                  is open in the editor; showResolved decides whether
 *                  resolved annotations render there. Mutation actions never
 *                  write cached sessions directly — provider state returns
 *                  through the collaboration broadcast or an explicit
 *                  workspace refresh.
 *
 *                  Both halves of the session are mutated from here, and
 *                  both go over the provider's typed operation channels:
 *                  the annotation calls on 'documents:*-annotation', the
 *                  review calls on 'documents:*-review-*'. The editor's
 *                  inline controls and the workspace panel are the
 *                  callers. The payload and the
 *                  response of each are the main-process handler's own
 *                  signature, so a wrong field here is a compile error
 *                  rather than a runtime refusal.
 *
 * END HEADER
 */

import {
  isShownInWindow,
  onShownDocumentChange,
  shownAnnotations,
  shownSuggestions,
  shownVersion,
} from "@common/modules/markdown-editor/plugins/shown-documents";
import { annotationLines, annotationRange } from "@common/util/annotation-place";
import { reportError } from "@common/util/error-reporting";
import type {
  DocumentCollaborationSession,
  UnreadableCollaborationFile,
  WorkspaceCollaborationListing,
} from "@dts/common/document-collaboration";
import { DP_EVENTS } from "@dts/common/documents";
import type { SourceRange } from "@dzack/pandoc-editor/references/types";
import type {
  AnnotationMessage,
  TextAnnotation,
} from "@dzack/pandoc-editor/types/annotation-domain";
import { defineStore } from "pinia";
import type {
  AnnotationLifecycleIpcInput,
  BulkAnnotationIpcInput,
  ReattachAnnotationIpcInput,
} from "source/app/service-providers/documents";
import type {
  AnnotationFailure,
  ReviewFailure,
  ReviewMutationPrecondition,
} from "source/app/service-providers/documents/document-collaboration-application-service";
import type {
  AcceptAllChunksResponse,
  AddReviewCommentResponse,
  ChunkCommentResponse,
  ChunkDecisionResponse,
  ClearReviewResponse,
  DiscardReviewResponse,
  ReapplyReviewResponse,
} from "source/app/service-providers/documents/review-transitions";
import {
  type AnnotationCardView,
  buildAnnotationCards,
  buildSuggestionNavigatorRows,
  type SuggestionNavigatorView,
  suggestionRange,
  unresolvedCollaborationCount,
} from "source/win-main/sidebar/annotations/annotation-panel-model";
import _ from "underscore";
import { computed, markRaw, reactive, ref, shallowReactive } from "vue";

const ipcRenderer = window.ipc;

/**
 * The outcome of one document of a workspace-wide bulk action: the answer of
 * the main process, or the rejection of its request.
 */
export type WorkspaceBulkOutcome<Result> =
  { path: string; result: Result } | { path: string; rejection: Error };

/** The rows that a view derives from a session, with the revision that they show. */
interface Derived<Item> {
  revision: number | undefined;
  items: Item[];
}

/** The range that the author chose for an annotation, in the text of an editor. */
export type AnnotationPlacement = Pick<ReattachAnnotationIpcInput, "from" | "to" | "edits">;

/** The time without a change after which the lists show what the editors hold. */
const SHOWN_CHANGE_DELAY = 250;

export const useDocumentCollaborationStore = defineStore("document-collaboration", () => {
  // A session is a snapshot of the main process: the store replaces it and
  // never changes it in place. The map is therefore shallow, and a reader
  // follows the entry of its document only. A deep reactive map makes a
  // proxy of each annotation that a view reads, and a change of one session
  // is then work for the readers of each session (#126).
  const sessionsByDocumentPath = shallowReactive<Record<string, DocumentCollaborationSession>>({});
  // The number of times that the editors of this window changed the text or
  // the records of a document. A reader of the places of the records follows
  // the entry of its document.
  const shownRevisions = shallowReactive<Record<string, number>>({});
  // What the views derive from one session and one revision of its document,
  // built at the first request for it. The key is the session object: a new
  // session of a document has no value here, and the value of a session goes
  // away with the session.
  const cardsBySession = new WeakMap<DocumentCollaborationSession, Derived<AnnotationCardView>>();
  const suggestionRowsBySession = new WeakMap<
    DocumentCollaborationSession,
    Derived<SuggestionNavigatorView>
  >();
  const selectedAnnotationId = ref<string | null>(null);
  const showResolved = ref(false);
  /**
   * The text that the author typed and did not send yet: the replies by the
   * id of their annotation, the review comments by the path of their
   * document. A pane shows one document at a time, so the fields that hold
   * this text go away with a change of the tab and come back with it.
   */
  const replyDrafts = reactive<Record<string, string>>({});
  const reviewCommentDrafts = reactive<Record<string, string>>({});
  const workspaceDocumentPaths = ref<string[]>([]);
  /** The files of collaboration state that the application could not read. */
  const unreadableFiles = ref<UnreadableCollaborationFile[]>([]);
  /** The files of collaboration state whose document has no file. */
  const ownerlessState = ref<string[]>([]);
  /**
   * The closed documents whose working text is in no file: text that the
   * author accepted from a review and did not save.
   */
  const unsavedDocuments = ref<ReadonlySet<string>>(new Set());
  const workspacePathSet = new Set<string>();
  let workspaceRefreshGeneration = 0;

  const workspaceSessions = computed(() =>
    workspaceDocumentPaths.value
      .map((path) => sessionsByDocumentPath[path])
      .filter((session): session is DocumentCollaborationSession => session !== undefined),
  );

  const workspaceUnresolvedCount = computed(() =>
    workspaceSessions.value.reduce(
      (total, session) => total + unresolvedCollaborationCount(session),
      0,
    ),
  );

  /**
   * Makes a session the session of its document. The annotation set that
   * the store has stays the same object when the new set is equal to it:
   * each editor of the document draws its annotations again for a new set,
   * and a change of the review sends an equal one.
   */
  function setSession(documentPath: string, session: DocumentCollaborationSession): void {
    const shown = sessionsByDocumentPath[documentPath];
    sessionsByDocumentPath[documentPath] = markRaw(
      shown !== undefined && _.isEqual(shown.annotations, session.annotations)
        ? { ...session, annotations: shown.annotations }
        : session,
    );
  }

  function dropSession(documentPath: string): void {
    delete sessionsByDocumentPath[documentPath];
  }

  // The main process sends a session on two channels: the broadcast of a
  // change and the answer to a read. A read is not instant in the main
  // process (the workspace read takes the live sessions and then lists the
  // sidecars on disk), so its answer can arrive after the broadcast of a
  // later change. Each source has a time on one count: a read has the time
  // at which the store sent it, a broadcast the time at which it arrived.
  // The newest source of a path owns the cache entry of that path. A
  // broadcast that arrives while a read is open is thus kept: the read saw
  // that change or an older state, and each later change of the records of an
  // open document has a broadcast of its own.
  let sourceClock = 0;
  const newestSourceByPath = new Map<string, number>();

  /** Gives a path to a source, unless a newer source has it. */
  function ownsPath(documentPath: string, sourceTime: number): boolean {
    const newestSource = newestSourceByPath.get(documentPath);
    if (newestSource !== undefined && newestSource > sourceTime) {
      return false;
    }
    newestSourceByPath.set(documentPath, sourceTime);
    return true;
  }

  // Fetches in flight, keyed by path. Two panes mounting on the same
  // document in the same tick must not turn into two IPC reads: the second
  // caller joins the first caller's promise instead of starting its own.
  const pendingFetches = new Map<string, Promise<void>>();

  ipcRenderer.on("documents-update", (_event, payload) => {
    const { event, context } = payload;
    if (event === DP_EVENTS.DOCUMENT_COLLABORATION && context.filePath !== undefined) {
      if (context.collaborationSession !== undefined) {
        newestSourceByPath.set(context.filePath, ++sourceClock);
        setSession(context.filePath, context.collaborationSession);
      }
    } else if (event === DP_EVENTS.CLOSE_FILE && context.filePath !== undefined) {
      // Workspace panel state outlives editor panes. The snapshot of a
      // workspace document stays until the read of its state after the close
      // replaces it.
      if (workspacePathSet.has(context.filePath)) {
        followShownDocument(context.filePath);
      } else {
        dropSession(context.filePath);
      }
      pendingFetches.delete(context.filePath);
    }
  });

  const changedDocuments = new Set<string>();
  const applyShownChanges = _.debounce(() => {
    for (const documentPath of changedDocuments) {
      if (isShownInWindow(documentPath)) {
        shownRevisions[documentPath] = (shownRevisions[documentPath] ?? 0) + 1;
      } else if (documentPath in sessionsByDocumentPath) {
        // The session is older than the edits of the editor that is gone.
        refreshSession(documentPath).catch((err: Error) =>
          reportError(
            `[documentCollaborationStore] Could not read the collaboration session of ${documentPath}`,
            err,
          ),
        );
      }
    }
    changedDocuments.clear();
  }, SHOWN_CHANGE_DELAY);

  /** Brings the lists up to date with the editors of this window. */
  function followShownDocument(documentPath: string): void {
    changedDocuments.add(documentPath);
    applyShownChanges();
  }
  onShownDocumentChange(followShownDocument);

  /**
   * Hydrate the cache for one document path. The first caller for a path —
   * a pane on mount, or the panel — performs the one IPC read; every other
   * caller for that same path, concurrent or later, reuses the cached
   * session or the fetch already in flight. Every change after hydration
   * reaches the cache through the broadcast handler above, never through a
   * second call here.
   */
  async function ensureSession(documentPath: string): Promise<void> {
    if (documentPath in sessionsByDocumentPath) {
      return;
    }
    const inFlight = pendingFetches.get(documentPath);
    if (inFlight !== undefined) {
      return await inFlight;
    }
    const sentAt = ++sourceClock;
    const fetch = ipcRenderer
      .invoke("documents-provider", {
        command: "get-collaboration-session",
        payload: { path: documentPath },
      })
      .then((session: DocumentCollaborationSession | undefined) => {
        if (session !== undefined && ownsPath(documentPath, sentAt)) {
          setSession(documentPath, session);
        }
      })
      .catch((err: unknown) => {
        reportError(
          `[documentCollaborationStore] Could not fetch the collaboration session for ${documentPath}`,
          err,
        );
      })
      .finally(() => {
        pendingFetches.delete(documentPath);
      });
    pendingFetches.set(documentPath, fetch);
    return await fetch;
  }

  /**
   * Re-read one collaboration session even when it is already cached. This is
   * the recovery path for an optimistic review fence: a decision may race an
   * owner edit or another review mutation, but the renderer has no separate
   * "reload review" operation. The authoritative session read is that reload.
   */
  async function refreshSession(documentPath: string): Promise<void> {
    const sentAt = ++sourceClock;
    let session = (await ipcRenderer.invoke("documents-provider", {
      command: "get-collaboration-session",
      payload: { path: documentPath },
    })) as DocumentCollaborationSession | undefined;
    if (session === undefined) {
      const detached = (await ipcRenderer.invoke("documents-provider", {
        command: "get-workspace-collaboration-sessions",
        payload: { paths: [documentPath] },
      })) as WorkspaceCollaborationListing;
      session = detached.sessions.find((candidate) => candidate.documentPath === documentPath);
      if (!ownsPath(documentPath, sentAt)) {
        return;
      }
      markUnsaved(documentPath, detached.unsaved.includes(documentPath));
    } else {
      if (!ownsPath(documentPath, sentAt)) {
        return;
      }
      markUnsaved(documentPath, false);
    }
    if (session === undefined) {
      dropSession(documentPath);
      return;
    }
    setSession(documentPath, session);
  }

  /** Records whether the closed document at `documentPath` holds text that is in no file. */
  function markUnsaved(documentPath: string, unsaved: boolean): void {
    if (unsavedDocuments.value.has(documentPath) === unsaved) {
      return;
    }
    const next = new Set(unsavedDocuments.value);
    if (unsaved) {
      next.add(documentPath);
    } else {
      next.delete(documentPath);
    }
    unsavedDocuments.value = next;
  }

  function isStaleReviewFailure(result: ReviewFailure): boolean {
    return result.code === "REVISION_MISMATCH" || result.code === "REVIEW_GENERATION_MISMATCH";
  }

  function isStaleAnnotationFailure(result: AnnotationFailure): boolean {
    return result.code === "ANNOTATION_GENERATION_MISMATCH" || result.code === "REVISION_MISMATCH";
  }

  /** The one shape a bulk annotation success has no field of. */
  function isRefusal(result: unknown): result is AnnotationFailure {
    return (
      typeof result === "object" && result !== null && (result as { ok?: unknown }).ok === false
    );
  }

  /**
   * Optimistic annotation mutations recover internally from one stale
   * snapshot: re-read the provider-owned session, rebuild the fence, and
   * retry once. An edit that moves an annotation makes the snapshot stale and
   * sends no new one, so this is the ordinary path after the author typed. A
   * second refusal is a real concurrent conflict and is returned to the UI.
   * The twin of withFreshReviewRetry below.
   */
  async function withFreshAnnotationRetry<Response>(
    documentPath: string,
    attempt: () => Promise<Response | AnnotationFailure>,
  ): Promise<Response | AnnotationFailure> {
    const first = await attempt();
    if (!isRefusal(first) || !isStaleAnnotationFailure(first)) {
      return first;
    }
    await refreshSession(documentPath);
    return await attempt();
  }

  /**
   * Optimistic review mutations recover internally from one stale snapshot:
   * re-read the provider-owned session, rebuild the fence, and retry once.
   * A second refusal is a real concurrent conflict and is returned to the UI.
   */
  async function withFreshReviewRetry<Response extends { ok: true }>(
    documentPath: string,
    attempt: () => Promise<Response | ReviewFailure>,
  ): Promise<Response | ReviewFailure> {
    const first = await attempt();
    if (first.ok || !isStaleReviewFailure(first)) {
      return first;
    }
    await refreshSession(documentPath);
    return await attempt();
  }

  /**
   * Replace the panel's workspace projection with the provider's merged live
   * + detached collaboration sessions for these file paths.
   */
  async function refreshWorkspaceSessions(paths: readonly string[]): Promise<void> {
    const refreshGeneration = ++workspaceRefreshGeneration;
    const sentAt = ++sourceClock;
    const uniquePaths = [...new Set(paths)];
    workspaceDocumentPaths.value = uniquePaths;
    workspacePathSet.clear();
    for (const path of uniquePaths) {
      workspacePathSet.add(path);
    }

    const { sessions, unreadable, ownerless, unsaved } = (await ipcRenderer.invoke(
      "documents-provider",
      {
        command: "get-workspace-collaboration-sessions",
        payload: { paths: uniquePaths },
      },
    )) as WorkspaceCollaborationListing;
    if (refreshGeneration !== workspaceRefreshGeneration) {
      return;
    }
    if (!_.isEqual(unreadableFiles.value, unreadable)) {
      unreadableFiles.value = unreadable;
    }
    if (!_.isEqual(ownerlessState.value, ownerless)) {
      ownerlessState.value = ownerless;
    }
    if (!_.isEqual(unsavedDocuments.value, new Set(unsaved))) {
      unsavedDocuments.value = new Set(unsaved);
    }
    const returned = new Set(sessions.map((session) => session.documentPath));

    for (const path of uniquePaths) {
      if (!returned.has(path) && ownsPath(path, sentAt)) {
        dropSession(path);
      }
    }
    for (const session of sessions) {
      if (!ownsPath(session.documentPath, sentAt)) {
        continue;
      }
      // An equal session stays the same object: each editor of the document
      // watches it, and a new object is a change to each of them.
      if (_.isEqual(sessionsByDocumentPath[session.documentPath], session)) {
        continue;
      }
      setSession(session.documentPath, session);
    }
  }

  /**
   * Move a file of collaboration state that could not be read out of the way
   * of its document, then read the workspace again. Answers where the file is.
   */
  async function setAsideCollaborationFile(file: string): Promise<string> {
    const aside = (await ipcRenderer.invoke("documents-provider", {
      command: "set-aside-collaboration-file",
      payload: { file },
    })) as string;
    await refreshWorkspaceSessions(workspaceDocumentPaths.value);
    return aside;
  }

  /**
   * Take the stored state away from a path where no document is, so that a
   * new document there starts without it, then read the workspace again.
   */
  async function setAsideCollaborationState(documentPath: string): Promise<void> {
    await ipcRenderer.invoke("documents-provider", {
      command: "set-aside-collaboration-state",
      payload: { documentPath },
    });
    await refreshWorkspaceSessions(workspaceDocumentPaths.value);
  }

  function getSession(documentPath: string): DocumentCollaborationSession | undefined {
    return sessionsByDocumentPath[documentPath];
  }

  /** The annotation cards of a document: one array for one session and revision. */
  function getCards(documentPath: string): AnnotationCardView[] {
    const session = sessionsByDocumentPath[documentPath];
    if (session === undefined) {
      return [];
    }
    return derivedOf(cardsBySession, session, () => {
      const shown = shownAnnotations(documentPath, session.annotations);
      if (shown === undefined) {
        const { items, lines } = session.annotations;
        return buildAnnotationCards(items, ({ annotationId }) => lines[annotationId]);
      }
      const { doc } = shown;
      return buildAnnotationCards(shown.items, (annotation) => annotationLines(doc, annotation));
    });
  }

  /** What `derive` made of a session at the current revision of its document. */
  function derivedOf<Item>(
    derivedBySession: WeakMap<DocumentCollaborationSession, Derived<Item>>,
    session: DocumentCollaborationSession,
    derive: () => Item[],
  ): Item[] {
    const revision = shownRevisions[session.documentPath];
    const built = derivedBySession.get(session);
    if (built !== undefined && built.revision === revision) {
      return built.items;
    }
    const items = derive();
    derivedBySession.set(session, { revision, items });
    return items;
  }

  /** The review rows of a document in the Annotations view: one array for one session and revision. */
  function getSuggestionRows(documentPath: string): SuggestionNavigatorView[] {
    const session = sessionsByDocumentPath[documentPath];
    if (session?.review === undefined) {
      return [];
    }
    const { review } = session;
    return derivedOf(suggestionRowsBySession, session, () => {
      const shown = shownSuggestions(documentPath, review);
      return shown === undefined
        ? buildSuggestionNavigatorRows(
            review.suggestions,
            ({ suggestionId }) => review.contextLines[suggestionId],
          )
        : buildSuggestionNavigatorRows(
            shown.items,
            (suggestion) => shown.doc.lineAt(suggestionRange(suggestion).from).text,
          );
    });
  }

  /**
   * The session of a document whose places are those of its current text. An
   * open document that this window does not show can have edits since its
   * session, so its session is read again.
   */
  async function placedSession(
    documentPath: string,
  ): Promise<DocumentCollaborationSession | undefined> {
    const session = sessionsByDocumentPath[documentPath];
    if (
      session !== undefined &&
      session.documentVersion !== null &&
      !isShownInWindow(documentPath)
    ) {
      await refreshSession(documentPath);
    }
    return sessionsByDocumentPath[documentPath];
  }

  /** The current range of an annotation. Undefined when it has none. */
  async function locateAnnotation(
    documentPath: string,
    annotationId: string,
  ): Promise<SourceRange | undefined> {
    const session = await placedSession(documentPath);
    if (session === undefined) {
      return undefined;
    }
    const { annotations } = session;
    const annotation = (shownAnnotations(documentPath, annotations) ?? annotations).items.find(
      (item) => item.annotationId === annotationId,
    );
    return annotation === undefined ? undefined : annotationRange(annotation);
  }

  /**
   * The current range of a suggestion. Undefined for one of a frozen review,
   * whose anchors index text that the file no longer holds.
   */
  async function locateSuggestion(
    documentPath: string,
    suggestionId: string,
  ): Promise<SourceRange | undefined> {
    const review = (await placedSession(documentPath))?.review;
    if (review === undefined || review.frozen) {
      return undefined;
    }
    const suggestion = (shownSuggestions(documentPath, review)?.items ?? review.suggestions).find(
      (item) => item.suggestionId === suggestionId,
    );
    return suggestion === undefined ? undefined : suggestionRange(suggestion);
  }

  /** Mark one annotation active in editor locator rendering, or clear it. */
  function selectAnnotation(annotationId: string | null): void {
    selectedAnnotationId.value = annotationId;
  }

  function toggleShowResolved(value?: boolean): void {
    showResolved.value = value ?? !showResolved.value;
  }

  /**
   * The fence an annotation mutation carries: which document, which
   * annotation, and the generation of the snapshot the thread rendered that
   * annotation from. Every one of the five calls below names it, and two of
   * them add a field of their own. No call names an actor: the handlers
   * hardcode 'owner' and their input types declare no such field, so the
   * renderer cannot claim to be anyone else.
   *
   * A mutation with no cached session has no snapshot to name, so this
   * throws instead of inventing a generation: a thread renders only from a
   * cached session.
   */
  function annotationFence(
    documentPath: string,
    annotationId: string,
  ): AnnotationLifecycleIpcInput {
    const session = sessionsByDocumentPath[documentPath];
    if (session === undefined) {
      throw new Error(`No collaboration session is cached for ${documentPath}`);
    }
    return {
      path: documentPath,
      annotationId,
      expectedAnnotationGeneration: session.annotations.generation,
    };
  }

  /**
   * The fence of a bulk annotation move: which document, and the generation
   * of the panel snapshot that asked for the batch. No annotationId — the
   * batch names its targets itself (acted-open for resolve, resolved for
   * cleanup), so the fence is the only thing that can go stale.
   */
  function bulkAnnotationFence(documentPath: string): BulkAnnotationIpcInput {
    const session = sessionsByDocumentPath[documentPath];
    if (session === undefined) {
      throw new Error(`No collaboration session is cached for ${documentPath}`);
    }
    return {
      path: documentPath,
      expectedAnnotationGeneration: session.annotations.generation,
    };
  }

  /**
   * Annotates a range of the text that an editor shows. `placement` reads the
   * range and the unconfirmed edits of that editor for each attempt, since the
   * author can type between the two.
   */
  async function createAnnotation(
    documentPath: string,
    instruction: string,
    placement: () => AnnotationPlacement,
  ): Promise<TextAnnotation | AnnotationFailure> {
    return withFreshAnnotationRetry<TextAnnotation>(documentPath, async () =>
      ipcRenderer.invoke("documents:create-annotation", {
        ...bulkAnnotationFence(documentPath),
        ...placement(),
        instruction,
      }),
    );
  }

  /**
   * Every one of these five calls is the whole of what an owner control in
   * an annotation thread is allowed to do: ask CollaborationApplicationService, over
   * IPC, for the mutation, and hand the caller its result. None of them
   * touches sessionsByDocumentPath — the resulting DocumentCollaborationSession
   * reaches this cache only through the DP_EVENTS.DOCUMENT_COLLABORATION
   * broadcast the mutation itself provokes, the same path every other
   * mutation (including another pane's) already takes.
   */
  async function addAnnotationMessage(
    documentPath: string,
    annotationId: string,
    text: string,
  ): Promise<AnnotationMessage | AnnotationFailure> {
    return withFreshAnnotationRetry<AnnotationMessage>(documentPath, async () =>
      ipcRenderer.invoke("documents:add-annotation-message", {
        ...annotationFence(documentPath, annotationId),
        text,
      }),
    );
  }

  async function resolveAnnotation(
    documentPath: string,
    annotationId: string,
  ): Promise<TextAnnotation | AnnotationFailure> {
    return withFreshAnnotationRetry<TextAnnotation>(documentPath, async () =>
      ipcRenderer.invoke(
        "documents:resolve-annotation",
        annotationFence(documentPath, annotationId),
      ),
    );
  }

  async function reopenAnnotation(
    documentPath: string,
    annotationId: string,
  ): Promise<TextAnnotation | AnnotationFailure> {
    return withFreshAnnotationRetry<TextAnnotation>(documentPath, async () =>
      ipcRenderer.invoke(
        "documents:reopen-annotation",
        annotationFence(documentPath, annotationId),
      ),
    );
  }

  /** Removes an annotation, its thread and its proposals. Resolving keeps them; this does not. */
  async function deleteAnnotation(
    documentPath: string,
    annotationId: string,
  ): Promise<TextAnnotation | AnnotationFailure> {
    return withFreshAnnotationRetry<TextAnnotation>(documentPath, async () =>
      ipcRenderer.invoke(
        "documents:delete-annotation",
        annotationFence(documentPath, annotationId),
      ),
    );
  }

  /** S8: reattachment is a visible owner action, never a background guess —
   *  the caller supplies the range that the owner selected in its editor. */
  async function reattachAnnotation(
    documentPath: string,
    annotationId: string,
    placement: () => AnnotationPlacement,
  ): Promise<TextAnnotation | AnnotationFailure> {
    return withFreshAnnotationRetry<TextAnnotation>(documentPath, async () =>
      ipcRenderer.invoke("documents:reattach-annotation", {
        ...annotationFence(documentPath, annotationId),
        ...placement(),
      }),
    );
  }

  /**
   * Resolve EVERY open annotation of one document in one batch — acted or
   * not. The bulk move the panel's Resolve all control sends.
   */
  async function resolveOpenAnnotations(
    documentPath: string,
  ): Promise<{ resolved: TextAnnotation[] } | AnnotationFailure> {
    const result = await withFreshAnnotationRetry<{ resolved: TextAnnotation[] }>(
      documentPath,
      async () =>
        ipcRenderer.invoke("documents:resolve-acted-annotations", {
          ...bulkAnnotationFence(documentPath),
          scope: "open",
        }),
    );
    await refreshSession(documentPath);
    return result;
  }

  /** Delete every resolved annotation of one document, in one batch. */
  async function deleteResolvedAnnotations(
    documentPath: string,
  ): Promise<{ deleted: TextAnnotation[] } | AnnotationFailure> {
    const result = await withFreshAnnotationRetry<{ deleted: TextAnnotation[] }>(
      documentPath,
      async () =>
        ipcRenderer.invoke(
          "documents:clear-resolved-annotations",
          bulkAnnotationFence(documentPath),
        ),
    );
    await refreshSession(documentPath);
    return result;
  }

  /**
   * Workspace-wide Resolve all: every document of the panel's projection
   * that still has open threads, one batch each. A document whose batch the
   * main process rejects does not stop the others; its entry carries the
   * rejection, so the caller shows each refusal with its document.
   */
  async function resolveOpenAnnotationsWorkspace(): Promise<
    Array<WorkspaceBulkOutcome<{ resolved: TextAnnotation[] } | AnnotationFailure>>
  > {
    const targets = workspaceSessions.value
      .filter((session) =>
        session.annotations.items.some((annotation) => annotation.state === "open"),
      )
      .map((session) => session.documentPath);
    const outcomes: Array<
      WorkspaceBulkOutcome<{ resolved: TextAnnotation[] } | AnnotationFailure>
    > = [];
    for (const path of targets) {
      outcomes.push(
        await resolveOpenAnnotations(path).then(
          (result) => ({ path, result }),
          (rejection: Error) => ({ path, rejection }),
        ),
      );
    }
    await refreshWorkspaceSessions(workspaceDocumentPaths.value);
    return outcomes;
  }

  /**
   * The fence a review mutation carries: the generation of the review that
   * the owner is looking at, and the version of the document. For a document
   * that this window shows, that is the version that its editor has: the
   * editor moved the chunks through each edit since the snapshot.
   *
   * A mutation with no cached review has no chunk to name, so this throws
   * instead of inventing a fence: the editor only places these controls while
   * `session.review` exists.
   */
  function reviewFence(documentPath: string): { reviewId: string } & ReviewMutationPrecondition {
    const session = sessionsByDocumentPath[documentPath];
    if (session?.review === undefined) {
      throw new Error(`No review is active on ${documentPath}`);
    }
    return {
      reviewId: session.review.id,
      expectedReviewGeneration: session.review.reviewGeneration,
      expectedDocumentVersion:
        session.documentVersion === null
          ? null
          : Math.max(session.documentVersion, shownVersion(documentPath) ?? 0),
    };
  }

  /**
   * Review adjudication calls. The editor's inline controls decide, note,
   * accept all, clear and comment on the review of the document they show;
   * the workspace panel uses the workspace accept-all variants.
   * Like the annotation mutations above, none of them writes
   * sessionsByDocumentPath: the resulting session reaches this cache only
   * through the DP_EVENTS.DOCUMENT_COLLABORATION broadcast the mutation
   * provokes. Each resolves to the provider's own response, so a refusal is
   * a value the caller surfaces rather than a rejection it has to catch.
   */
  async function decideReviewChunk(
    documentPath: string,
    chunkId: string,
    decision: "accept" | "reject",
  ): Promise<ChunkDecisionResponse | ReviewFailure> {
    return withFreshReviewRetry(
      documentPath,
      async () =>
        await ipcRenderer.invoke("documents:decide-review-chunk", {
          ...reviewFence(documentPath),
          chunkId,
          decision,
        }),
    );
  }

  /** Annotate one outstanding chunk without deciding it; empty text removes the note. */
  async function commentReviewChunk(
    documentPath: string,
    chunkId: string,
    text: string,
  ): Promise<ChunkCommentResponse | ReviewFailure> {
    return withFreshReviewRetry(
      documentPath,
      async () =>
        await ipcRenderer.invoke("documents:comment-review-chunk", {
          ...reviewFence(documentPath),
          chunkId,
          text,
        }),
    );
  }

  async function acceptAllReviewChunks(
    documentPath: string,
  ): Promise<AcceptAllChunksResponse | ReviewFailure> {
    return withFreshReviewRetry(
      documentPath,
      async () =>
        await ipcRenderer.invoke("documents:accept-all-review-chunks", reviewFence(documentPath)),
    );
  }

  async function acceptAllWorkspaceReviewChunks(
    documentPath: string,
  ): Promise<AcceptAllChunksResponse | ReviewFailure> {
    const result = await withFreshReviewRetry(
      documentPath,
      async () =>
        (await ipcRenderer.invoke("documents:accept-all-workspace-review-chunks", {
          path: documentPath,
          ...reviewFence(documentPath),
        })) as AcceptAllChunksResponse | ReviewFailure,
    );
    if (result.ok) {
      await refreshWorkspaceSessions(workspaceDocumentPaths.value);
    } else {
      reportError("[documentCollaborationStore] Accept all failed", [
        { path: documentPath, result },
      ]);
    }
    return result;
  }

  async function acceptAllWorkspaceReviews(): Promise<
    Array<WorkspaceBulkOutcome<AcceptAllChunksResponse | ReviewFailure>>
  > {
    const targets = workspaceSessions.value
      .filter(
        (session) =>
          session.review !== undefined &&
          !session.review.frozen &&
          session.review.suggestions.length > 0,
      )
      .map((session) => session.documentPath);
    const results: Array<WorkspaceBulkOutcome<AcceptAllChunksResponse | ReviewFailure>> = [];
    for (const path of targets) {
      results.push(
        await withFreshReviewRetry(
          path,
          async () =>
            (await ipcRenderer.invoke("documents:accept-all-workspace-review-chunks", {
              path,
              ...reviewFence(path),
            })) as AcceptAllChunksResponse | ReviewFailure,
        ).then(
          (result) => ({ path, result }),
          (rejection: Error) => ({ path, rejection }),
        ),
      );
    }
    const failures = results.filter((entry) => "result" in entry && !entry.result.ok);
    if (failures.length > 0) {
      reportError("[documentCollaborationStore] Accept all failed", failures);
    }
    await refreshWorkspaceSessions(workspaceDocumentPaths.value);
    return results;
  }

  async function clearReview(documentPath: string): Promise<ClearReviewResponse | ReviewFailure> {
    return withFreshReviewRetry(documentPath, async () =>
      ipcRenderer.invoke("documents:clear-review", reviewFence(documentPath)),
    );
  }

  /** A review-level comment adjudicates nothing and moves no text, so it
   *  fences on the generation alone. */
  async function addReviewComment(
    documentPath: string,
    text: string,
  ): Promise<AddReviewCommentResponse | ReviewFailure> {
    return withFreshReviewRetry(documentPath, async () => {
      const { reviewId, expectedReviewGeneration } = reviewFence(documentPath);
      return ipcRenderer.invoke("documents:add-review-comment", {
        reviewId,
        text,
        expectedReviewGeneration,
      });
    });
  }

  /**
   * The recovery actions on a frozen review: reapply it to the current text,
   * return it to its agent with a comment, or discard it. Each works on an
   * open or a closed document, so each refreshes the workspace projection.
   */
  async function recoverReview<Response extends { ok: true }>(
    channel:
      | "documents:reapply-review"
      | "documents:return-invalidated-review"
      | "documents:discard-invalidated-review",
    documentPath: string,
  ): Promise<Response | ReviewFailure> {
    const result = await withFreshReviewRetry(documentPath, async () => {
      const { reviewId, expectedReviewGeneration } = reviewFence(documentPath);
      return (await ipcRenderer.invoke(channel, { reviewId, expectedReviewGeneration })) as
        | Response
        | ReviewFailure;
    });
    await refreshWorkspaceSessions(workspaceDocumentPaths.value);
    return result;
  }

  async function reapplyReview(
    documentPath: string,
  ): Promise<ReapplyReviewResponse | ReviewFailure> {
    return recoverReview<ReapplyReviewResponse>("documents:reapply-review", documentPath);
  }

  async function returnReview(
    documentPath: string,
  ): Promise<AddReviewCommentResponse | ReviewFailure> {
    return recoverReview<AddReviewCommentResponse>(
      "documents:return-invalidated-review",
      documentPath,
    );
  }

  async function discardReview(
    documentPath: string,
  ): Promise<DiscardReviewResponse | ReviewFailure> {
    return recoverReview<DiscardReviewResponse>(
      "documents:discard-invalidated-review",
      documentPath,
    );
  }

  return {
    sessionsByDocumentPath,
    workspaceDocumentPaths,
    workspaceSessions,
    workspaceUnresolvedCount,
    unreadableFiles,
    ownerlessState,
    unsavedDocuments,
    setAsideCollaborationFile,
    setAsideCollaborationState,
    selectedAnnotationId,
    showResolved,
    replyDrafts,
    reviewCommentDrafts,
    ensureSession,
    refreshWorkspaceSessions,
    getSession,
    getCards,
    getSuggestionRows,
    locateAnnotation,
    locateSuggestion,
    selectAnnotation,
    toggleShowResolved,
    createAnnotation,
    addAnnotationMessage,
    resolveAnnotation,
    reopenAnnotation,
    deleteAnnotation,
    reattachAnnotation,
    resolveOpenAnnotations,
    deleteResolvedAnnotations,
    resolveOpenAnnotationsWorkspace,
    decideReviewChunk,
    commentReviewChunk,
    acceptAllReviewChunks,
    acceptAllWorkspaceReviewChunks,
    acceptAllWorkspaceReviews,
    clearReview,
    addReviewComment,
    reapplyReview,
    returnReview,
    discardReview,
  };
});
