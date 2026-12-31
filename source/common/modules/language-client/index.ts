/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        languageClient
 * CVM-Role:        Utility
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The language client of this window. It has one connection
 *                  to the language server of the workspace, on the port that
 *                  the window has to the workspace service.
 *
 * END HEADER
 */

import { workspaceService } from "@common/modules/workspace-service";
import { LanguageClient } from "./language-client";

export const languageClient = new LanguageClient((connect, refuse) => {
  workspaceService.onPort(connect, refuse);
});
