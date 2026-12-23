/**
 * Fills in defaults as a destructuring signature would: only where the value is `undefined`. A spread is not the same,
 * because it keeps an explicit `undefined`.
 */
export default function withDefaults(props, defaults) {
  const filled = { ...props };
  Object.keys(defaults).forEach((key) => {
    if (filled[key] === undefined) filled[key] = defaults[key];
  });
  return filled;
}
