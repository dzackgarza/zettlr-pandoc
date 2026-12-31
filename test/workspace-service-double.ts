/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        silentWorkspaceService
 * CVM-Role:        Test
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The workspace service for a spec that runs a provider of
 *                  the main process: it takes each message and does nothing.
 *
 * END HEADER
 */

import type { WorkspaceServiceClient } from "@common/workspace-connection/workspace-service-client";

const invoke: WorkspaceServiceClient["invoke"] = async () => {
  return undefined as never;
};

export const silentWorkspaceService = { invoke };
