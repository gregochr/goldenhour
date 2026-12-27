/**
 * Fills in defaults as a destructuring signature would: only where the value is `undefined`, so `null`, `false` and `0`
 * survive. Spreading the props over the defaults is not the same, because an explicit `undefined` would win.
 *
 * @param {object} props what was passed; left unchanged
 * @param {object} defaults the value each prop takes when it is `undefined`
 * @returns {object} a copy of `props` with the defaults applied
 */
export default function withDefaults(props, defaults) {
  const filled = { ...props };
  Object.keys(defaults).forEach((key) => {
    if (filled[key] === undefined) filled[key] = defaults[key];
  });
  return filled;
}
