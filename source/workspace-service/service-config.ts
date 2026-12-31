/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ServiceConfig
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The configuration in the workspace service. The config
 *                  provider of the main process owns it; it sends the whole
 *                  configuration at the start and after each change.
 *
 * END HEADER
 */

import type { ConfigJsonValue } from "@providers/config/config-validation";
import type { ConfigOptions, ConfigPath, ConfigValue } from "@providers/config/get-config-template";
import { locateOption } from "@providers/config/locate-option";
import EventEmitter from "events";

export class ServiceConfig {
  private readonly emitter = new EventEmitter();

  constructor(private config: ConfigOptions) {}

  /** The whole configuration, or the value at a dotted path. */
  get(): ConfigOptions;
  get<P extends ConfigPath>(option: P): ConfigValue<P>;
  get(option?: string): ConfigOptions | ConfigJsonValue {
    if (option === undefined) {
      return this.config;
    }
    const { holder, key } = locateOption(this.config, option);
    return holder[key];
  }

  /** Listens for a change; the listener gets the path of the option, if it is one. */
  on(event: "update", listener: (option?: string) => void): void {
    this.emitter.on(event, listener);
  }

  /** Takes the configuration that the main process sent after a change. */
  replace(config: ConfigOptions, option: string | null): void {
    this.config = config;
    this.emitter.emit("update", option ?? undefined);
  }
}
