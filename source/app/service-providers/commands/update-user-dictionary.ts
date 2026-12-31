/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        UpdateUserDictionary command
 * CVM-Role:        <none>
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This command updates one or more project properties.
 *
 * END HEADER
 */

import type { AppServiceContainer } from "source/app/app-service-container";
import ZettlrCommand from "./zettlr-command";

export default class UpdateUserDictionary extends ZettlrCommand {
  constructor(app: AppServiceContainer) {
    super(app);
  }

  /**
   * Updates the user dictionary
   * @param {String} evt The event name
   * @param  {Object} arg An array containing a new user dictionary.
   */
  async run(evt: string, arg: string[]): Promise<void> {
    await this._app.workspaceService.invoke("dictionary-provider", {
      command: "set-user-dictionary",
      payload: arg,
    });
  }
}
