/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        STATE_DATABASE, removeStoredState, writeUnreadableStateFile
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The collaboration state that a booted DocumentManager
 *                  keeps in the application data of the harness, which the
 *                  spec files of a run share.
 *
 * END HEADER
 */

import { mkdirSync, rmSync, writeFileSync } from "fs";
import path from "path";
import { collaborationSidecarFilePath } from "source/app/service-providers/documents/legacy-collaboration-sidecar";
import { userData } from "./headless-electron-harness.cjs";

export const STATE_DATABASE = path.join(userData, "collaboration.sqlite");
/** Where earlier versions of the application kept one file for each document. */
export const LEGACY_STATE_DIRECTORY = path.join(userData, "review-sidecars");

/** Starts a case without state. No provider is booted at this time. */
export function removeStoredState(): void {
  for (const suffix of ["", "-wal", "-shm"]) {
    rmSync(`${STATE_DATABASE}${suffix}`, { force: true });
  }
  rmSync(LEGACY_STATE_DIRECTORY, { recursive: true, force: true });
}

/**
 * Writes the state file of a document in a form that this version has no
 * reader for, as a later version could leave it. The provider reads the
 * directory at its first use of the state, so a case writes the file before
 * that. Answers the file and its bytes.
 */
export function writeUnreadableStateFile(documentPath: string): { file: string; bytes: string } {
  const file = collaborationSidecarFilePath(LEGACY_STATE_DIRECTORY, documentPath);
  const bytes = JSON.stringify({ version: 6, documentPath });
  mkdirSync(LEGACY_STATE_DIRECTORY, { recursive: true });
  writeFileSync(file, bytes, "utf-8");
  return { file, bytes };
}
