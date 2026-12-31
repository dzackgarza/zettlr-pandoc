/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        collaborationDatabase, storedCollaborationState
 * CVM-Role:        TESTING
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The annotations and the reviews that an application run
 *                  stored in its profile, as the next run would read them.
 *                  `refuseWrites` of test/database-lock.ts makes SQLite
 *                  refuse each write of the running application to the same
 *                  database.
 *
 * END HEADER
 */

import path from "node:path";
import type { CollaborationSidecarData } from "source/app/service-providers/documents/collaboration-sidecar-schema";
import { CollaborationStore } from "source/app/service-providers/documents/collaboration-store";

/** The database of collaboration state of the profile at `configDirectory`. */
export function collaborationDatabase(configDirectory: string): string {
  return path.join(configDirectory, "collaboration.sqlite");
}

/** The stored state of each document of the profile. */
export function storedCollaborationState(configDirectory: string): CollaborationSidecarData[] {
  const store = new CollaborationStore(
    collaborationDatabase(configDirectory),
    path.join(configDirectory, "review-sidecars"),
  );
  try {
    return store.list();
  } finally {
    store.close();
  }
}
