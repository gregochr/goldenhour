/**
 * Single source of truth for `LocationType` presentation and classification.
 *
 * <p>This lived in five copies: `MapView.LOCATION_TYPE_LABELS`,
 * `LocationTypeBadges.LOCATION_TYPE_META` (that component is since deleted as dead code, v1
 * retirement D4), the since-deleted `MarkerPopupContent.POPUP_LOC_TYPE_META`, `briefingDisplay.LOCATION_TYPE_ICONS`
 * (likewise since deleted) and `LocationManagementView.LOCATION_TYPES`, plus three open-coded type
 * predicates. Adding WOODLAND cost five hand-edits that nothing forced you to make, and the copies
 * had already drifted — `briefingDisplay` used 💧 for WATERFALL where the other four used 💦, and
 * the five did not agree on ordering.
 *
 * <p>The drift is silent by construction: every consumer either filters unknown types out or
 * falls back to the raw enum name, so a missing constant renders as nothing rather than throwing.
 *
 * <p>Keep this in step with `backend/.../entity/LocationType.java`.
 */

/**
 * Display metadata for every backend `LocationType` constant.
 *
 * <p>Order is the display order used everywhere a full list is rendered.
 */
export const LOCATION_TYPE_META = {
  LANDSCAPE: { label: 'Landscape', emoji: '🏔️' },
  WILDLIFE:  { label: 'Wildlife',  emoji: '🐾' },
  SEASCAPE:  { label: 'Seascape',  emoji: '🌊' },
  WOODLAND:  { label: 'Woodland',  emoji: '🌳' },
  WATERFALL: { label: 'Waterfall', emoji: '💦' },
  BLUEBELL:  { label: 'Bluebell',  emoji: '🌸' },
};

/**
 * Types shown as a permanent chip or badge.
 *
 * <p>BLUEBELL is deliberately absent, and this is the one place the distinction is enforced: a
 * bluebell site is a seasonal *subject*, not a kind of place, so a year-round badge would assert
 * a display that is only true for a few weeks. The map already treats it that way — it renders a
 * BLUEBELL filter chip only while `seasonalFeatures` reports the bloom is on. WOODLAND is present
 * because it is a structural, year-round fact about the site.
 *
 * <p>BLUEBELL still has metadata above, so it gets a proper label wherever it *is* surfaced (the
 * map's seasonal chip, the filter summary) rather than reading as a raw enum name.
 */
export const DISPLAY_TYPES = ['LANDSCAPE', 'WILDLIFE', 'SEASCAPE', 'WOODLAND', 'WATERFALL'];

/**
 * Types whose subject is the sky, and which may therefore go to the sky prompt.
 *
 * <p>Mirrors `LocationEntity.hasColourTypes()`. WOODLAND is deliberately ABSENT: a location under
 * a canopy has no sky to forecast. The backend records why — #347 added WOODLAND to that
 * predicate and silently undid V132, putting the woods straight back into the red-sky prompt on
 * clear mornings.
 */
export const SKY_SUBJECT_TYPES = ['LANDSCAPE', 'SEASCAPE', 'WATERFALL'];

/**
 * Location name → its {@code locationType}, from the enabled-locations roster.
 *
 * <p>Written twice before this existed — once for a retired grid's icons and once for
 * the drill-down's type control — from the same prop, with the same body.
 * Two copies of a join is how the five copies this module replaced started.
 *
 * <p>The value is passed through unchanged rather than normalised to an array, because the two
 * consumers disagree about the shape they want and both already cope: {@link locationTypeIcons}
 * and {@code spotTypes} each accept a bare string or an array.
 *
 * @param {Array} locations the enabled-locations roster, or null
 * @returns {Map<string, string[]|string>} name → its types
 */
export function buildLocationTypeMap(locations) {
  const map = new Map();
  for (const location of locations || []) {
    if (location?.name && location.locationType) map.set(location.name, location.locationType);
  }
  return map;
}

/**
 * Human label for a type, falling back to the raw enum name.
 *
 * <p>The fallback is deliberate: a backend constant this build has never heard of should read as
 * an unfamiliar word rather than vanish, so the gap is visible instead of silent.
 *
 * @param {string} type - a `LocationType` enum name.
 * @returns {string} the display label, or the input unchanged when unknown.
 */
export function locationTypeLabel(type) {
  return LOCATION_TYPE_META[type]?.label ?? type;
}

