/**
 * @ignore
 * BEGIN HEADER
 *
 * Contains:        changedKeys
 * CVM-Role:        Utility Function
 * License:         GNU GPL v3
 *
 * Description:     The keys whose value differs between two maps. A field
 *                  that keeps values from outside the document uses it to
 *                  name the values that an update changed.
 *
 * END HEADER
 */

export function changedKeys<Value>(
  before: ReadonlyMap<string, Value>,
  after: ReadonlyMap<string, Value>,
  sameValue: (x: Value, y: Value) => boolean,
): string[] {
  if (before === after) {
    return [];
  }
  const changed: string[] = [];
  for (const [key, value] of after) {
    const old = before.get(key);
    if (old === undefined || !sameValue(old, value)) {
      changed.push(key);
    }
  }
  for (const key of before.keys()) {
    if (!after.has(key)) {
      changed.push(key);
    }
  }
  return changed;
}
