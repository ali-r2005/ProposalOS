type Values = Record<string, unknown>;

const isValues = (value: unknown): value is Values => typeof value === "object" && value !== null && !Array.isArray(value);

/** Equal once saved: neither the order of the keys nor an undefined one counts. */
export function isSameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, index) => isSameValue(item, b[index]));
  if (!isValues(a) || !isValues(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => isSameValue(a[key], b[key]));
}

/**
 * Two people (or a person and an AI) changed the same proposal: `theirs` with
 * what `mine` changed since `base`. Where both changed the same value, mine stays.
 */
export function mergeChanges(base: Values, mine: Values, theirs: Values): Values {
  const merged: Values = { ...theirs };
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (isSameValue(base[key], mine[key])) continue;
    if (isValues(mine[key]) && isValues(theirs[key])) {
      merged[key] = mergeChanges(isValues(base[key]) ? base[key] : {}, mine[key], theirs[key]);
    } else merged[key] = mine[key];
  }
  return merged;
}
