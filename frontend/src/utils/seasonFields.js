/**
 * The location forms' season ticks and "Known for" words (docs/engineering/place-highlights-plan.md section 4). A
 * request that leaves a field out leaves it alone on the server; an empty list or a blank clears it.
 */

export const MAX_SEASON_NOTE = 90;
export const MAX_KNOWN_FOR = 200;

/** The ticks as they are sent: by code, a blank note as none. */
export function sentSeasons(seasons) {
  return (seasons ?? [])
    .map((tick) => ({ code: tick.code, note: (tick.note ?? '').trim() || null }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

/** A stored location's ticks and words as the edit form holds them, with what the server holds. */
export function storedSeasonFields(loc) {
  const seasons = (loc.seasons ?? []).map((tick) => ({ code: tick.code, note: tick.note ?? '' }));
  return {
    seasons,
    seasonsBaseline: sentSeasons(seasons),
    knownFor: loc.knownFor ?? '',
    knownForBaseline: (loc.knownFor ?? '').trim(),
  };
}

/** The edit save's fields: each only when it differs from what the server holds. */
export function seasonPayload(values) {
  const fields = {};
  const seasons = sentSeasons(values.seasons);
  if (JSON.stringify(seasons) !== JSON.stringify(values.seasonsBaseline ?? [])) fields.seasons = seasons;
  const knownFor = (values.knownFor ?? '').trim();
  if (knownFor !== (values.knownForBaseline ?? '')) fields.knownFor = knownFor;
  return fields;
}

/** The add request's fields: only what was filled in. */
export function newSeasonPayload(form) {
  const seasons = sentSeasons(form.seasons);
  const knownFor = (form.knownFor ?? '').trim();
  return { ...(seasons.length > 0 ? { seasons } : {}), ...(knownFor ? { knownFor } : {}) };
}

/** The baselines after a save that sent these values. */
export function savedSeasonBaselines(sent) {
  return { seasonsBaseline: sentSeasons(sent.seasons), knownForBaseline: (sent.knownFor ?? '').trim() };
}
