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

import type { ConfigProviderIPCContract, ConfigRevision } from "@providers/config";
import type { ConfigJsonValue } from "@providers/config/config-validation";
import type { ConfigOptions } from "@providers/config/get-config-template";
import { locateOption } from "@providers/config/locate-option";

/** The connection of the copy to the main process. */
export interface ConfigSource {
  read: () => Promise<ConfigRevision>;
  write: (
    option: string,
    value: ConfigJsonValue,
  ) => Promise<ConfigProviderIPCContract["set-config-single"]["response"]>;
  onUpdate: (listener: (update: ConfigRevision) => void) => void;
}

interface PendingWrite {
  option: string;
  value: ConfigJsonValue;
  /** The first revision that has the value, when the main process saved it. */
  savedAt?: number;
}

export class ConfigReplica {
  private config: ConfigOptions | undefined;
  private revision = -1;
  // The writes of this window that the copy does not have yet, oldest first.
  // The window reads its own writes at once.
  private pending: PendingWrite[] = [];
  private readonly loading: Promise<void>;

  constructor(private readonly source: ConfigSource) {
    source.onUpdate((update) => this.take(update));
    this.loading = source.read().then((answer) => this.take(answer));
  }

  private take({ config, revision }: ConfigRevision): void {
    // An update can arrive before the answer of an earlier read.
    if (revision < this.revision) {
      return;
    }
    this.config = config;
    this.revision = revision;
    this.dropSavedWrites();
  }

  private dropSavedWrites(): void {
    this.pending = this.pending.filter(
      ({ savedAt }) => savedAt === undefined || savedAt > this.revision,
    );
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
    let saved = false;
    try {
      const { refusal, revision } = await this.source.write(option, value);
      if (refusal === null) {
        saved = true;
        // The write stays until the copy has it: its update can arrive after
        // this answer.
        write.savedAt = revision;
        this.dropSavedWrites();
      }
      return refusal;
    } finally {
      if (!saved) {
        this.pending = this.pending.filter((candidate) => candidate !== write);
      }
    }
  }
}
