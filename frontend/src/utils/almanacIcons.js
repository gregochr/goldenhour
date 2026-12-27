/*
 * Which TopicIcon (components/map/TopicIcon.jsx) an almanac entry, a coincidence line or a Further ahead filter chip
 * draws. Presentation only, in the same class as topicPalette.js: it maps a served key (`type`, `family`) or a client
 * chip id to a picture and derives nothing. The icons are the hot-topic types' line icons; the almanac's wire types
 * are lowercase and differ from them (`nlc-season` is NLC), so the map is explicit. Lanes carry the uppercase
 * HotTopic type and call TopicIcon directly, never this module.
 */

/** Almanac wire type (ComingUpAssembler TYPE_*) to the TopicIcon type. A solstice reads as an equinox: the same kind of date. */
const ICON_BY_WIRE_TYPE = Object.freeze({
  'spring-tide': 'SPRING_TIDE',
  'king-tide': 'KING_TIDE',
  meteor: 'METEOR',
  supermoon: 'SUPERMOON',
  equinox: 'EQUINOX',
  solstice: 'EQUINOX',
  'nlc-season': 'NLC',
  eclipse: 'ECLIPSE',
  'lunar-eclipse': 'LUNAR_ECLIPSE',
});

/** The served families (ComingUpAssembler serves only these), as a fallback when a type has no icon of its own. */
const ICON_BY_FAMILY = Object.freeze({
  coastal: 'SPRING_TIDE',
  'night-sky': 'METEOR',
  'sun-moon': 'SUPERMOON',
  eclipse: 'ECLIPSE',
});

/** Further ahead's filter chips (utils/comingUpFeed.js ids) each use a representative topic's icon; All has none. */
const ICON_BY_CHIP = Object.freeze({
  coastal: 'SPRING_TIDE',
  'night-sky': 'METEOR',
  'sun-moon': 'SUPERMOON',
  'air-dust': 'DUST',
});

/** The family a Met Office warning entry carries; it keeps its own tile, so it never resolves to an icon here. */
const WARNING = 'warning';

/**
 * The TopicIcon type for an almanac entry or coincidence line: its own served `type` first, else its served `family`.
 * A warning (family `warning`) resolves to null so it keeps its level-coloured tile.
 *
 * @param {?{type?: string, family?: string}} item a served entry or coincidence line
 * @returns {?string} a TopicIcon type, or null
 */
export function almanacIconType(item) {
  if (item?.family === WARNING) return null;
  const byType = Object.hasOwn(ICON_BY_WIRE_TYPE, item?.type ?? '') ? ICON_BY_WIRE_TYPE[item.type] : null;
  if (byType) return byType;
  return Object.hasOwn(ICON_BY_FAMILY, item?.family ?? '') ? ICON_BY_FAMILY[item.family] : null;
}

/**
 * The TopicIcon type for a Further ahead filter chip.
 *
 * @param {?string} chipId a chip id from utils/comingUpFeed.js
 * @returns {?string} a TopicIcon type, or null (All, or an unknown id)
 */
export function chipIconType(chipId) {
  return Object.hasOwn(ICON_BY_CHIP, chipId ?? '') ? ICON_BY_CHIP[chipId] : null;
}