/**
 * Whether a location may be sent to the SKY prompt (the sunrise/sunset colour forecast).
 *
 * <p>Mirrors `LocationEntity.hasColourTypes()`, the gate `ForceSubmitBatchService`
 * filters on (the synchronous engine, the Prompt Test harness and the Model Test service did too,
 * before they were deleted) — including its rule that an untyped location counts.
 *
 * <p>Not interchangeable with the briefing's own candidacy test: "may this go to the sky prompt?"
 * and "is this a candidate for the briefing?" have different answers for a wood, and conflating
 * them is the bug the backend records at `LocationEntity.hasColourTypes()`.
 *
 * @param {string[]|null|undefined} types - the location's `locationType` array.
 * @returns {boolean} true when the location has a sky subject.
 */
export function isSkyPromptCandidate(types) {
  const list = types ?? [];
  if (list.length === 0) return true;
  return list.some((t) => SKY_SUBJECT_TYPES.includes(t));
}

/**
 * A location's subject tags as display WORDS, in the catalogue's own declared order.
 *
 * <p>Deliberately not {@code locationTypeIcons}, whose own doc reserves it for "compact grid rows
 * that have no room for a label": every caller here is prose — the place card's subtitle
 * ("Northumberland & Tyneside · Seascape") — where
 * a row of icons has nothing to read them by.
 *
 * @param {?string|?Array<string>} types the record's {@code locationType}
 * @returns {string[]} the display words, or empty
 */
export function subjectWordsOf(types) {
  const list = Array.isArray(types) ? types : (types == null ? [] : [types]);
  return DISPLAY_TYPES.filter((t) => list.includes(t)).map((t) => locationTypeLabel(t));
}

/**
 * Whether a location is a pure wildlife hide: it carries at least one type and every one of them is
 * WILDLIFE.
 *
 * <p>The client definition for "which places get a comfort forecast". It was written out as `types.length > 0 && types.every((t) => t ===
 * 'WILDLIFE')` in three places in `MapView.jsx` (the marker's colour, the stand-down exemption, the
 * rating floor's exemption) and once in the since-deleted `PromptTestView`, and it now also decides which locations
 * get a comfort forecast in place of a sky verdict (`MapCallout`). It
 * matches the backend's `LocationEntity.isWildlifeOnly()`, the predicate the hourly comfort job
 * selects on: a hide that is ALSO a landscape or seascape is a sky location and is not matched.
 * An untyped location is not a hide — the opposite of {@link isSkyPromptCandidate}, where untyped
 * counts as a sky candidate.
 *
 * <p>⚠️ **Change it in lockstep with `LocationEntity.isWildlifeOnly()` and
 * `WildlifeComfortRefreshJob`** (the backend rule that decides whose rows exist at all). It is NOT
 * `StartRunPanel`'s `isPureWildlife`, which is the broader backend `isPureWildlife` rule
 * (WILDLIFE+WOODLAND/BLUEBELL count) — two names, two sets.
 *
 * <p>Known DIVERGENT sites, deliberately left as they were (an untyped location counts as a hide at
 * both, since `[].every(...)` is true): `conversions.computeAutoSelection` and `MapView`'s
 * `getNextEventType`. Both only skip such a place when choosing a default solar event, so the
 * difference is invisible for any real, typed location.
 *
 * @param {?string|?Array<string>} types the record's {@code locationType}, array or bare string
 * @returns {boolean} true when the location is a pure wildlife hide
 */
export function isWildlifeOnly(types) {
  const list = Array.isArray(types) ? types : (types == null ? [] : [types]);
  return list.length > 0 && list.every((t) => t === 'WILDLIFE');
}

/**
 * Whether a place is ever forecast for an event: the server's own test ({@code supportsTargetType}). No light types,
 * or ALLDAY, is every event.
 *
 * @param {?string|?Array<string>} solarEventType the record's {@code solarEventType}
 * @param {string} eventType {@code SUNRISE} or {@code SUNSET}
 * @returns {boolean}
 */
export function forecastFor(solarEventType, eventType) {
  const types = [solarEventType ?? []].flat();
  return types.length === 0 || types.includes('ALLDAY') || types.includes(eventType);
}

/**
 * "Sunrise only" or "Sunset only" for a place never forecast for this sunrise or sunset, so never scored for it; null
 * for any other window, a place forecast for it, and a wildlife hide (which has no sky rating either way).
 *
 * @param {object} location the record's {@code solarEventType} and {@code locationType}
 * @param {string} eventType the window's kind
 * @returns {?string}
 */
export function oneLightWord(location, eventType) {
  if (eventType !== 'SUNRISE' && eventType !== 'SUNSET') return null;
  if (isWildlifeOnly(location?.locationType) || forecastFor(location?.solarEventType, eventType)) return null;
  return eventType === 'SUNRISE' ? 'Sunset only' : 'Sunrise only';
}
