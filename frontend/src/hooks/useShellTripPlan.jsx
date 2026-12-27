import { useEffect } from 'react';
import TripPlanPage from '../components/plan/TripPlanPage.jsx';
import TripPlanStrip from '../components/plan/TripPlanStrip.jsx';
import { useTripPlans } from '../context/TripPlanContext.jsx';
import usePlanAutoOpen from './usePlanAutoOpen.js';
import { entryKey, usePlanUpdate, useUpcomingPlans } from './useTripPlanView.js';
import { headlineFor, howWasWords, stripLines } from '../utils/tripPlanWords.js';
import { stampWords } from '../utils/movedWords.js';
import { ukDateStr } from '../utils/mapDates.js';
import { focusMain } from '../utils/focusReturn.js';

// Whichever strip can take focus: This week's is inert while the map is open, and the map's is hidden while it is shut.
const stripButton = () => [...document.querySelectorAll('[data-testid$="trip-plan-strip"]')]
  .find((strip) => !strip.closest('[hidden], [inert]')) ?? null;

/** Where focus goes when "Not now" takes the strip away: the map view's title if it is up, else the page. */
function afterNotNow() {
  const title = document.querySelector('[data-testid="map-screen-title"]');
  if (title && !title.closest('[hidden], [inert]')) title.focus({ preventScroll: true });
  else focusMain();
}

/** Where the Undo toast of a removal returns: the page's ✕ while it is up, else the strip. */
const afterRemoval = () => document.querySelector('[data-testid="trip-plan-close"]') ?? stripButton();

const stripHeadline = ({ headline, strip }) => strip ?? headline;

/** The map's focus on a plan's places: all of them, framed, whatever its filters would hide. */
function allOf(places) {
  const known = places.map((p) => p.location).filter(Boolean);
  if (known.length === 0) return null;
  return {
    kind: 'names',
    showAll: true,
    focusNames: known.map((l) => l.name),
    focusPoints: known.filter((l) => Number.isFinite(l.lat) && Number.isFinite(l.lon)).map((l) => [l.lat, l.lon]),
  };
}

/** The time the plan will open by itself: none once it has, and never a time already gone by. */
function opensFrom(view, hasOpened, plan, now) {
  return !hasOpened(plan.date, plan.type) && view.openFrom > now.getTime() ? view.openFrom : null;
}

/** The map at a past window and one place, where "How was it?" is rated. */
function openAt(openMap, plan, place) {
  openMap({
    window: { date: plan.date, eventType: plan.type },
    focus: { kind: 'location', id: place.location.id, name: place.location.name },
    from: stripButton,
  });
}

/**
 * The "How was it?" strip's lines and actions. One place goes straight to the map; more open the page, which asks which.
 * It never names a place.
 */
function askStrip({ asking, openMap, finishOutcome, openPage }) {
  const { plan, places } = asking;
  const known = places.filter((p) => p.location);
  const words = howWasWords(plan.type);
  return {
    line1: words.question,
    line2: words.hint,
    onOpen: () => {
      if (plan.locationIds.length === 1 && known[0]) openAt(openMap, plan, known[0]);
      else openPage(entryKey(asking));
    },
    onNotNow: () => {
      afterNotNow();
      finishOutcome(plan.date, plan.type);
    },
  };
}

/** The two lines of the strip for the nearest plan. */
function linesOf({ nearest, second, view, now, openFrom }) {
  const { answer, opened } = view;
  return stripLines({
    plan: nearest.plan,
    next: second?.plan ?? null,
    today: ukDateStr(),
    opened,
    headline: answer ? stripHeadline(headlineFor({ update: answer, opened, now })) : null,
    openFrom,
    latest: answer?.latestForecastAt ? stampWords(answer.latestForecastAt, now) : null,
  });
}

/** Which plan the page shows: one still ahead, or after its event the one being asked about, with more than one place. */
function shownPlan({ upcoming, asking, planPage, mapDoor }) {
  const ahead = upcoming.find((entry) => entryKey(entry) === planPage) ?? null;
  const after = !ahead && mapDoor && asking && entryKey(asking) === planPage && asking.plan.locationIds.length > 1
    ? asking : null;
  return { ahead, after };
}

/** The page seen after its opening time, however it got there, is the one opening: said once. */
function useSeenOpening(ahead, view) {
  const { markOpened } = useTripPlans();
  const seen = Boolean(ahead && view.answer && view.opened);
  const date = ahead?.plan.date;
  const type = ahead?.plan.type;
  useEffect(() => {
    if (seen) markOpened(date, type);
  }, [seen, date, type, markOpened]);
}

