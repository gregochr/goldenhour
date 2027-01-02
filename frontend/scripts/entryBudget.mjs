// The gzip size limit on the first-load closure (the files index.html references), read by
// check-entry-closure.mjs. To raise or lower it, see docs/engineering/reference/dev-and-testing.md,
// "The entry size limit".

/**
 * Ceilings in gzip bytes, from clean `npm ci` builds (1 KB = 1024 bytes). JS: 276,415 bytes measured
 * 2026-12-27, plus 3 KB. CSS: 45,659 bytes measured 2026-12-27 after the map view's rules moved out of
 * the entry sheet (`src/map.css`), plus 1 KB. CSS raised 256 bytes on 2026-12-31 for This week's lane
 * labels, the "+N more" button and the warning line, which draw on the first screen and so cannot be lazy.
 */
export const ENTRY_CEILINGS = { js: 279487, css: 46939 };

const LARGEST_SHOWN = 3;

/** 'js' or 'css' by extension; anything else has no ceiling, so it is refused rather than ignored. */
function kindOf(name) {
  if (name.endsWith('.js')) return 'js';
  if (name.endsWith('.css')) return 'css';
  throw new Error(`${name}: no size ceiling for this kind of file; give it one in scripts/entryBudget.mjs`);
}

/** Gzip bytes per kind of `[{ name, gzip }]`. */
export function totalsByKind(files) {
  const totals = { js: 0, css: 0 };
  for (const file of files) totals[kindOf(file.name)] += file.gzip;
  return totals;
}

/** One breach per kind whose total is over its ceiling (at the ceiling passes); empty when all fit. */
export function overCeiling(files, ceilings) {
  const totals = totalsByKind(files);
  return Object.keys(totals)
    .filter((kind) => totals[kind] > ceilings[kind])
    .map((kind) => ({
      kind,
      size: totals[kind],
      ceiling: ceilings[kind],
      over: totals[kind] - ceilings[kind],
      largest: files
        .filter((file) => kindOf(file.name) === kind)
        .sort((a, b) => b.gzip - a.gzip)
        .slice(0, LARGEST_SHOWN),
    }));
}
