/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        ConfigReplica
 * CVM-Role:        Model
 * Maintainer:      D. Zack Garza
 * License:         GNU GPL v3
 *
 * Description:     The copy of the configuration that one window keeps, so
 *                  that a read never waits for the main process. The main
 *                  process owns the configuration and sends it with each
 *                  change.
 *
 * END HEADER
 */

import type { ConfigProviderBroadcast } from "@providers/config";
import type { ConfigJsonValue } from "@providers/config/config-validation";
import type { ConfigOptions } from "@providers/config/get-config-template";
import { locateOption } from "@providers/config/locate-option";

/** The connection of the copy to the main process. */
export interface ConfigSource {
  read: () => Promise<ConfigOptions>;
  /** Gives null for a saved value, else the reason of the refusal. */
  write: (option: string, value: ConfigJsonValue) => Promise<string | null>;
  onUpdate: (listener: (message: ConfigProviderBroadcast) => void) => void;
}

interface PendingWrite {
  option: string;
  value: ConfigJsonValue;
}

export class ConfigReplica {
  private config: ConfigOptions | undefined;
  // The writes of this window that the main process has not answered, oldest
  // first. The window reads its own writes at once.
  private pending: PendingWrite[] = [];
  private readonly loading: Promise<void>;

  constructor(private readonly source: ConfigSource) {
    source.onUpdate(({ config }) => {
      this.config = config;
    });
    this.loading = source.read().then((config) => {
      // An update that arrived before this answer is newer.
      this.config ??= config;
    });
  }

  /** Settles when the copy is there; rejects when the main process did not give it. */
  async loaded(): Promise<void> {
    await this.loading;
  }

  /**
   * The value at a dotted path, or the whole configuration without one.
   *
   * @throws {Error} If the configuration has no option at that path.
   */
  get(option?: string): ConfigJsonValue {
    if (this.config === undefined) {
      throw new Error("The configuration of this window is not loaded yet.");
    }
    let config = this.config;
    if (this.pending.length > 0) {
      config = structuredClone(config);
      for (const write of this.pending) {
        const { holder, key } = locateOption(config, write.option);
        holder[key] = write.value;
      }
    }
    if (option === undefined) {
      return config;
    }
    const { holder, key } = locateOption(config, option);
    return holder[key];
  }

  /**
   * Sets the value at a dotted path. The main process checks it; when it
   * refuses, the old value shows again.
   *
   * @return  The reason of the refusal, or null for a saved value.
   */
  async submit(option: string, value: ConfigJsonValue): Promise<string | null> {
    // A path without an option is a defect of the caller, and throws here.
    locateOption(this.config ?? {}, option);
    const write: PendingWrite = { option, value };
    this.pending.push(write);
    try {
      // The update of a saved value arrives before this answer.
      return await this.source.write(option, value);
    } finally {
      this.pending = this.pending.filter((candidate) => candidate !== write);
    }
  }
}
