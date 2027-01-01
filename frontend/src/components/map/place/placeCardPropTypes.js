import PropTypes from 'prop-types';

/**
 * The prop types every place-card parent shares: the phone card and the docked panel take the same props, and
 * `MapPlaceBody` reads the content ones.
 */
export const placeCardPropTypes = {
  /** The selected hot topics marking the place ({@code topicMarksFor}'s entry). */
  topicMarks: PropTypes.arrayOf(PropTypes.shape({ type: PropTypes.string.isRequired, name: PropTypes.string })),
  /** The served hot topics by window key ({@code buildTopicIndex}): which badges apply at this place. */
  topicIndex: PropTypes.instanceOf(Map),
  /** The night the aurora alert describes, and its level: that night's aurora chips follow the level. */
  chipAlertNight: PropTypes.string,
  chipAlertLevel: PropTypes.string,
  location: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    name: PropTypes.string.isRequired,
    lat: PropTypes.number.isRequired,
    lon: PropTypes.number.isRequired,
    regionName: PropTypes.string,
    subRegionName: PropTypes.string,
    bortleClass: PropTypes.number,
    tideType: PropTypes.arrayOf(PropTypes.string),
    locationType: PropTypes.oneOfType([PropTypes.string, PropTypes.arrayOf(PropTypes.string)]),
    /** The record's per-date forecasts: the per-window detail, the fallback rating and a hide's days. */
    forecastsByDate: PropTypes.instanceOf(Map),
    /** The drive point's own coordinates, when the place has one: the go button's destination under a measured drive. */
    drivePointLat: PropTypes.number,
    drivePointLon: PropTypes.number,
    /** The place's season ticks and what it is known for (place-highlights-plan): the Highlights block. */
    seasons: PropTypes.arrayOf(PropTypes.shape({ code: PropTypes.string.isRequired, note: PropTypes.string })),
    knownFor: PropTypes.string,
    /** Served true to a reader without Pro where the place has highlights: the block is a Pro door. */
    highlightsLocked: PropTypes.bool,
    /** The other places to park (parking-spots-plan): the card's own block. */
    parkingSpots: PropTypes.arrayOf(PropTypes.shape({
      name: PropTypes.string.isRequired,
      lat: PropTypes.number.isRequired,
      lon: PropTypes.number.isRequired,
      whenToUse: PropTypes.string,
      walkMinutes: PropTypes.number,
    })),
  }),
  rating: PropTypes.number,
  event: PropTypes.shape({
    id: PropTypes.string,
    kind: PropTypes.string,
    eventType: PropTypes.string,
    date: PropTypes.string,
    label: PropTypes.string,
    dayLabel: PropTypes.string,
    time: PropTypes.string,
    badges: PropTypes.array,
    /** A window that has gone (outcome-rating-plan.md §2 #2): hides Drive and Leave by. */
    past: PropTypes.bool,
  }),
  driveMinutes: PropTypes.number,
  distanceMiles: PropTypes.number,
  driveTo: PropTypes.string,
  /** The walk from the drive point the minutes are to: the leave-by allows for it. */
  walkMinutes: PropTypes.number,
  /** This window's tide fact for the place; null for a Lite reader and inland. */
  tideOnLight: PropTypes.shape({
    onTheLight: PropTypes.bool,
    aligned: PropTypes.bool,
    good: PropTypes.bool,
    fitPhrase: PropTypes.string,
    skyRating: PropTypes.number,
    slotRating: PropTypes.number,
  }),
  /** This window's served `EclipseSight` for this location. */
  eclipseSight: PropTypes.shape({
    moonAltAtMax: PropTypes.number,
    moonAzCardinal: PropTypes.string,
    moonset: PropTypes.string,
    moonrise: PropTypes.string,
    setsInShadow: PropTypes.bool,
    risesInShadow: PropTypes.bool,
  }),
  scoreIndex: PropTypes.object,
  slotIndex: PropTypes.object,
  scoresKnown: PropTypes.bool,
  ratingKnown: PropTypes.bool,
  ratingRetrying: PropTypes.bool,
  /** The map's own rating accessor for a solar row other than the one on screen: `(location, row) => ?number`. */
  ratingFor: PropTypes.func,
  /**
   * The place lies outside the reader's sub-regions (the server's served list; sub-regions-plan S5a-3): the
   * unrated verdict slot says so instead of "Not rated" or "Not scored yet". False for everyone else.
   */
  outsidePicks: PropTypes.bool,
  /**
   * The selected window card's served pick ({@code card.pick}; null for a Lite reader, an away origin that scoped it
   * out, a night or a past window). When it names THIS place the body carries "Why it's the best bet".
   */
  pick: PropTypes.shape({
    kind: PropTypes.oneOf(['best', 'also']),
    locationId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    locationName: PropTypes.string,
  }),
  regionGlossIndex: PropTypes.object,
  evRows: PropTypes.array,
  astroConditionsByDate: PropTypes.instanceOf(Map),
  auroraResultsByDate: PropTypes.instanceOf(Map),
  pendingNightRowIds: PropTypes.instanceOf(Set),
  /** A hide's served hourly comfort rows for the active window's date. */
  hourlyRows: PropTypes.arrayOf(PropTypes.object),
  /** A wildlife hide's card when the tab has no map event at all. */
  dayMode: PropTypes.bool,
  /** The instant "the rest of today" is measured from; tests inject it. */
  now: PropTypes.instanceOf(Date),
  /** Chooses a window: `(row, {keepFilters})`. */
  onSelectEv: PropTypes.func,
  onClose: PropTypes.func,
  /** The reader's role: the rating block, and the Pro figures. */
  userRole: PropTypes.string,
  /** The served alert level for this place on the aurora night on screen. */
  auroraAlertLevel: PropTypes.string,
  /** True on a travel day. */
  travelDay: PropTypes.bool,
  /** The travel days, so another window's cell can say it too. */
  travelRanges: PropTypes.array,
  /** The High-water row's lead copy (`bigSeasCopy().lead`); drawn on that row only, null elsewhere. */
  highWaterLead: PropTypes.string,
  /** `useOutcomeRatings`'s return value, or null. */
  ratings: PropTypes.shape({
    loaded: PropTypes.bool,
    covers: PropTypes.func,
    mine: PropTypes.instanceOf(Map),
    saving: PropTypes.instanceOf(Set),
    saveError: PropTypes.instanceOf(Set),
    rate: PropTypes.func,
    clearSaveError: PropTypes.func,
  }),
};