/** The strip's lines and presses: the plan ahead, or "How was it?" while no plan ahead has reached its opening time. */
function stripProps({
  nearest, second, view, asking, now, hasOpened, openMap, finishOutcome, openPage,
}) {
  if (asking && !view.opened) return askStrip({ asking, openMap, finishOutcome, openPage });
  if (!nearest) return null;
  const openFrom = opensFrom(view, hasOpened, nearest.plan, now);
  return {
    ...linesOf({
      nearest, second, view, now, openFrom,
    }),
    onOpen: () => openPage(entryKey(nearest)),
  };
}

/**
 * The plan's strip and page as the shell draws them (plan-a-shoot-plan.md §4): the strip for This week, the one for the
 * map view, and the page, which also opens by itself. Nothing for a reader with no plan. After an event the strip asks
 * how it was, until answered or its hour passes; a plan ahead that has reached its opening time takes the strip first.
 *
 * @param {object} input
 * @param {?Array} input.locations the enabled roster
 * @param {?string} input.planPage the key of the plan the page shows, null while it is shut (the shell's state)
 * @param {function(?string): void} input.setPlanPage
 * @param {function} input.openMap the shell's one door onto the map
 * @param {?function} input.onOpenMapTab with {@code mapPane}, whether there is a map to show the places on
 * @param {?React.ReactNode} input.mapPane
 * @param {boolean} [input.guideModal] the guide is up as a dialog over the page
 * @param {boolean} [input.operationsShown] Operations covers the screen: the page does not open over it
 * @returns {{strip: ?React.ReactNode, mapStrip: ?React.ReactNode, page: ?React.ReactNode}}
 */
export default function useShellTripPlan({
  locations, planPage, setPlanPage, openMap, onOpenMapTab, mapPane, guideModal = false, operationsShown = false,
}) {
  const { setPlanned, hasOpened, finishOutcome } = useTripPlans();
  const {
    upcoming, asking, nowMs, scoreIndex, slotIndex, ready,
  } = useUpcomingPlans(locations);
  const [nearest = null, second] = upcoming;
  const mapDoor = Boolean(onOpenMapTab) && mapPane != null;
  const { ahead, after } = shownPlan({
    upcoming, asking, planPage, mapDoor,
  });
  const shown = ahead ?? after;
  // The plan the page showed has gone (its last place taken off, or its event come): the page goes with it.
  if (planPage != null && !shown) setPlanPage(null);
  const now = new Date(nowMs);
  const nearestView = usePlanUpdate(nearest, false, nowMs);
  const shownView = usePlanUpdate(ahead, true, nowMs);
  usePlanAutoOpen({
    nearest, view: nearestView, ready, busy: planPage != null || operationsShown, open: setPlanPage,
  });
  useSeenOpening(ahead, shownView);

  // Never over another dialog: the strip stays reachable by Tab behind one, and two must not answer one Escape.
  const openPage = (key) => {
    if (!document.querySelector('[aria-modal="true"]')) setPlanPage(key);
  };
  const props = stripProps({
    nearest, second, view: nearestView, asking: mapDoor ? asking : null, now, hasOpened, openMap, finishOutcome, openPage,
  });
  if (!props) return { strip: null, mapStrip: null, page: null };
  const page = shown && (
    <TripPlanPage
      entries={upcoming}
      stacked={guideModal}
      entry={shown}
      view={shownView}
      now={now}
      scoreIndex={scoreIndex}
      slotIndex={slotIndex}
      onSelect={setPlanPage}
      onClose={() => setPlanPage(null)}
      opensFrom={ahead ? opensFrom(shownView, hasOpened, ahead.plan, now) : null}
      onWent={after ? (place) => openAt(openMap, after.plan, place) : null}
      onShowOnMap={mapDoor ? () => openMap({
        window: { date: shown.plan.date, eventType: shown.plan.type }, focus: allOf(shown.places), from: stripButton,
      }) : null}
      onRemove={(id) => {
        void setPlanned(shown.plan.date, shown.plan.type, id, false, { focusBack: afterRemoval });
      }}
      restoreFocusFallback={() => stripButton() ?? focusMain()}
    />
  );
  return {
    strip: <TripPlanStrip {...props} />,
    mapStrip: <TripPlanStrip {...props} testId="map-trip-plan-strip" />,
    page,
  };
}
