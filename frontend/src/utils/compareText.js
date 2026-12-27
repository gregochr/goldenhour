/**
 * The order the default `Array.prototype.sort` uses, named so a sort can say it: each value as text, compared by
 * UTF-16 code unit. Not `localeCompare`, which orders capitals, digits and accents differently. `undefined` never
 * reaches a comparer (the sort puts it last itself).
 *
 * @param {*} a
 * @param {*} b
 * @returns {-1|0|1}
 */
export function compareText(a, b) {
  const x = String(a);
  const y = String(b);
  if (x < y) return -1;
  return x > y ? 1 : 0;
}
