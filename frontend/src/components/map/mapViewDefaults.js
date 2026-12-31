/**
 * The value each optional `MapView` prop takes when it is `undefined`, applied by `withDefaults`: `null`, `false`, `0`
 * and `''` survive. Every object and list here is one value for the life of the module, so a prop left out keeps its
 * identity from render to render and the map's memos stand. ⚠️ So none may be written to.
 *
 * <p>Four props have none: `locations` and `date`, which the parent must give, `autoEventType`, and `homeCoords`, whose
 * `undefined` ("not known yet") is not `null` ("none saved"). What each prop is: `MapView.propTypes.js`.
 */
import {
  EMPTY_DATES, NO_ASK_PICKS, NO_BIG_SEAS, NO_BRIEFING_SCORES, NO_HOT_TOPICS, NO_PAST_WINDOWS, NO_SEASONAL_FEATURES,
} from '../../utils/mapViewConstants.js';
import { NIGHTS_LOADING } from '../../hooks/useNights.js';

/** The dates the window control moves over, and the fetch of one older stored day. */
const DATES = {
  dateChoice: null,
  onSelectDate: null,
  forecastDates: EMPTY_DATES,
  pastSolarWindows: NO_PAST_WINDOWS,
  canLoadOlder: false,
  olderDayDate: null,
  emptyOlderDayDate: null,
  olderDayLoading: null,
  onLoadOlderDay: null,
};

/** What is served about the forecast: the field, the scores and the indexes read off the briefing. */
const FORECAST = {
  heat: null,
  briefingScores: NO_BRIEFING_SCORES,
  scoreIndex: null,
  slotIndex: null,
  scoresKnown: false,
  regionGlossIndex: null,
  regionBestIndex: null,
  regionVerdictIndex: null,
  shapedLeadIndex: null,
  tideAlignmentIndex: null,
  eclipseIndex: null,
  windowCardsByKey: null,
  baseLight: null,
};

/** The hot topics, the big-seas days, the season's features, the served nights and the reader's night interests. */
const TOPICS = {
  seasonalFeatures: NO_SEASONAL_FEATURES,
  bigSeas: NO_BIG_SEAS,
  hotTopics: NO_HOT_TOPICS,
  nights: NIGHTS_LOADING,
  interests: null,
};

/** Where the reader is planning from, how far they will go, and the reader's own tide choice and ratings. */
const READER = {
  origin: null,
  reachById: null,
  reachLens: null,
  reachMeasured: null,
  reachScope: null,
  driveLocked: false,
  mapTideMode: 'auto',
  saveTideMode: null,
  tideLocked: false,
  outcomeRatings: null,
  ratedCounts: null,
};

/** The ways onto the map and off it. */
const DOORS = {
  planHandoff: null,
  findPick: null,
  findOpen: false,
  onOpenList: null,
  onOpenSettings: null,
};

/** Ask PhotoCast. */
const ASK = {
  askPicks: NO_ASK_PICKS,
  askSelectedRank: null,
  onSelectAskPick: null,
  askWindow: null,
  askAnswerId: null,
  onAskContext: null,
  askOffered: false,
  askPhase: 'empty',
};

/** The pane the map is mounted in. */
const PANE = {
  resizeNonce: null,
  paneVisible: true,
  panelShown: true,
};

export const MAP_VIEW_DEFAULTS = Object.freeze({
  ...DATES, ...FORECAST, ...TOPICS, ...READER, ...DOORS, ...ASK, ...PANE,
});
