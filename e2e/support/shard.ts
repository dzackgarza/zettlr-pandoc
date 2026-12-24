/**
 * The spec files of one shard of a run. Each file is in one shard, and the
 * order in which the files are given has no effect: two jobs of one workflow
 * that list the files in another order still divide them.
 *
 * @param   shard  The shard as `<index>/<count>`, from `1/<count>`.
 */
export function filesOfShard(files: string[], shard: string): string[] {
  const parts = /^(\d+)\/(\d+)$/.exec(shard);
  if (parts === null) {
    throw new Error(`run-lanes: give the shard as <index>/<count>, not ${shard}`);
  }
  const index = Number(parts[1]);
  const count = Number(parts[2]);
  if (count < 1 || index < 1 || index > count) {
    throw new Error(`run-lanes: the shard ${shard} is not one of 1/${count} to ${count}/${count}`);
  }
  return [...files].sort().filter((_, position) => position % count === index - 1);
}
