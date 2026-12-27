import { useEffect, useMemo, useState } from 'react';
import { useClockBoundary } from './useClockBoundary.js';
import { useMapsApp } from './useMapsApp.js';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { useTripPlans } from '../context/TripPlanContext.jsx';
import { buildScoreIndex, buildSlotIndex } from '../utils/locationSheet.js';
import { planKey } from '../utils/tripPlanList.js';
import {
  askWindow, isOpen, openFromMs, planInstants,
} from '../utils/tripPlanTime.js';
import { planPlaces } from '../utils/tripPlanPlaces.js';
import { ukDateStr } from '../utils/mapDates.js';
import { formatInstantUk } from '../utils/conversions.js';
import { appNow } from '../utils/rewind.js';

/**
 * Whether the plan's event has not come yet: by its own instant. With no instant it is not judged until the forecast has
 * settled, then by its day, and today's sunrise only while it is still morning in the UK.
 */
function stillAhead({ plan, instants }, { nowMs, today, settled }) {
  if (instants) return instants.eventMs > nowMs;
  if (!settled || plan.date < today) return false;
  if (plan.date > today || plan.type === 'SUNSET') return true;
  return Number(formatInstantUk(new Date(nowMs), { hour: '2-digit', hour12: false })) < 12;
}

/** The plan "How was it?" is asked about now: the latest event's, with a place still to open, or null. */
function askingNow(all, { nowMs, isOutcomeDone }) {
  const open = all.filter((each) => {
    const window = askWindow(each.plan, each.places);
    return window && nowMs >= window.fromMs && nowMs < window.untilMs
      && each.places.some((p) => p.location) && !isOutcomeDone(each.plan.date, each.plan.type);
  });
  return open.sort(byEvent).at(-1) ?? null;
}

/** The nearest event first. */
function byEvent(a, b) {
  return (a.instants?.eventMs ?? Infinity) - (b.instants?.eventMs ?? Infinity) || a.plan.date.localeCompare(b.plan.date);
}

/**
 * The reader's plans still ahead of their events, nearest first, each with its places (their leave-by and directions) and
 * instants. Empty for a reader with none, a Lite reader and a rewound admin.
 *
 * @param {?Array} locations the enabled roster
 * @returns {{upcoming: object[], asking: ?object, nowMs: number, scoreIndex: object, slotIndex: object,
 *           ready: boolean}} {@code asking} is the plan whose event has passed and whose "How was it?" is open;
 *           {@code ready} is true once the roster, the scores and the drive times have all arrived, so that no
 *           opening time is judged on half of them
 */
export function useUpcomingPlans(locations) {
  useMapsApp(); // redraws the places' links when the maps app changes
  const { plans, isOutcomeDone } = useTripPlans();
  const {
    scoreRows, scoresLoaded, loading, briefing, effectiveReachById, origin, reachSettled,
    scoresSettled,
  } = useWindowFirstBriefing();
  const wanted = plans.length > 0;
  const scoreIndex = useMemo(() => (wanted ? buildScoreIndex(scoreRows) : null), [wanted, scoreRows]);
  const slotIndex = useMemo(() => (wanted ? buildSlotIndex(briefing?.days) : null), [wanted, briefing]);
  const nowMs = appNow().getTime();
  const today = ukDateStr();
  const all = plans.map((plan) => {
    const places = planPlaces(plan, {
      locations, scoreIndex, slotIndex, reachById: effectiveReachById, away: Boolean(origin),
    });
    return { plan, places, instants: planInstants(places) };
  });
  const clock = { nowMs, today, settled: Boolean(scoresLoaded) || !loading };
  const upcoming = all.filter((each) => stillAhead(each, clock)).sort(byEvent);
  const asking = askingNow(all, { nowMs, isOutcomeDone });
  // Re-render when the next of the plan's moments passes: it opens, falls back, its event comes, or "How was it?"
  // starts or ends.
  const next = all
    .flatMap((each) => [
      ...(each.instants ? Object.values(each.instants) : []),
      ...Object.values(askWindow(each.plan, each.places) ?? {}),
    ])
    .filter((ms) => ms > nowMs);
  useClockBoundary(next.length > 0 ? Math.min(...next) : null);
  // The roster is an empty list until it arrives.
  const ready = Boolean(locations?.length) && scoresSettled !== false && reachSettled !== false;
  return { upcoming, asking, nowMs, scoreIndex, slotIndex, ready };
}

/** Whether the answer is about the places the plan holds now. */
function fits(data, plan) {
  if (!data) return false;
  const held = data.places.map((p) => p.locationId);
  return held.length === plan.locationIds.length && plan.locationIds.every((id) => held.includes(id));
}

/** Reads one plan's update when it is wanted, and again when anything in its signature changes. */
function useUpdateRead(entry, always, nowMs, attempt) {
  const { visit, saving, readUpdate } = useTripPlans();
  const plan = entry?.plan;
  const instants = entry?.instants;
  const pastNominal = Boolean(instants) && nowMs >= instants.nominalMs;
  const pastFallback = Boolean(instants) && nowMs >= instants.fallbackMs;
  const wanted = !saving && Boolean(plan) && (always || pastNominal);
  const signature = plan
    ? `${plan.locationIds.join(',')}|${visit}|${attempt}|${pastNominal}|${pastFallback}` : '';
  const date = plan?.date;
  const type = plan?.type;
  useEffect(() => {
    if (wanted) readUpdate(date, type, signature, visit);
  }, [wanted, date, type, signature, visit, readUpdate]);
}

/**
 * One plan's update, read once it can matter (the page is open, or the opening time has come), and again when the app
 * returns to the front or the plan's places change.
 *
 * @param {?object} entry one of {@code useUpcomingPlans}'s entries
 * @param {boolean} always read now (the page is open)
 * @param {number} nowMs
 * @returns {{answer: ?object, failed: boolean, opened: boolean, openFrom: ?number, readVisit: ?number,
 *           readFailed: boolean, retry: () => void}} {@code readVisit} is the return to the front the held answer (or failure) was read on
 */
export function usePlanUpdate(entry, always, nowMs) {
  const { updateFor } = useTripPlans();
  const [attempt, setAttempt] = useState(0);
  useUpdateRead(entry, always, nowMs, attempt);
  const retry = () => setAttempt((n) => n + 1);
  if (!entry) {
    return {
      answer: null, failed: false, opened: false, openFrom: null, readVisit: null, readFailed: false, retry,
    };
  }
  const { plan, instants } = entry;
  const held = updateFor(plan.date, plan.type);
  const answer = fits(held?.data, plan) ? held.data : null;
  return {
    answer,
    failed: !answer && Boolean(held?.failed),
    opened: isOpen(instants, answer, nowMs),
    openFrom: instants ? openFromMs(instants, nowMs) : null,
    readVisit: held?.visit ?? null,
    // The last read failed, whatever older answer is still held.
    readFailed: Boolean(held?.failed),
    retry,
  };
}

/** The key the page holds its chosen plan under. */
export const entryKey = (entry) => planKey(entry.plan.date, entry.plan.type);
