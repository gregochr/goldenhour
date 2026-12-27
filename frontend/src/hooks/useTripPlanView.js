import { useEffect, useMemo, useState } from 'react';
import { useClockBoundary } from './useClockBoundary.js';
import { useMapsApp } from './useMapsApp.js';
import { useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { useTripPlans } from '../context/TripPlanContext.jsx';
import { buildScoreIndex, buildSlotIndex } from '../utils/locationSheet.js';
import { planKey } from '../utils/tripPlanList.js';
import { isOpen, openFromMs, planInstants } from '../utils/tripPlanTime.js';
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

/** The nearest event first. */
function byEvent(a, b) {
  return (a.instants?.eventMs ?? Infinity) - (b.instants?.eventMs ?? Infinity) || a.plan.date.localeCompare(b.plan.date);
}

/**
 * The reader's plans still ahead of their events, nearest first, each with its places (their leave-by and directions) and
 * instants. Empty for a reader with none, a Lite reader and a rewound admin.
 *
 * @param {?Array} locations the enabled roster
 * @returns {{upcoming: object[], nowMs: number, scoreIndex: object, slotIndex: object}}
 */
export function useUpcomingPlans(locations) {
  useMapsApp(); // redraws the places' links when the maps app changes
  const { plans } = useTripPlans();
  const {
    scoreRows, scoresLoaded, loading, briefing, effectiveReachById, origin,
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
  // Re-render when the next of the plan's moments passes: it opens, falls back, or its event comes.
  const next = upcoming
    .flatMap((each) => (each.instants ? Object.values(each.instants) : []))
    .filter((ms) => ms > nowMs);
  useClockBoundary(next.length > 0 ? Math.min(...next) : null);
  return { upcoming, nowMs, scoreIndex, slotIndex };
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
    if (wanted) readUpdate(date, type, signature);
  }, [wanted, date, type, signature, readUpdate]);
}

/**
 * One plan's update, read once it can matter (the page is open, or the opening time has come), and again when the app
 * returns to the front or the plan's places change.
 *
 * @param {?object} entry one of {@code useUpcomingPlans}'s entries
 * @param {boolean} always read now (the page is open)
 * @param {number} nowMs
 * @returns {{answer: ?object, failed: boolean, opened: boolean, openFrom: ?number, retry: () => void}}
 */
export function usePlanUpdate(entry, always, nowMs) {
  const { updateFor } = useTripPlans();
  const [attempt, setAttempt] = useState(0);
  useUpdateRead(entry, always, nowMs, attempt);
  const retry = () => setAttempt((n) => n + 1);
  if (!entry) {
    return {
      answer: null, failed: false, opened: false, openFrom: null, retry,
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
    retry,
  };
}

/** The key the page holds its chosen plan under. */
export const entryKey = (entry) => planKey(entry.plan.date, entry.plan.type);
