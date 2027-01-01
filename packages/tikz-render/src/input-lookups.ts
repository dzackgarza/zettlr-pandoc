import { createHash } from "crypto";
import type { Stats } from "fs";
import { readdir, readFile, stat } from "fs/promises";
import { z } from "zod";

/**
 * One lookup of a file or a directory: what was found when a figure or the
 * template was read. The figure is that of its files while each lookup holds.
 * `read` compares the content of a file, `stat` its size and its time of
 * modification.
 */
export const inputLookupSchema = z.discriminatedUnion("lookup", [
  z.object({ lookup: z.literal("file"), path: z.string(), exists: z.boolean() }),
  z.object({
    lookup: z.literal("directory"),
    path: z.string(),
    exists: z.boolean(),
    entries: z.string(),
  }),
  z.object({ lookup: z.literal("read"), path: z.string(), sha1: z.string() }),
  z.object({ lookup: z.literal("stat"), path: z.string(), stamp: z.string() }),
]);

export type InputLookup = z.infer<typeof inputLookupSchema>;

/** The lookups of the filter's record, one JSON object on each line. */
export function parseLookups(record: string): InputLookup[] {
  return record
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => inputLookupSchema.parse(JSON.parse(line)));
}

export function isMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}

async function found(target: string): Promise<Stats | undefined> {
  return await stat(target).catch((error: unknown) => {
    if (isMissing(error)) {
      return undefined;
    }
    throw error;
  });
}

export async function isFile(target: string): Promise<boolean> {
  return (await found(target))?.isFile() === true;
}

export async function isDirectory(target: string): Promise<boolean> {
  return (await found(target))?.isDirectory() === true;
}

/** What a new lookup of a path finds. A read that finds no file is the lookup of a missing one. */
export async function lookUp(kind: InputLookup["lookup"], target: string): Promise<InputLookup> {
  try {
    if (kind === "file") {
      return { lookup: kind, path: target, exists: await isFile(target) };
    }
    if (kind === "stat") {
      const stats = await found(target);
      return stats?.isFile() === true
        ? { lookup: kind, path: target, stamp: `${stats.mtimeMs}-${stats.size}` }
        : { lookup: "file", path: target, exists: false };
    }
    if (kind === "read") {
      return (await isFile(target))
        ? {
            lookup: kind,
            path: target,
            sha1: createHash("sha1")
              .update(await readFile(target))
              .digest("hex"),
          }
        : { lookup: "file", path: target, exists: false };
    }
    const exists = await isDirectory(target);
    const entries = exists ? (await readdir(target)).join("/") : "";
    return { lookup: kind, path: target, exists, entries };
  } catch (error) {
    if (isMissing(error)) {
      return { lookup: "file", path: target, exists: false }; // It went away meanwhile.
    }
    if (error instanceof Error && "code" in error) {
      return { lookup: "read", path: target, sha1: `error:${String(error.code)}` };
    }
    throw error;
  }
}

/** What a lookup found: two lookups of one kind and path have one value when they found the same. */
export function lookupValue(lookup: InputLookup): string {
  if (lookup.lookup === "read") {
    return lookup.sha1;
  }
  if (lookup.lookup === "stat") {
    return lookup.stamp;
  }
  if (!lookup.exists) {
    return "none";
  }
  return lookup.lookup === "file"
    ? "file"
    : `directory:${lookup.entries.split("/").sort().join("/")}`;
}

/** Whether a new read of the files finds what each lookup recorded. */
export async function lookupsHold(lookups: readonly InputLookup[]): Promise<boolean> {
  const held = await Promise.all(
    lookups.map(
      async (lookup) =>
        lookupValue(await lookUp(lookup.lookup, lookup.path)) === lookupValue(lookup),
    ),
  );
  return held.every((value) => value);
}
