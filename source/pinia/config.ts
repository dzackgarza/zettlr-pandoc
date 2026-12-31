/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        useConfigStore
 * CVM-Role:        Model
 * Maintainer:      Hendrik Erz
 * License:         GNU GPL v3
 *
 * Description:     This model manages the configuration
 *
 * END HEADER
 */

import { reportError } from "@common/util/error-reporting";
import type { ConfigJsonValue } from "@providers/config/config-validation";
import type { ConfigOptions, ConfigPath, ConfigValue } from "@providers/config/get-config-template";
import { defineStore } from "pinia";
import _ from "underscore";
import { ref } from "vue";

const ipcRenderer = window.ipc;

export const useConfigStore = defineStore("config", () => {
  const config = ref<ConfigOptions>(window.config.get());

  function showConfig(): void {
    config.value = window.config.get();
  }

  // Throttle the update to once per 50ms. We want the config to
  // update some values extremely frequently, and with the throttle in place, we
  // ensure that the (sometimes heavy) config updaters don't cause lag.
  const throttledShowConfig = _.throttle(showConfig, 50);

  // Listen to subsequent changes
  ipcRenderer.on("config-provider", (event, { command }) => {
    if (command === "update") {
      throttledShowConfig();
    }
  });

  function setConfigValue<P extends ConfigPath>(property: P, value: ConfigValue<P>): void {
    window.config.set(property, value).then(showConfig, (refusal: Error) => {
      showConfig();
      reportError(`Could not set ${property}`, refusal);
    });
    // Callers such as sidebar reveal handlers need the reactive mirror to
    // reflect the write before the next Vue render.
    showConfig();
  }

  /**
   * Writes a value whose path the caller builds at runtime. A refusal is a
   * defect of the caller.
   */
  function setConfigFromForm(property: string, value: ConfigJsonValue): void {
    submitFormValue(property, value).then(
      (refusal) => {
        if (refusal !== null) {
          reportError(`Could not set ${property}: ${refusal}`);
        }
      },
      (failure: Error) => reportError(`Could not set ${property}`, failure),
    );
  }

  /**
   * Writes a value that the author entered in a field of the preferences
   * form. The form builds its fields from a schema, so the type of a value
   * depends on the field at runtime. The main process is the authority: it
   * checks the path and the value against the rule of the setting, keeps the
   * old value for a refused one, and answers with the reason.
   *
   * @return  The reason of the refusal, or null for a saved value.
   */
  async function submitFormValue(property: string, value: ConfigJsonValue): Promise<string | null> {
    const refusal = await window.config.submit(property, value);
    showConfig();
    return refusal;
  }

  return { config, setConfigValue, setConfigFromForm, submitFormValue };
});
