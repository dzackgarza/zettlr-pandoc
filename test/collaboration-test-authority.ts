/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        A real document authority for collaboration specs
 * CVM-Role:        Test
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The other side of the authority seam, implemented for
 *                  real: a CodeMirror Text buffer, a version counter, a disk
 *                  string, and the same prefix/suffix change set the document
 *                  manager builds. It is not a stand-in for the manager — it
 *                  is the smallest complete implementation of the interface
 *                  the service declares, so a spec that drives it drives the
 *                  service's real ordering against a real filesystem.
 *
 * END HEADER
 */

import { ChangeSet, Text } from "@codemirror/state";
import serializeChangeSet from "@common/util/serialize-change-set";
import type { AgentEventType } from "@dts/common/agent-api";
import type { SerializedUpdate, SharedStep } from "@dts/common/documents";
import { sha256Text } from "@dzack/pandoc-editor/util/sha256";
import { strict as assert } from "assert";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  type AgentEventPayload,
  type AnnotationFailure,
  CollaborationApplicationService,
  type CollaborationDocumentAuthority,
  type PreparedDocumentMutation,
} from "source/app/service-providers/documents/document-collaboration-application-service";

export class DocumentAuthority implements CollaborationDocumentAuthority {
  public text: Text;
  public readonly events: AgentEventType[] = [];
  /** Every broadcast the service asked for, in order. */
  public readonly broadcasts: string[] = [];
  private version = 0;
  private open = true;

  constructor(
    private diskText: string,
    private readonly documentId: string,
    private readonly documentPath: string,
  ) {
    this.text = Text.of(diskText.split("\n"));
  }

  resolveDocumentPath(documentId: string): string | undefined {
    return documentId === this.documentId && this.open ? this.documentPath : undefined;
  }

  isDocumentOpen(documentPath: string): boolean {
    return documentPath === this.documentPath && this.open;
  }

  close(): void {
    this.open = false;
  }

  reopen(): void {
    this.open = true;
  }

  setDiskText(text: string): void {
    this.diskText = text;
  }

  /** Reload the buffer from disk, the way opening a drifted file does. */
  reloadFromDisk(): void {
    this.text = Text.of(this.diskText.split("\n"));
  }

  currentDiskText(): string {
    return this.diskText;
  }

  async acquireDocument(documentId: string) {
    assert.equal(documentId, this.documentId);
    return {
      documentId,
      documentPath: this.documentPath,
      wasAlreadyLoaded: true,
    };
  }

  readDocumentVersion(documentId: string): number | undefined {
    return documentId === this.documentId && this.open ? this.version : undefined;
  }

  readWorkingText(documentId: string): string | undefined {
    return documentId === this.documentId && this.open ? this.text.toString() : undefined;
  }

  workingDocumentText(documentId: string): Text | undefined {
    return documentId === this.documentId && this.open ? this.text : undefined;
  }

  async readDiskText(documentPath: string): Promise<string> {
    assert.equal(documentPath, this.documentPath);
    return this.diskText;
  }

  readSavedDiskSha256(documentId: string): string | undefined {
    return documentId === this.documentId ? sha256Text(this.diskText) : undefined;
  }

  hasTextOfAuthor(documentId: string): boolean {
    return documentId === this.documentId && this.text.toString() !== this.diskText;
  }

  prepareWorkingTextReplacement(
    documentId: string,
    nextText: string,
    step?: SharedStep,
  ): PreparedDocumentMutation {
    assert.equal(documentId, this.documentId);
    const currentText = this.text.toString();
    if (currentText === nextText && step === undefined) {
      return { documentId, documentPath: this.documentPath, change: undefined };
    }
    let prefix = 0;
    while (
      prefix < currentText.length &&
      prefix < nextText.length &&
      currentText[prefix] === nextText[prefix]
    ) {
      prefix += 1;
    }
    let suffix = 0;
    while (
      suffix < currentText.length - prefix &&
      suffix < nextText.length - prefix &&
      currentText[currentText.length - suffix - 1] === nextText[nextText.length - suffix - 1]
    ) {
      suffix += 1;
    }
    const changes = ChangeSet.of(
      [
        {
          from: prefix,
          to: currentText.length - suffix,
          insert: nextText.slice(prefix, nextText.length - suffix),
        },
      ],
      this.text.length,
    );
    const update: SerializedUpdate = {
      changes: serializeChangeSet(changes),
      clientID: "collaboration-service-test",
      ...(step === undefined ? {} : { step }),
    };
    return {
      documentId,
      documentPath: this.documentPath,
      change: {
        changes,
        update,
        nextText: Text.of(nextText.split("\n")),
        nextVersion: this.version + 1,
      },
    };
  }

