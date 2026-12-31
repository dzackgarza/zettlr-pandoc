/**
 * Test double of `window.config`, the copy of the configuration that the
 * preload script keeps for a window.
 */

import type { ConfigJsonValue } from "source/app/service-providers/config/config-validation";
import { type ConfigRecord, locateOption } from "source/app/service-providers/config/locate-option";

/**
 * Gives the window this configuration.
 *
 * @param  config  The whole configuration, or the part that the test reads
 * @param  write   Gets each write of the window; the reason it gives is a refusal
 */
export function provideWindowConfig(
  config: object,
  write: (option: string, value: ConfigJsonValue) => string | null = () => null,
): void {
  const submit = async (option: string, value: ConfigJsonValue) => write(option, value);
  const double = {
    loaded: async () => {},
    get: (option?: string) => {
      if (option === undefined) {
        return config;
      }
      const { holder, key } = locateOption(config as ConfigRecord, option);
      return holder[key];
    },
    submit,
    set: async (option: string, value: ConfigJsonValue) => {
      const refusal = await submit(option, value);
      if (refusal !== null) {
        throw new Error(refusal);
      }
    },
  };
  Object.defineProperty(window, "config", { configurable: true, writable: true, value: double });
}
