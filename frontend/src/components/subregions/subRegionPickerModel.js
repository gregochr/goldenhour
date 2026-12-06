/** The reason an unchosen row gives at the limit (handoff A1, verbatim). */
export function limitLine(limit) {
  return `Choose up to ${limit} — remove one to swap.`;
}

/** What an unchosen row says when the reader may only remove picks (over a lowered limit). */
const REMOVALS_ONLY_LINE = 'Remove sub-regions to get within the limit. You can add again after saving.';

/**
 * The reason line the picker shows when adds are blocked.
 *
 * @param {boolean} removalsOnly the over-limit case
 * @param {number} limit the most that may be chosen
 * @returns {string}
 */
export function hintTextFor(removalsOnly, limit) {
  return removalsOnly ? REMOVALS_ONLY_LINE : limitLine(limit);
}

/** "12 locations · Berwick Pier, Lindisfarne Castle" (the API sends up to two examples, alphabetically). */
export function rowMeta(option) {
  const count = `${option.locationCount} ${option.locationCount === 1 ? 'location' : 'locations'}`;
  return option.exampleLocations?.length ? `${count} · ${option.exampleLocations.join(', ')}` : count;
}

/**
 * The regions that start open: those holding a chosen (or pre-chosen, suggested) sub-region.
 *
 * @param {Array<{regionId: number, subRegions: Array<{areaId: number}>}>} options
 * @param {Set<number>} chosen
 * @returns {Set<number>}
 */
export function initialOpenRegions(options, chosen) {
  return new Set(
    options.filter((r) => r.subRegions.some((s) => chosen.has(s.areaId))).map((r) => r.regionId),
  );
}

/**
 * Indexes the options by sub-region id, and maps each sub-region id to its region id.
 *
 * @param {Array<{regionId: number, subRegions: Array<{areaId: number}>}>} options
 * @returns {{byId: Map<number, object>, regionOf: Map<number, number>}}
 */
export function indexOptions(options) {
  const byId = new Map();
  const regionOf = new Map();
  for (const region of options) {
    for (const option of region.subRegions) {
      byId.set(option.areaId, option);
      regionOf.set(option.areaId, region.regionId);
    }
  }
  return { byId, regionOf };
}

/**
 * A copy of the open set with one region flipped.
 *
 * @param {Set<number>} prev
 * @param {number} regionId
 * @returns {Set<number>}
 */
export function flipRegion(prev, regionId) {
  const next = new Set(prev);
  if (next.has(regionId)) next.delete(regionId); else next.add(regionId);
  return next;
}

/**
 * What activating a row does: the new chosen ids to report (or null for none) and the nudge to show (or null).
 *
 * @param {number} areaId
 * @param {object} ctx
 * @param {boolean} ctx.read
 * @param {Set<number>} ctx.chosen
 * @param {Set<number>} ctx.locked
 * @param {string} ctx.lockedReason
 * @param {boolean} ctx.addsBlocked
 * @param {string} ctx.hintText
 * @param {number[]} ctx.value
 * @returns {{next: number[]|null, nudge: {areaId: number, text: string}|null}}
 */
export function toggleOutcome(areaId, ctx) {
  const { read, chosen, locked, lockedReason, addsBlocked, hintText, value } = ctx;
  if (read) return { next: null, nudge: null };
  if (chosen.has(areaId)) {
    if (!locked.has(areaId)) return { next: value.filter((id) => id !== areaId), nudge: null };
    return { next: null, nudge: lockedReason ? { areaId, text: lockedReason } : null };
  }
  if (addsBlocked) return { next: null, nudge: { areaId, text: hintText } };
  return { next: [...value, areaId], nudge: null };
}

/**
 * Whether a row is inert (aria-disabled).
 *
 * @param {{read: boolean, isLocked: boolean, isChosen: boolean, addsBlocked: boolean}} s
 * @returns {boolean}
 */
export function isRowBlocked({ read, isLocked, isChosen, addsBlocked }) {
  return read || isLocked || (!isChosen && addsBlocked);
}

/**
 * The id of the line that describes a row, or undefined.
 *
 * @param {{read: boolean, isLocked: boolean, isChosen: boolean, addsBlocked: boolean,
 *   lockedReason: string, limitId: string, lockedId: string}} s
 * @returns {string|undefined}
 */
export function describedByFor({ read, isLocked, isChosen, addsBlocked, lockedReason, limitId, lockedId }) {
  if (!read && !isChosen && addsBlocked) return limitId;
  if (isLocked && lockedReason) return lockedId;
  return undefined;
}

/** A chip's classes: plain padding when it has no remove button. */
export function chipClass(plain) {
  return `inline-flex items-center gap-1 rounded-full border border-plex-border bg-plex-surface-light py-1 text-xs text-plex-text ${
    plain ? 'px-3' : 'pl-3 pr-1'
  }`;
}

/** The checkbox's drawn box. */
export function boxClass({ isChosen, read, isLocked, blocked }) {
  const base = 'flex w-[18px] h-[18px] shrink-0 items-center justify-center rounded-badge border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-plex-gold';
  if (isChosen) {
    const fill = read || isLocked
      ? 'bg-plex-text-secondary border-plex-text-secondary'
      : 'bg-plex-text border-plex-text';
    return `${base} ${fill} text-plex-bg`;
  }
  return `${base} border-plex-border-light ${blocked ? 'border-dashed' : ''}`;
}

/** The row label's cursor. */
export function labelClass(blocked) {
  return `flex min-h-14 items-center gap-3 px-3 py-2 ${blocked ? 'cursor-default' : 'cursor-pointer'}`;
}

/** The sub-region name's colour: muted when an unchosen row is blocked. */
export function nameClass(isChosen, blocked) {
  return `text-sm ${!isChosen && blocked ? 'text-plex-text-muted' : 'text-plex-text'}`;
}
