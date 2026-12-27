import TripPlanPage from '../components/plan/TripPlanPage.jsx';
import TripPlanStrip from '../components/plan/TripPlanStrip.jsx';
import { useTripPlans } from '../context/TripPlanContext.jsx';
import { entryKey, usePlanUpdate, useUpcomingPlans } from './useTripPlanView.js';
import { headlineFor, stripLines } from '../utils/tripPlanWords.js';
import { stampWords } from '../utils/movedWords.js';
import { ukDateStr } from '../utils/mapDates.js';
import { focusMain } from '../utils/focusReturn.js';

// Whichever strip can take focus: This week's is inert while the map is open, and the map's is hidden while it is shut.
const stripButton = () => [...document.querySelectorAll('[data-testid$="trip-plan-strip"]')]
  .find((strip) => !strip.closest('[hidden], [inert]')) ?? null;

/** Where the Undo toast of a removal returns: the page's ✕ while it is up, else the strip. */
const afterRemoval = () => document.querySelector('[data-testid="trip-plan-close"]') ?? stripButton();

/** The two lines of the strip for the nearest plan. */
function linesOf({ nearest, second, view, now }) {
  const { answer, opened } = view;
  return stripLines({
    plan: nearest.plan,
    next: second?.plan ?? null,
    today: ukDateStr(),
    opened,
    headline: answer ? headlineFor({ update: answer, opened, now }).headline : null,
    openFrom: view.openFrom,
    latest: answer?.latestForecastAt ? stampWords(answer.latestForecastAt, now) : null,
  });
}

/**
 * The plan's strip and page as the shell draws them (plan-a-shoot-plan.md §4): the strip for This week, the one for the
 * map view, and the page. Nothing for a reader with no plan.
 *
 * @param {object} input
 * @param {?Array} input.locations the enabled roster
 * @param {?string} input.planPage the key of the plan the page shows, null while it is shut (the shell's state)
 * @param {function(?string): void} input.setPlanPage
 * @param {function} input.openMap the shell's one door onto the map
 * @param {?function} input.onOpenMapTab with {@code mapPane}, whether there is a map to show the places on
 * @param {?React.ReactNode} input.mapPane
 * @param {boolean} [input.guideModal] the guide is up as a dialog over the page
 * @returns {{strip: ?React.ReactNode, mapStrip: ?React.ReactNode, page: ?React.ReactNode}}
 */
export default function useShellTripPlan({
  locations, planPage, setPlanPage, openMap, onOpenMapTab, mapPane, guideModal = false,
}) {
  const { setPlanned } = useTripPlans();
  const {
    upcoming, nowMs, scoreIndex, slotIndex,
  } = useUpcomingPlans(locations);
  const [nearest, second] = upcoming;
  const shown = upcoming.find((entry) => entryKey(entry) === planPage) ?? null;
  // The plan the page showed has gone (its last place taken off, or its event come): the page goes with it.
  if (planPage != null && !shown) setPlanPage(null);
  const now = new Date(nowMs);
  const nearestView = usePlanUpdate(nearest ?? null, false, nowMs);
  const shownView = usePlanUpdate(shown, true, nowMs);
  if (!nearest) return { strip: null, mapStrip: null, page: null };

  const lines = linesOf({
    nearest, second, view: nearestView, now,
  });
  // Never over another dialog: the strip stays reachable by Tab behind one, and two must not answer one Escape.
  const open = () => {
    if (!document.querySelector('[aria-modal="true"]')) setPlanPage(entryKey(nearest));
  };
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
      onShowOnMap={onOpenMapTab && mapPane != null ? () => openMap({
        window: { date: shown.plan.date, eventType: shown.plan.type }, from: stripButton,
      }) : null}
      onRemove={(id) => {
        void setPlanned(shown.plan.date, shown.plan.type, id, false, { focusBack: afterRemoval });
      }}
      restoreFocusFallback={() => stripButton() ?? focusMain()}
    />
  );
  return {
    strip: <TripPlanStrip {...lines} onOpen={open} />,
    mapStrip: <TripPlanStrip {...lines} onOpen={open} testId="map-trip-plan-strip" />,
    page,
  };
}
