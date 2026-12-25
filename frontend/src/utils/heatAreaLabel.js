/**
 * Area-name tables for the thumbnail's region labels (field-geography plan §2.4), keyed in the
 * {@link plainName} form — <b>not</b> in the form the payload serves.
 *
 * <p>⚠️ <b>That distinction is the bug this comment used to hide.</b> Production serves
 * `The Lake District` / `The Yorkshire Dales` / `North York Moors & Coast` /
 * `Northumberland & Tyneside`, and all four of the local seed's regions carry an article or a
 * conjunct too (`scripts/dev-seed-locations.sh`). The tables were authored without either, so
 * every production lookup missed — and the fallback that caught them is not the harmless degrade
 * this comment once claimed: the tiny set keeps only the FIRST word, so both Lakes and Dales
 * rendered as the single word `The` on every phone-width card, and the Moors as `York`.
 *
 * <p>{@link areaLabel} now tries the served name first and its plain form second, so the table is
 * reached whichever way a region is named. Two of the seed's four regions reach it and two still
 * degrade through the fallback, which leaves a local session exercising both paths.
 *
 * <p>Production regions are DB-managed via the Admin UI and {@code RegionService.setName} makes
 * renames routine (V137 exists to clean up after one) — this table is deliberately
 * non-authoritative and WILL drift. It is a styling nicety over the derivation rule below, never a
 * registry, which is why the fix above went into the lookup rather than into these keys.
 */
export const AREA_FULL = {
  Northumberland: 'Northumberland',
  'North Pennines': 'North Pennines',
  'North York Moors': 'North York Moors',
  'Lake District': 'Lake District',
  'Yorkshire Dales': 'Yorkshire Dales',
  Borders: 'Borders',
  'Peak District': 'Peak District',
};
/** @see AREA_FULL */
export const AREA_TINY = {
  Northumberland: 'Northumb.',
  'North Pennines': 'Pennines',
  'North York Moors': 'N Y Moors',
  'Lake District': 'Lakes',
  'Yorkshire Dales': 'Dales',
  Borders: 'Borders',
  'Peak District': 'Peak',
};

/**
 * The drawn width, in px, under which a thumbnail's region labels take {@link AREA_TINY} rather
 * than {@link AREA_FULL} — the well's own {@code clientWidth}, the same measurement the paint pass
 * reads. Strict: exactly 215 takes the full set.
 */
export const TINY_NAME_WIDTH = 215;

/**
 * The three name patterns {@link plainName} and {@link areaLabel} use, built per call.
 *
 * <p>They are built inside a function, not held as module constants: a literal evaluated once at import is a
 * static initialiser the mutation run cannot exercise per test, and this runs once per card render, so the
 * cost is nil.
 *
 * @returns {{article: RegExp, directional: RegExp, conjunct: RegExp}} the patterns
 */
function areaPatterns() {
  return {
    /**
     * A leading definite article, dropped by {@link plainName} — and so, transitively, by the tiny
     * fallback that derives from it.
     *
     * <p>Only `the`. `A`/`An` are left out because no region in this roster or any plausible successor
     * begins with one, and `A` in particular is as likely to be part of a real name as an article. The
     * narrower the drop list, the less it can misfire.
     */
    article: /^the$/i,

    /** A leading directional dropped from an unmapped region's tiny-set fallback. @see areaLabel */
    directional: /^(north|south|east|west)$/i,

    /**
     * A trailing `& Coast` / `and Tyneside` conjunct, dropped by {@link plainName}.
     *
     * <p>An appended second area narrows the region's SCOPE — `North York Moors & Coast` is the Moors
     * entry with the coast added — and the head alone is what a 175px thumbnail has room for. ⚠️ That
     * is a WIDTH argument and it expires with the width, which is why {@link areaLabel} spends this
     * ONLY on the tiny table. The conjunct half is not noise: V137 renamed these regions precisely so
     * the name would follow the roster ("to a user in South Shields a region called 'Northumberland'
     * reads as somewhere else"), so dropping it at full width — where there is room, and where the Map
     * tab prints the served name verbatim — would be discarding the thing that migration added.
     *
     * <p>⚠️ <b>{@link plainName} TRIMS before applying this, and that is the whole guard against it
     * eating a name.</b> Untrimmed, ` & Coast` matches from index 0 and reduces to the empty string —
     * and an empty label is not a short label, it is a MISSING one: the placement pass skips a
     * zero-measured candidate, so the region silently loses its name, the §2.4 outcome this fallback
     * exists to prevent. The pattern takes ONE space before the conjunction (`\s+` there backtracks super-linearly),
     * so {@link plainName} trims the end again after it. Trimmed, the pattern cannot match a name-final conjunction at all, since the
     * `\s` after it would have to be trailing whitespace that no longer exists. This carried a `\S`
     * as a second guard on that same case; it was removed because, after the trim, no input
     * distinguishes it (swept over every head/separator/tail combination), and an unreachable guard
     * with a paragraph claiming necessity sends the next reader hunting for a test that cannot exist.
     */
    conjunct: /\s(?:&|and)\s[\s\S]*$/i,
  };
}