  commitWorkingTextReplacement(prepared: PreparedDocumentMutation): void {
    if (prepared.change === undefined) {
      return;
    }
    this.text = prepared.change.nextText;
    this.version = prepared.change.nextVersion;
  }

  /**
   * Apply an owner edit the way the editor does: build the change set, apply
   * it to the buffer, and hand the service both halves.
   */
  ownerEdit(spec: { from: number; to: number; insert: string }): {
    changes: ChangeSet;
    nextText: string;
    commit: () => void;
  } {
    const changes = ChangeSet.of([spec], this.text.length);
    const nextText = changes.apply(this.text);
    return {
      changes,
      nextText: nextText.toString(),
      commit: () => {
        this.text = nextText;
        this.version += 1;
      },
    };
  }

  async releaseTemporaryDocument(documentId: string): Promise<boolean> {
    assert.equal(documentId, this.documentId);
    return false;
  }

  broadcastCollaborationState(documentId: string): void {
    assert.equal(documentId, this.documentId);
    this.broadcasts.push("state");
  }

  broadcastReviewCleared(documentId: string, reviewId: string): void {
    assert.equal(documentId, this.documentId);
    assert.ok(reviewId.length > 0);
    this.broadcasts.push("cleared");
  }
}

/**
 * A real authority, a real temporary sidecar directory, and a real
 * CollaborationApplicationService wired over both — the complete boundary
 * every collaboration spec drives. Every field a caller might read back.
 */
export interface Harness {
  authority: DocumentAuthority;
  service: CollaborationApplicationService;
  sidecarDirectory: string;
  emitted: Array<{ event: AgentEventType; payload: AgentEventPayload }>;
  warnings: string[];
  failedBackups: Array<{ documentPath: string; cause: string }>;
}

const temporaryDirectories: string[] = [];

// A root hook: it runs once, after every spec of the run.
after(function () {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** The database of the collaboration state that a harness over `directory` uses. */
export function collaborationDatabase(directory: string): string {
  return join(directory, "collaboration.sqlite");
}

/** A fresh state directory that the run removes when it ends. */
export function temporarySidecarDirectory(prefix: string): string {
  const directory = mkdtempSync(join(tmpdir(), prefix));
  temporaryDirectories.push(directory);
  return directory;
}

export interface HarnessOptions {
  /** Which document this authority answers for — required, never guessed. */
  documentId: string;
  documentPath: string;
  /** The disk contents the authority starts from. Defaults to empty. */
  diskText?: string;
  /** Reuse an existing sidecar directory to simulate a second process over it. */
  sidecarDirectory?: string;
  /** Prefix for a freshly minted temp directory when sidecarDirectory is omitted. */
  tmpPrefix?: string;
}

/**
 * Build one authority + service pair. A named options object rather than
 * positional parameters: every field here is an optional string except
 * documentId/documentPath, so positional args would let a call meant for one
 * spec's convention silently typecheck against another's (a document path
 * passed where a sidecar directory was expected, and vice versa).
 */
export function harness(options: HarnessOptions): Harness {
  const {
    documentId,
    documentPath,
    diskText = "",
    sidecarDirectory,
    tmpPrefix = "zettlr-collaboration-test-",
  } = options;
  const authority = new DocumentAuthority(diskText, documentId, documentPath);
  const emitted: Array<{ event: AgentEventType; payload: AgentEventPayload }> = [];
  const warnings: string[] = [];
  const failedBackups: Harness["failedBackups"] = [];
  const directory = sidecarDirectory ?? temporarySidecarDirectory(tmpPrefix);
  return {
    authority,
    sidecarDirectory: directory,
    emitted,
    warnings,
    failedBackups,
    service: new CollaborationApplicationService({
      authority,
      databaseFile: collaborationDatabase(directory),
      legacySidecarDirectory: directory,
      emit: (event, payload) => emitted.push({ event, payload }),
      warn: (message) => warnings.push(message),
      backupFailed: (failedPath, cause) => failedBackups.push({ documentPath: failedPath, cause }),
    }),
  };
}

/**
 * A second process over the same sidecar directory: a real reload or app
 * restart, reading persisted state rather than surviving memory.
 */
export function reopened(options: HarnessOptions & { sidecarDirectory: string }): Harness {
  return harness(options);
}

export function committed<T extends object>(result: T | AnnotationFailure): T {
  if ("ok" in result) {
    const failure = result as AnnotationFailure;
    assert.fail(`expected a committed annotation, got ${failure.code}: ${failure.message}`);
  }
  return result;
}
