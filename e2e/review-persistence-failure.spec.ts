/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains: review persistence failure, end to end
 * CVM-Role: Test
 * Maintainer: D. Zack Garza
 * License: GNU GPL v3
 *
 * Description: Every review mutation is stored before it becomes state, so
 *              an acknowledged mutation is one already on disk. This spec
 *              breaks that write for real: another connection holds the
 *              write lock of the database, so SQLite refuses each write of
 *              the running app, as it does for a full or read-only disk. It
 *              drives each of the five writers through it: a proposal, a
 *              chunk decision, an outstanding-review save, ordinary editor
 *              typing, and the detach a close performs.
 *
 *              A refused close, load from disk or quit is not a dead end:
 *              the refusal of a close offers the action "Close anyway",
 *              which closes the document; the refusal of a load from disk
 *              offers "Load from disk anyway", which loads the disk version;
 *              and the refusal of a quit offers "Quit anyway", which ends
 *              the quit. Each leaves the stored state as it was
 *              last written (#178). The message of a refused quit says what its
 *              action does to the review (#210).
 *
 *              What each one owes is the same: report the failure, claim
 *              nothing, destroy nothing, leave the stored state valid, and
 *              work on the retry once the database does. None of that is
 *              observable below the assembled app, because the failure has to
 *              travel from a filesystem in main to a control or a toast in the
 *              renderer.
 *
 * END HEADER
 */

import { strict as assert } from "node:assert";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { createPatch } from "diff";
import type { Browser, Page } from "playwright";
import { allowWrites, refuseWrites } from "../test/database-lock";
import { collaborationDatabase, storedCollaborationState } from "./support/collaboration-state";
import {
  type AgentClient,
  agentClient,
  attach,
  clickBeforeClose,
  createFixture,
  delay,
  findEditorPage,
  preserveArtifacts,
  readAgentApiPort,
  requestQuit,
  requireInitialized,
  shutdown,
} from "./support/electron-app";
import { saveDocument } from "./support/save-document";

const ARTIFACT_DIRECTORY = path.join(tmpdir(), "zettlr-review-persistence-e2e-latest");

/** The editor pane: every review control sits inside it, at its chunk or in the review bar. */
const EDITOR = ".main-editor-wrapper .cm-editor";

const BASELINE = [
  "# Persistence",
  "",
  "alpha original",
  "",
  "bravo original",
  "",
  "tail line",
  "",
].join("\n");

/** A second document of the workspace. No pane shows it; a proposal loads it. */
const PARKED = "# Genus\n\nTwo lattices in one genus are isometric over each localization.\n";
const PARKED_REVISED = PARKED.replace("localization", "completion");
const CLOSE_ACTION = "Close anyway";
const QUIT_ACTION = "Quit anyway";

function patch(filePath: string, from: string, to: string): string {
  return createPatch(filePath, from, to, "", "", { context: 0 });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringField(payload: unknown, field: string): string {
  assert.ok(isRecord(payload), `expected an object carrying ${field}`);
  assert.equal(typeof payload[field], "string", `${field} is missing: ${JSON.stringify(payload)}`);
  return payload[field] as string;
}

async function openDocumentIds(api: AgentClient): Promise<string[]> {
  const payload = await api.get("/v1/documents");
  assert.ok(isRecord(payload) && Array.isArray(payload.documents));
  return payload.documents.map((document) => stringField(document, "documentId"));
}

async function openDocumentId(api: AgentClient): Promise<string> {
  const ids = await openDocumentIds(api);
  assert.equal(ids.length, 1, `exactly the fixture document must be open: ${JSON.stringify(ids)}`);
  return ids[0];
}

async function workingText(api: AgentClient): Promise<string> {
  const payload = await api.get(
    `/v1/documents/${await openDocumentId(api)}?includeContent=true&side=working`,
  );
  return stringField(payload, "content");
}

interface ChunkView {
  chunkId: string;
  referenceText: string;
  workingText: string;
  state: string;
  comment?: string;
}

/** The chunk partition, with the fence values a decision has to bind to. */
async function chunkListing(
  api: AgentClient,
  reviewId: string,
): Promise<{ chunks: ChunkView[]; generation: number; workingSha256: string }> {
  const payload = await api.get(`/v1/reviews/${reviewId}?view=chunks`);
  assert.ok(
    isRecord(payload) && Array.isArray(payload.chunks) && typeof payload.generation === "number",
    `chunk listing must carry chunks and a generation: ${JSON.stringify(payload)}`,
  );
  return {
    chunks: payload.chunks as ChunkView[],
    generation: payload.generation,
    workingSha256: stringField(payload, "workingSha256"),
  };
}

/** The review's own summary: what "no in-memory destruction" is checked against. */
async function reviewSummary(api: AgentClient, reviewId: string): Promise<string> {
  return JSON.stringify(await api.get(`/v1/reviews/${reviewId}`));
}

async function proposalPreconditions(
  api: AgentClient,
  documentId: string,
): Promise<{ baselineSha256: string; expectedReviewGeneration: number }> {
  const payload = await api.get(`/v1/documents/${documentId}?includeContent=true&side=working`);
  assert.ok(isRecord(payload) && isRecord(payload.revision));
  assert.equal(typeof payload.reviewGeneration, "number");
  return {
    baselineSha256: stringField(payload.revision, "sha256"),
    expectedReviewGeneration: payload.reviewGeneration as number,
  };
}

/**
 * Closes the document the way the user's own close does: one leaf, one file.
 * `close-file-everywhere` is the watcher's unlink path and tears the tabs down
 * before it detaches, so it cannot answer what a refused close leaves behind.
 */
async function closeFileInPane(page: Page, filePath: string): Promise<unknown> {
  return page.evaluate(async (pathInPage: string) => {
    const windowId = new URLSearchParams(location.search).get("window_id");
    if (windowId === null) {
      throw new Error("The main window carries no window_id");
    }
    const tree = await window.ipc.invoke("documents-provider", {
      command: "retrieve-tab-config",
      payload: { windowId },
    });
    if (tree.type !== "leaf") {
      throw new Error(`Expected a single leaf, got ${tree.type}`);
    }
    return await window.ipc.invoke("documents-provider", {
      command: "close-file",
      payload: { windowId, leafId: tree.id, path: pathInPage, edits: [] },
    });
  }, filePath);
}

/** Every toast currently on screen, as its message text. */
function toastMessages(page: Page): Promise<string[]> {
  return page.locator("#zettlr-toast-container .zettlr-toast span:first-child").allInnerTexts();
}

/** Waits for the process-wide LogProvider to record the rejected renderer operation. */
async function waitForProcessError(
  output: () => string,
  pattern: RegExp,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pattern.test(output())) {
      return;
    }
    await delay(100);
  }
  throw new Error(
    `No application error matched ${String(pattern)} within ${timeoutMs}ms:\n${output()}`,
  );
}

/** Waits until the provider's working text satisfies `holds`. */
async function waitForWorkingText(
  api: AgentClient,
  holds: (text: string) => boolean,
  timeoutMs: number,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    last = await workingText(api);
    if (holds(last)) {
      return last;
    }
    await delay(100);
  }
  throw new Error(`The authority never held the expected text. It holds:\n${last}`);
}