/**
 * A served region name reduced to the form {@link AREA_FULL}/{@link AREA_TINY} are keyed in —
 * leading article and trailing conjunct removed, nothing else touched.
 *
 * <p>⚠️ <b>This exists because keying the tables on the served names alone is what broke.</b> The
 * tables hold `Lake District`; the payload says `The Lake District`; the lookup missed, and the
 * tiny fallback's "keep the first word" rule turned it into `THE`. Re-keying the tables to the
 * served spelling would have fixed exactly today's four names and re-broken on the next admin
 * rename — the table's own doc comment says it WILL drift — so the lookup is what gives instead.
 *
 * <p>The article drop is here rather than in the fallback alone because the table is the surface
 * that carries the CURATED short name (`LAKES`, `DALES`); a fallback-only fix would have produced
 * the merely-tolerable `LAKE`/`YORKSHIRE` and left the curation unreachable.
 *
 * @param {string} regionName the region name as served
 * @returns {string} the plain form, or `''` for a null/blank name
 */
export function plainName(regionName) {
  // TRIM FIRST — see the conjunct pattern's own note; it is the only thing stopping a leading ` & Coast` from
  // matching at index 0 and reducing the whole name to ''.
  const { article, conjunct } = areaPatterns();
  const words = String(regionName ?? '').trim().replace(conjunct, '').trimEnd().split(/\s+/);
  if (words.length > 1 && article.test(words[0])) words.shift();
  return words.join(' ');
}

/**
 * One region's label, in the size table {@code tiny} selects.
 *
 * <p>Looked up twice — the served name first, so an exact table entry always wins, then
 * {@link plainName}'s reduction, which is what reaches the curated short name for every region
 * the payload happens to article- or conjunct-qualify.
 *
 * <p>⚠️ <b>The second lookup is TINY-ONLY, and that is load-bearing.</b> Every {@link AREA_FULL}
 * value is exactly its own key — the full table carries no curation at all — so a plain
 * lookup there could never return anything the fallback would not, and could only return something
 * SHORTER. Wiring it up on both tables (the first cut of this fix did) silently retitled
 * `Northumberland & Tyneside` as `Northumberland` on every full-width card: half the name dropped
 * where there was room for it, and a fresh disagreement with the Map tab, which renders the served
 * name verbatim (`MapLabels.jsx`). The curation this reduction exists to reach lives in
 * {@link AREA_TINY} alone.
 *
 * <p>The two fallbacks are deliberately different shapes. The full set falls back to the
 * name unchanged — always legible, if long. The tiny set does NOT take that fallback:
 * a long name at under {@link TINY_NAME_WIDTH} fails {@code placeWithNudges} outright and the
 * region silently loses its label, so the tiny fallback derives a short one instead — from the
 * PLAIN name, drop leading directionals, keep the first remaining word. The drop
 * loops rather than stepping once, so `North West Highlands` reaches `Highlands` rather than
 * stopping on `West`; it always leaves one word standing, so a region named only `North` keeps it.
 *
 * <p>Warns once per miss, dev-mode only, so a rename or roster growth surfaces at the next local
 * session rather than as an unlabeled blob (§2.4's three guards). ⚠️ It did not catch the defect
 * this function was rewritten for, and could not have: `import.meta.env.DEV` is false in a
 * production build, so no reader's console ever saw it, and a local session runs the SEEDED
 * roster rather than production's names. It is a local tripwire against the local catalogue, not
 * a monitor of the real one, and it does not discharge the table's drift on its own.
 *
 * @param {string} regionName the region name as served
 * @param {boolean} tiny whether this card drew under {@link TINY_NAME_WIDTH}
 * @returns {string} the label text
 */
export function areaLabel(regionName, tiny) {
  const table = tiny ? AREA_TINY : AREA_FULL;
  // Own-property reads: region names are admin-authored, so a region named `constructor` would
  // otherwise resolve to `Object.prototype`'s member and hand React a function to render.
  const entry = (key) => (Object.hasOwn(table, key) ? table[key] : null);
  const plain = plainName(regionName);
  const known = entry(regionName) ?? (tiny ? entry(plain) : null);
  if (known) return known;
  if (import.meta.env.DEV) {
    console.warn(
      `WindowFirstHeatStrip: no area-name mapping for region "${regionName}" (nor for its plain `
      + `form "${plain}") — falling back. Regions are DB-managed and renamed routinely; this `
      + 'table is a styling nicety, not a registry (field-geography plan §2.4).',
    );
  }
  if (!tiny) return String(regionName ?? '');
  // `plain` is single-space joined, so a plain split gives its words.
  const words = plain.split(' ');
  const { directional } = areaPatterns();
  while (words.length > 1 && directional.test(words[0])) words.shift();
  return words[0] ?? '';
}
