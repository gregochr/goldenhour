import { EMPTY_DATES } from '../mapViewConstants.js';
import { NO_PAST_WINDOWS } from '../mapViewConstants.js';
import { NO_ASK_PICKS } from '../mapViewConstants.js';
import { NO_BIG_SEAS } from '../mapViewConstants.js';
import { NO_HOT_TOPICS } from '../mapViewConstants.js';

/** A default, taken only for undefined, as a parameter default is. */
const or = (value, fallback) => (value === undefined ? fallback : value);

/** Prototype: MapView's prop defaults. */
export function withMapDefaults(props) {
  return {
    locations: props.locations,
    date: props.date,
    onSelectDate: or(props.onSelectDate, null),
    forecastDates: or(props.forecastDates, EMPTY_DATES),
    pastSolarWindows: or(props.pastSolarWindows, NO_PAST_WINDOWS),
    autoEventType: props.autoEventType,
    briefingScores: or(props.briefingScores, new Map()),
    seasonalFeatures: or(props.seasonalFeatures, []),
    homeCoords: props.homeCoords,
    origin: or(props.origin, null),
    onOpenSettings: or(props.onOpenSettings, null),
    resizeNonce: or(props.resizeNonce, null),
    paneVisible: or(props.paneVisible, true),
    heat: or(props.heat, null),
    mapTideMode: or(props.mapTideMode, 'auto'),
    saveTideMode: or(props.saveTideMode, null),
    scoreIndex: or(props.scoreIndex, null),
    slotIndex: or(props.slotIndex, null),
    scoresKnown: or(props.scoresKnown, false),
    regionGlossIndex: or(props.regionGlossIndex, null),
    regionBestIndex: or(props.regionBestIndex, null),
    regionVerdictIndex: or(props.regionVerdictIndex, null),
    shapedLeadIndex: or(props.shapedLeadIndex, null),
    tideAlignmentIndex: or(props.tideAlignmentIndex, null),
    eclipseIndex: or(props.eclipseIndex, null),
    reachById: or(props.reachById, null),
    planHandoff: or(props.planHandoff, null),
    askPicks: or(props.askPicks, NO_ASK_PICKS),
    askSelectedRank: or(props.askSelectedRank, null),
    onSelectAskPick: or(props.onSelectAskPick, null),
    askWindow: or(props.askWindow, null),
    askAnswerId: or(props.askAnswerId, null),
    onAskContext: or(props.onAskContext, null),
    askOffered: or(props.askOffered, false),
    tideLocked: or(props.tideLocked, false),
    driveLocked: or(props.driveLocked, false),
    reachLens: or(props.reachLens, null),
    reachMeasured: or(props.reachMeasured, null),
    reachScope: or(props.reachScope, null),
    askPhase: or(props.askPhase, 'empty'),
    panelShown: or(props.panelShown, true),
    outcomeRatings: or(props.outcomeRatings, null),
    ratedCounts: or(props.ratedCounts, null),
    canLoadOlder: or(props.canLoadOlder, false),
    olderDayDate: or(props.olderDayDate, null),
    emptyOlderDayDate: or(props.emptyOlderDayDate, null),
    olderDayLoading: or(props.olderDayLoading, null),
    onLoadOlderDay: or(props.onLoadOlderDay, null),
    bigSeas: or(props.bigSeas, NO_BIG_SEAS),
    hotTopics: or(props.hotTopics, NO_HOT_TOPICS),
    findPick: or(props.findPick, null),
    findOpen: or(props.findOpen, false),
    windowCardsByKey: or(props.windowCardsByKey, null),
    onOpenList: or(props.onOpenList, null),
    baseLight: or(props.baseLight, null),
  };
}