describe("a review that cannot be persisted", function () {
  let fixtureRoot: string | undefined;
  let configDirectory: string | undefined;
  let documentPath: string | undefined;
  let parkedPath: string | undefined;
  let browser: Browser | undefined;
  let appProcess: ChildProcess | undefined;
  let api: AgentClient | undefined;
  let page: Page | undefined;
  let reviewId: string | undefined;
  let getOutput: () => string = () => "";
  const rendererEvents: string[] = [];
  const screenshots = new Map<string, Buffer>();

  before(async function () {
    const fixture = await createFixture("zettlr-review-persistence-", {
      documentName: "persistence.md",
      documentContents: BASELINE,
      config: {
        agentApi: { enabled: true, port: 0 },
        // The workspace panel stays open beside the editor; every decision
        // here is still made from the controls inside the editor.
        window: { sidebarVisible: true },
      },
    });
    fixtureRoot = fixture.root;
    documentPath = fixture.documentPath;
    parkedPath = path.join(path.dirname(fixture.documentPath), "parked.md");
    await writeFile(parkedPath, PARKED, "utf8");
    configDirectory = fixture.configDirectory;
    const running = await attach(fixture.configDirectory, rendererEvents);
    appProcess = running.appProcess;
    browser = running.browser;
    getOutput = running.getOutput;
    api = agentClient(await readAgentApiPort(fixture.configDirectory, 60_000));
    page = await findEditorPage(running.browser, this.timeout());
    await page.locator(".cm-content").waitFor({ state: "visible", timeout: this.timeout() });
  });

  after(async function () {
    // The window has to be closable whatever the last scenario left behind.
    if (configDirectory !== undefined) {
      allowWrites(collaborationDatabase(configDirectory));
    }
    await shutdown(browser, appProcess);
    await preserveArtifacts(
      ARTIFACT_DIRECTORY,
      fixtureRoot,
      getOutput(),
      rendererEvents,
      screenshots,
    );
    if (fixtureRoot !== undefined) {
      await rm(fixtureRoot, { recursive: true, force: true });
    }
    console.log(`E2E artifacts: ${ARTIFACT_DIRECTORY}`);
  });

  it("refuses a proposal it cannot persist, and opens no review", async function () {
    const activeApi = requireInitialized(api, "the Agent API client must be initialized");
    const activePage = requireInitialized(page, "the editor page must be initialized");
    const activePath = requireInitialized(documentPath, "the document path must be initialized");
    const profile = requireInitialized(configDirectory, "the profile must be known");
    const database = collaborationDatabase(profile);

    const documentId = await openDocumentId(activeApi);
    const claims = [
      {
        description: "Revise alpha",
        patch: patch(activePath, BASELINE, BASELINE.replace("alpha original", "alpha proposed")),
      },
    ];

    refuseWrites(database);
    const refused = await activeApi.postExpectingFailure(`/v1/documents/${documentId}/proposals`, {
      ...(await proposalPreconditions(activeApi, documentId)),
      clientRequestId: "persistence-proposal-refused",
      claims,
    });
    assert.equal(refused.status, 500, `the proposal must be refused: ${JSON.stringify(refused)}`);
    assert.ok(isRecord(refused.body) && isRecord(refused.body.error));
    assert.equal(refused.body.error.code, "PERSISTENCE_FAILED");

    // Nothing was opened, and nothing was written.
    const reviews = await activeApi.get("/v1/reviews");
    assert.ok(isRecord(reviews) && Array.isArray(reviews.reviews));
    assert.deepEqual(reviews.reviews, [], "a refused proposal must open no review");
    assert.deepEqual(storedCollaborationState(profile), []);
    assert.equal(
      await activePage.locator(`${EDITOR} .cm-collaborationControl`).count(),
      0,
      "a refused proposal must not mount review controls",
    );
    assert.equal(await workingText(activeApi), BASELINE);

    allowWrites(database);
    reviewId = stringField(
      await activeApi.post(`/v1/documents/${documentId}/proposals`, {
        ...(await proposalPreconditions(activeApi, documentId)),
        clientRequestId: "persistence-proposal-retried",
        claims,
      }),
      "reviewId",
    );
    await activePage
      .locator(`${EDITOR} .suggestion-decision.accept`)
      .first()
      .waitFor({ state: "visible", timeout: 30_000 });
    assert.deepEqual(
      storedCollaborationState(profile).length,
      1,
      "the retried proposal must store the state of exactly one document",
    );
  });

  it("refuses a chunk decision it cannot persist, and hands the controls back", async function () {
    const activeApi = requireInitialized(api, "the Agent API client must be initialized");
    const activePage = requireInitialized(page, "the editor page must be initialized");
    const profile = requireInitialized(configDirectory, "the profile must be known");
    const database = collaborationDatabase(profile);
    const activeReviewId = requireInitialized(reviewId, "the review must be open");

    const before = await reviewSummary(activeApi, activeReviewId);
    const beforeStored = storedCollaborationState(profile);
    // The controls name their chunk by the claim description.
    const card = activePage
      .locator(`${EDITOR} .suggestion-chunk`)
      .filter({ hasText: "Revise alpha" });
    const accept = card.locator(".suggestion-decision.accept");

    refuseWrites(database);
    await accept.click();

    const toast = activePage.locator("#zettlr-toast-container .zettlr-toast.error");
    await toast.first().waitFor({ state: "visible", timeout: 30_000 });
    assert.match(
      await toast.first().locator("span").first().innerText(),
      /^Couldn't save the review state, so the mutation was not applied: ./,
      "the reviewer must be told the review was not persisted",
    );
    assert.equal(
      (await toastMessages(activePage)).length,
      1,
      "a refused decision raises the refusal and nothing else",
    );
    await card.waitFor({ state: "visible", timeout: 5_000 });
    assert.equal(
      await accept.isDisabled(),
      false,
      "a refused decision must hand the controls back so it can be retried",
    );
    assert.equal(await reviewSummary(activeApi, activeReviewId), before);
    assert.deepEqual(storedCollaborationState(profile), beforeStored);

    await toast.first().locator('button[aria-label="Dismiss"]').click();
    allowWrites(database);
    await accept.click();
    await card.waitFor({ state: "detached", timeout: 30_000 });
    assert.deepEqual(await toastMessages(activePage), []);
    assert.notDeepEqual(
      storedCollaborationState(profile),
      beforeStored,
      "the retried decision must be stored",
    );
  });

  it("refuses an outstanding-review save it cannot persist, and writes no bytes", async function () {
    const activeApi = requireInitialized(api, "the Agent API client must be initialized");
    const activePage = requireInitialized(page, "the editor page must be initialized");
    const activePath = requireInitialized(documentPath, "the document path must be initialized");
    const profile = requireInitialized(configDirectory, "the profile must be known");
    const database = collaborationDatabase(profile);
    const activeReviewId = requireInitialized(reviewId, "the review must be open");

    // A second claim, annotated and left outstanding: an outstanding review
    // is the one a save has to write through, because the save is what makes
    // its working text durable.
    const documentId = await openDocumentId(activeApi);
    const current = await workingText(activeApi);
    await activeApi.post(`/v1/documents/${documentId}/proposals`, {
      ...(await proposalPreconditions(activeApi, documentId)),
      clientRequestId: "persistence-note",
      claims: [
        {
          description: "Revise bravo",
          patch: patch(activePath, current, current.replace("bravo original", "bravo proposed")),
        },
      ],
    });
    const noted = activePage
      .locator(`${EDITOR} .suggestion-chunk`)
      .filter({ hasText: "Revise bravo" });
    // The note is committed with Enter, and the provider answering with it is
    // the acknowledgment — the store is only broken AFTER this write has
    // landed, so what the later scenarios refuse is never this one.
    await noted.locator("input.suggestion-chunk-comment").fill("needs a second look");
    await noted.locator("input.suggestion-chunk-comment").press("Enter");
    const noteDeadline = Date.now() + 30_000;
    const providerHasNote = async (): Promise<boolean> =>
      (await chunkListing(activeApi, activeReviewId)).chunks.some(
        (chunk) => chunk.comment === "needs a second look",
      );
    while (Date.now() < noteDeadline && !(await providerHasNote())) {
      await delay(150);
    }
    assert.ok(await providerHasNote(), "the committed note must reach the provider");

    const beforeDisk = await readFile(activePath, "utf8");
    const beforeReview = await reviewSummary(activeApi, activeReviewId);
    const beforeStored = storedCollaborationState(profile);

    refuseWrites(database);
    const refused = await saveDocument(activePage, activePath);
    assert.ok(
      isRecord(refused) && !refused.ok && isRecord(refused.refusal),
      `the save must refuse with a reason: ${JSON.stringify(refused)}`,
    );
    assert.equal(refused.refusal.reason, "review-not-persisted");
    assert.equal(
      await readFile(activePath, "utf8"),
      beforeDisk,
      "a refused save must not touch the file",
    );
    assert.equal(await reviewSummary(activeApi, activeReviewId), beforeReview);
    assert.deepEqual(storedCollaborationState(profile), beforeStored);
    assert.deepEqual(
      await toastMessages(activePage),
      [],
      "the refusal is the save's own answer; nothing may claim success",
    );

    allowWrites(database);
    assert.deepEqual(
      await saveDocument(activePage, activePath),
      { ok: true },
      "the same save must succeed once the state can be stored",
    );
    assert.equal(await readFile(activePath, "utf8"), await workingText(activeApi));
    assert.equal(
      await noted.locator("input.suggestion-chunk-comment").inputValue(),
      "needs a second look",
      "the note stays in its field — its only rendering — after the save",
    );
  });

  it("rejects an editor update it cannot acknowledge, and keeps the authority text", async function () {
    const activeApi = requireInitialized(api, "the Agent API client must be initialized");
    const activePage = requireInitialized(page, "the editor page must be initialized");
    const activePath = requireInitialized(documentPath, "the document path must be initialized");
    const profile = requireInitialized(configDirectory, "the profile must be known");
    const database = collaborationDatabase(profile);
    const activeReviewId = requireInitialized(reviewId, "the review must be open");

    const beforeText = await workingText(activeApi);
    const beforeReview = await reviewSummary(activeApi, activeReviewId);
    const beforeStored = storedCollaborationState(profile);

    refuseWrites(database);
    await activePage.locator(".cm-line").first().click();
    await activePage.keyboard.press("Control+End");
    await activePage.keyboard.type("refused-edit");
    // The push is refused in main and logged here; waiting for that is what
    // makes the assertions below about an attempt rather than about timing.
    await waitForProcessError(getOutput, /Pushing updates failed/, 30_000);

    assert.equal(
      await workingText(activeApi),
      beforeText,
      "an update that could not be stored must never become the authority text",
    );
    assert.deepEqual(storedCollaborationState(profile), beforeStored);
    assert.equal(await reviewSummary(activeApi, activeReviewId), beforeReview);
    const buffer = await activePage.locator(".cm-content").innerText();
    assert.ok(
      buffer.includes("refused-edit"),
      `the typed text stays in the buffer: a refused push destroys nothing.\n${buffer}`,
    );
    const toast = activePage.locator("#zettlr-toast-container .zettlr-toast.error");
    await toast.first().waitFor({ state: "visible", timeout: 30_000 });
    const refusals = await toastMessages(activePage);
    assert.equal(refusals.length, 1, `one error is shown: ${JSON.stringify(refusals)}`);
    assert.ok(
      refusals[0].includes(path.basename(activePath)),
      `the error names the document: ${refusals[0]}`,
    );
    screenshots.set("push-refused.png", await activePage.screenshot());
    await toast.first().locator('button[aria-label="Dismiss"]').click();
    assert.equal(
      await activePage
        .locator(`${EDITOR} .suggestion-chunk`)
        .filter({ hasText: "Revise bravo" })
        .count(),
      1,
      "the annotated chunk must still be rendered",
    );

    // The editor sends the rejected update again. When the state can be
    // written, the authority takes the text that the author typed during the
    // failure, and the save of that text succeeds.
    allowWrites(database);
    await waitForWorkingText(activeApi, (text) => text.includes("refused-edit"), 30_000);
    assert.deepEqual(
      await saveDocument(activePage, activePath),
      { ok: true },
      "the text typed during the failure is saved",
    );
    assert.ok(
      (await readFile(activePath, "utf8")).includes("refused-edit"),
      "the file has the text that the authority rejected before",
    );
    assert.deepEqual(await toastMessages(activePage), [], "the accepted update shows no error");

    // A close and a new editor prove that the review comes back from the
    // state that was stored after the failure.
    await activePage.evaluate(
      async (pathInPage: string) =>
        await window.ipc.invoke("documents-provider", {
          command: "close-file-everywhere",
          payload: { path: pathInPage },
        }),
      activePath,
    );
    await activePage.evaluate(
      async (pathInPage: string) =>
        await window.ipc.invoke("documents-provider", {
          command: "open-file",
          payload: { path: pathInPage, newTab: true },
        }),
      activePath,
    );
    const reopened = activePage
      .locator(`${EDITOR} .suggestion-chunk`)
      .filter({ hasText: "Revise bravo" });
    await reopened
      .locator("input.suggestion-chunk-comment")
      .waitFor({ state: "visible", timeout: 30_000 });
    assert.equal(
      await reopened.locator("input.suggestion-chunk-comment").inputValue(),
      "needs a second look",
      "the reattached review restores the note into its field",
    );

    await activePage.locator(".cm-line").first().click();
    await activePage.keyboard.press("Control+End");
    await activePage.keyboard.type("accepted-edit");
    await waitForWorkingText(activeApi, (text) => text.includes("accepted-edit"), 30_000);
    assert.notDeepEqual(
      storedCollaborationState(profile),
      beforeStored,
      "the acknowledged update must already be stored",
    );

    // The acknowledged edit is the reviewer's own text, not a claim anyone
    // proposed, so it is theirs and no decision is offered over it: it takes
    // no place in the chunk listing and draws no controls (#65). Only the
    // annotated chunk stays outstanding, which is where the next scenario
    // starts from once this saves.
    const pending = await chunkListing(activeApi, activeReviewId);
    assert.deepEqual(
      pending.chunks.filter((chunk) => chunk.workingText.includes("accepted-edit")),
      [],
      `the reviewer's own typing is never offered for adjudication: ${JSON.stringify(pending)}`,
    );
    assert.deepEqual(
      pending.chunks.map((chunk) => chunk.workingText),
      // The claim rewrote one word of "bravo original", so that word is what
      // the reviewer decides about; "bravo" is unchanged text on both sides.
      ["proposed"],
      `only the proposed claim remains adjudicable: ${JSON.stringify(pending)}`,
    );
    assert.equal(
      await activePage
        .locator(`${EDITOR} .suggestion-chunk`)
        .filter({ hasNotText: "Revise bravo" })
        .count(),
      0,
      "the typed line gets no controls of its own",
    );
    assert.equal(
      await activePage.locator(`${EDITOR} .suggestion-chunk`).count(),
      1,
      "the annotated chunk is the only one the editor offers a decision on",
    );
    assert.deepEqual(await saveDocument(activePage, activePath), { ok: true });
  });

  it("leaves the document open when the close cannot persist its review", async function () {
    const activeApi = requireInitialized(api, "the Agent API client must be initialized");
    const activePage = requireInitialized(page, "the editor page must be initialized");
    const activePath = requireInitialized(documentPath, "the document path must be initialized");
    const profile = requireInitialized(configDirectory, "the profile must be known");
    const database = collaborationDatabase(profile);
    const activeReviewId = requireInitialized(reviewId, "the review must be open");

    const documentId = await openDocumentId(activeApi);
    const beforeReview = await reviewSummary(activeApi, activeReviewId);
    const beforeStored = storedCollaborationState(profile);

    refuseWrites(database);
    assert.equal(
      await closeFileInPane(activePage, activePath),
      false,
      "a close whose review cannot be persisted must report that it did not close",
    );

    const toast = activePage.locator("#zettlr-toast-container .zettlr-toast.error");
    await toast.first().waitFor({ state: "visible", timeout: 30_000 });
    assert.match(
      await toast.first().locator("span").first().innerText(),
      /: The review could not be saved, so this document was left open: ./,
      "the person who asked for the close must be told why it did not happen",
    );
    assert.deepEqual(
      await openDocumentIds(activeApi),
      [documentId],
      "the document stays open when its review could not be detached",
    );
    assert.equal(await reviewSummary(activeApi, activeReviewId), beforeReview);
    assert.deepEqual(storedCollaborationState(profile), beforeStored);
    await activePage
      .locator("input.suggestion-chunk-comment")
      .waitFor({ state: "visible", timeout: 5_000 });

    await toast.first().locator('button[aria-label="Dismiss"]').click();
    allowWrites(database);
    assert.equal(
      await closeFileInPane(activePage, activePath),
      true,
      "the retried close must go through once the state can be stored",
    );
    await activePage
      .locator("input.suggestion-chunk-comment")
      .waitFor({ state: "detached", timeout: 30_000 });
    assert.deepEqual(
      await openDocumentIds(activeApi),
      [],
      "the retried close must actually close the document",
    );
    // Detached, not destroyed: the review is still on disk, which is what
    // reattaches it the next time the file is opened.
    assert.equal(
      storedCollaborationState(profile).length,
      1,
      "the detached review must stay stored",
    );
  });

  it("closes the document without the review when the author takes the action of the refusal", async function () {
    const activeApi = requireInitialized(api, "the Agent API client must be initialized");
    const activePage = requireInitialized(page, "the editor page must be initialized");
    const activePath = requireInitialized(documentPath, "the document path must be initialized");
    const profile = requireInitialized(configDirectory, "the profile must be known");
    const database = collaborationDatabase(profile);
    const openInNewTab = async (): Promise<void> => {
      await activePage.evaluate(
        async (pathInPage: string) =>
          await window.ipc.invoke("documents-provider", {
            command: "open-file",
            payload: { path: pathInPage, newTab: true },
          }),
        activePath,
      );
    };
    const note = activePage.locator("input.suggestion-chunk-comment");
    const tab = activePage.locator(`[role="tab"][data-path="${activePath}"]`);

    // The last scenario left the document closed, with its review stored.
    await openInNewTab();
    await note.waitFor({ state: "visible", timeout: 30_000 });

    refuseWrites(database);
    assert.equal(await closeFileInPane(activePage, activePath), false, "the close is refused");
    const toast = activePage.locator("#zettlr-toast-container .zettlr-toast.error");
    const action = toast.first().locator("[data-toast-action]");
    await action.waitFor({ state: "visible", timeout: 30_000 });
    assert.equal(await action.innerText(), CLOSE_ACTION);
    screenshots.set("close-refused.png", await activePage.screenshot());

    await action.click();
    await tab.waitFor({ state: "detached", timeout: 30_000 });
    assert.deepEqual(await openDocumentIds(activeApi), [], "the document is closed");
    assert.deepEqual(
      await toastMessages(activePage),
      [],
      "the action ends the refusal and raises no other message",
    );
    screenshots.set("closed-without-review.png", await activePage.screenshot());

    // The stored state is as the last write left it: the next load attaches the review.
    allowWrites(database);
    await openInNewTab();
    await note.waitFor({ state: "visible", timeout: 30_000 });
    assert.equal(await note.inputValue(), "needs a second look");
    assert.equal(await closeFileInPane(activePage, activePath), true);
    await tab.waitFor({ state: "detached", timeout: 30_000 });
  });

  it("offers the disk version without the review when the load of a changed file cannot save the review", async function () {
    const activeApi = requireInitialized(api, "the Agent API client must be initialized");
    const activePage = requireInitialized(page, "the editor page must be initialized");
    const activePath = requireInitialized(documentPath, "the document path must be initialized");
    const profile = requireInitialized(configDirectory, "the profile must be known");
    const database = collaborationDatabase(profile);
    const note = activePage.locator("input.suggestion-chunk-comment");
    const tab = activePage.locator(`[role="tab"][data-path="${activePath}"]`);

    // The last scenario left the document closed, with its review stored.
    await activePage.evaluate(
      async (pathInPage: string) =>
        await window.ipc.invoke("documents-provider", {
          command: "open-file",
          payload: { path: pathInPage, newTab: true },
        }),
      activePath,
    );
    await note.waitFor({ state: "visible", timeout: 30_000 });
    const documentId = await openDocumentId(activeApi);

    // Another program changes the file. The setting `alwaysReloadFiles` of
    // the configuration template loads the disk version of a document
    // without unsaved text, and that load cannot save the review.
    refuseWrites(database);
    const external = `${BASELINE}\nA line that another program wrote.\n`;
    await writeFile(activePath, external, "utf8");
    const refusal = activePage.locator("#zettlr-toast-container .zettlr-toast.error");
    const action = refusal.first().locator("[data-toast-action]");
    await action.waitFor({ state: "visible", timeout: 30_000 });
    screenshots.set("reload-refused.png", await activePage.screenshot());
    assert.match(
      await refusal.first().locator("span").first().innerText(),
      /^persistence\.md: The review could not be saved, so the disk version was not loaded: ./,
      "the message names the load that did not happen",
    );
    assert.equal(
      await action.innerText(),
      "Load from disk anyway",
      "the action repeats the load that the author asked for",
    );
    assert.deepEqual(await openDocumentIds(activeApi), [documentId], "the document stays open");
    assert.notEqual(
      await workingText(activeApi),
      external,
      "the refused load keeps the editor text",
    );

    await action.click();
    await activePage
      .locator(".cm-content")
      .filter({ hasText: "A line that another program wrote." })
      .waitFor({ state: "visible", timeout: 30_000 });
    assert.equal(await workingText(activeApi), external, "the action loads the disk version");
    // The load attaches the stored state to the new text of the file, and that
    // attach writes it; the database still refuses each write.
    const unwritable = activePage
      .locator("#zettlr-toast-container .zettlr-toast.error")
      .filter({ hasText: "opened without its annotations and its review" });
    await unwritable.waitFor({ state: "visible", timeout: 30_000 });
    screenshots.set("loaded-without-review.png", await activePage.screenshot());
    assert.equal(
      (await toastMessages(activePage)).length,
      1,
      "the action ends the refusal; the attach that cannot write raises one message",
    );
    assert.match(
      await unwritable.locator("span").first().innerText(),
      /^persistence\.md opened without its annotations and its review\. Their file cannot be written: ./,
      "the message names the write that failed, not a read",
    );
    assert.equal(
      await unwritable.locator("[data-toast-action]").count(),
      0,
      "the file can be read, so the message offers no move of the file aside",
    );
    await unwritable.locator('[aria-label="Dismiss"]').click();

    allowWrites(database);
    assert.equal(await closeFileInPane(activePage, activePath), true);
    await tab.waitFor({ state: "detached", timeout: 30_000 });
  });

  it("ends the quit without the review of a document that no pane shows, when the author takes the action", async function () {
    const activeApi = requireInitialized(api, "the Agent API client must be initialized");
    const activePage = requireInitialized(page, "the editor page must be initialized");
    const running = requireInitialized(appProcess, "the app process must be running");
    const profile = requireInitialized(configDirectory, "the profile must be known");
    const database = collaborationDatabase(profile);
    const parked = requireInitialized(parkedPath, "the second document must be written");

    allowWrites(database);
    stringField(
      await activeApi.post("/v1/review-submissions", {
        document: { uri: parked },
        baseline: { sha256: sha256Text(PARKED) },
        clientRequestId: "persistence-parked-review",
        claims: [
          { description: "Name the completion", patch: patch(parked, PARKED, PARKED_REVISED) },
        ],
      }),
      "reviewId",
    );
    assert.equal(
      await activePage.locator(`[role="tab"][data-path="${parked}"]`).count(),
      0,
      "the proposal opens no tab: no pane shows the reviewed document",
    );

    refuseWrites(database);
    const exited = once(running, "exit");
    await requestQuit(activePage);
    const toast = activePage.locator("#zettlr-toast-container .zettlr-toast.error");
    const action = toast.first().locator("[data-toast-action]");
    await action.waitFor({ state: "visible", timeout: 30_000 });
    const refusal = (await toast.first().locator("span").first().innerText()).split("\n");
    assert.match(
      refusal[0],
      /^parked\.md: The review could not be saved, so the application did not quit: ./,
      "the refused quit names the document that no pane shows and the quit that it stopped",
    );
    assert.deepEqual(
      refusal.slice(1),
      [
        '"Quit anyway" quits. The review stays as it was last saved, and it returns when the document is opened.',
      ],
      "the message says what the action does to the review",
    );
    assert.equal(await action.innerText(), QUIT_ACTION);
    assert.equal(running.exitCode, null, "the refused quit leaves the app running");
    screenshots.set("quit-refused.png", await activePage.screenshot());

    await clickBeforeClose(action);
    const outcome = await Promise.race([exited, delay(30_000).then(() => "still running")]);
    assert.deepEqual(outcome, [0, null], "the action ends the app");
    assert.equal(
      await readFile(parked, "utf8"),
      PARKED,
      "the proposal was working text: the quit wrote none of it to the file",
    );
  });
});
