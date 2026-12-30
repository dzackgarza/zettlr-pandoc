import hash from "@common/util/hash";
import { hasErrnoCode } from "@common/util/is-errno-exception";
import type LogProvider from "@providers/log";
import { promises as fs } from "fs";
import path from "path";
import type {
  CodeFileDescriptor,
  MDFileDescriptor,
  OtherFileDescriptor,
} from "source/types/common/fsal";

export default class FSALCache {
  private readonly _datadir: string;
  private readonly _data: Map<string, Map<string, MDFileDescriptor | CodeFileDescriptor>>;
  private readonly _accessed: Set<string>;

  private readonly _logger: LogProvider;

  constructor(logger: LogProvider, datadir: string) {
    this._datadir = datadir;
    this._logger = logger;

    this._data = new Map();
    this._accessed = new Set();
  }

  async get(
    key: string,
  ): Promise<undefined | MDFileDescriptor | CodeFileDescriptor | OtherFileDescriptor> {
    const shard = await this._loadShard(key);

    if (shard.has(key)) {
      this._accessed.add(key);
    }

    return shard.get(key);
  }

  async set(
    key: string,
    value: MDFileDescriptor | CodeFileDescriptor | OtherFileDescriptor,
  ): Promise<boolean> {
    try {
      JSON.stringify(value);
    } catch (err) {
      this._logger.error(`[FSAL Cache] Could not cache value for key ${key}: Not JSONable!`);
      return false;
    }

    const shard = await this._loadShard(key);
    this._accessed.add(key);
    shard.set(key, value);
    return true;
  }

  async del(key: string): Promise<boolean> {
    if (await this.has(key)) {
      const shard = await this._loadShard(key);
      shard.delete(key);
      this._accessed.delete(key);
      return true;
    }
    return false;
  }

  async has(key: string): Promise<boolean> {
    const shard = await this._loadShard(key);
    return shard.has(key);
  }

  async persist(): Promise<void> {
    let deleted = 0;
    for (const [shardKey, shard] of this._data.entries()) {
      for (const [key] of shard.entries()) {
        if (!this._accessed.has(key)) {
          shard.delete(key);
          deleted++;
        }
      }

      try {
        await fs.lstat(this._datadir);
      } catch (err) {
        this._logger.warning(`[FSAL Cache] Cache data dir does not yet exist: ${this._datadir}.`);
        await fs.mkdir(this._datadir, { recursive: true });
      }

      try {
        await fs.writeFile(
          path.join(this._datadir, shardKey),
          JSON.stringify(Array.from(shard.entries())),
        );
      } catch (err) {
        this._logger.error(`[FSAL Cache] Could not persist shard ${shardKey}!`, err);
      }
    }

    this._logger.info(`[FSAL Cache] Cleaned up cache: Removed ${deleted} remnants.`);
  }

  public async clearCache(): Promise<void> {
    this._data.clear();
    this._accessed.clear();

    let directoryContents: string[];
    try {
      directoryContents = await fs.readdir(this._datadir);
    } catch (error) {
      if (hasErrnoCode(error, "ENOENT")) {
        return;
      }
      throw error;
    }
    for (const file of directoryContents) {
      const realPath = path.join(this._datadir, file);
      await fs.unlink(realPath);
    }
  }

  async _loadShard(
    key: string,
  ): Promise<Map<string, MDFileDescriptor | CodeFileDescriptor | OtherFileDescriptor>> {
    const shard = this._determineShard(key);

    const maybeShard = this._data.get(shard);
    if (maybeShard !== undefined) {
      return maybeShard;
    }

    try {
      await fs.lstat(path.join(this._datadir, shard));
      const content = await fs.readFile(path.join(this._datadir, shard), { encoding: "utf8" });
      const parsedData = JSON.parse(content);

      const thisErrorWillBeIgnored = new Error("Cannot load cache shard: Parse error");
      if (!Array.isArray(parsedData)) {
        throw thisErrorWillBeIgnored;
      }
      for (const element of parsedData) {
        if (!Array.isArray(element)) {
          throw thisErrorWillBeIgnored;
        }

        if (typeof element[0] !== "string") {
          throw thisErrorWillBeIgnored;
        }

        if (typeof element[1] !== "object") {
          throw thisErrorWillBeIgnored;
        }

        if (element[1].type === undefined) {
          throw thisErrorWillBeIgnored;
        }
      }

      this._logger.verbose(`[FSALCache] Loading shard from disk: ${shard}`);
      const shardContents = new Map<string, MDFileDescriptor | CodeFileDescriptor>(
        parsedData as Array<[string, MDFileDescriptor | CodeFileDescriptor]>,
      );
      this._data.set(shard, shardContents);
      return shardContents;
    } catch (err) {
      this._logger.info(`[FSALCache] Creating new shard: ${shard}`);
      const shardContents = new Map<string, MDFileDescriptor | CodeFileDescriptor>();
      this._data.set(shard, shardContents);
      return shardContents;
    }
  }

  _determineShard(key: string): string {
    return hash(key).toString().substring(0, 2);
  }
}
