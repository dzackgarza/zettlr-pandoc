import { createHash } from "crypto";
import type { Stats } from "fs";
import { readdir, readFile, stat } from "fs/promises";
import { z } from "zod";

/**
 * One lookup of a file or a directory: what was found when a figure or the
 * template was read. The figure is that of its files while each lookup holds.
 */
const inputLookupSchema = z.discriminatedUnion("lookup", [
  z.object({ lookup: z.literal("file"), path: z.string(), exists: z.boolean() }),
  z.object({
    lookup: z.literal("directory"),
    path: z.string(),
    exists: z.boolean(),
    entries: z.string(),
  }),
  z.object({ lookup: z.literal("read"), path: z.string(), sha1: z.string() }),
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

async function holds(lookup: InputLookup): Promise<boolean> {
  if (lookup.lookup === "file") {
    return (await isFile(lookup.path)) === lookup.exists;
  }
  if (lookup.lookup === "read") {
    return (
      (await isFile(lookup.path)) &&
      createHash("sha1")
        .update(await readFile(lookup.path))
        .digest("hex") === lookup.sha1
    );
  }
  if (!(await isDirectory(lookup.path))) {
    return !lookup.exists;
  }
  const recorded = lookup.entries === "" ? [] : lookup.entries.split("/");
  const entries = new Set(await readdir(lookup.path));
  return (
    lookup.exists &&
    recorded.length === entries.size &&
    recorded.every((entry) => entries.has(entry))
  );
}

/** Whether a new read of the files finds what each lookup recorded. */
export async function lookupsHold(lookups: readonly InputLookup[]): Promise<boolean> {
  // A file that disappears between two of its reads does not hold.
  const held = await Promise.all(
    lookups.map(async (lookup) => {
      try {
        return await holds(lookup);
      } catch (error) {
        if (isMissing(error)) {
          return false;
        }
        throw error;
      }
    }),
  );
  return held.every((value) => value);
}
