import { useEffect } from 'react';
import PropTypes from 'prop-types';
import Modal from '../shared/Modal.jsx';
import CloseButton from '../shared/CloseButton.jsx';
import { GoLink } from '../map/MapPlaceActions.jsx';
import TripPlanAfter from './TripPlanAfter.jsx';
import TripPlanCard from './TripPlanCard.jsx';
import TripPlanWarnings from './TripPlanWarnings.jsx';
import { dayName } from '../../utils/dayNames.js';
import { stampWords } from '../../utils/dayWords.js';
import { headlineFor, planEventName, planTitle } from '../../utils/tripPlanWords.js';
import { changeLines, checkBackWords } from '../../utils/tripPlanPageWords.js';
import { useTripPlans } from '../../context/TripPlanContext.jsx';
import { entryKey } from '../../hooks/useTripPlanView.js';
import { useMediaQuery } from '../../hooks/useMediaQuery.js';
import { BOOK_QUERY } from '../../utils/phoneLayout.js';
import { useBookCrossing } from '../../hooks/useBookCrossing.js';
import '../../planPage.css';

/** The page's ✕: where focus goes when the control the reader pressed is about to leave the page. */
const closeButton = () => document.querySelector('[data-testid="trip-plan-close"]');

/** A place's name: the served one, else the roster's. */
function nameOf(place, fact) {
  return fact?.name ?? place.location?.name ?? 'A place';
}

/** The switch between two plans (screen-spec.md C5, one of N). */
function PlanSwitch({ entries, current, onSelect }) {
  if (entries.length < 2) return null;
  return (
    <div className="wf-seg wf-plan-switch" role="group" aria-label="Which plan" data-testid="trip-plan-switch">
      {entries.map((entry) => (
        <button
          key={entryKey(entry)}
          type="button"
          className={`wf-seg-btn${entryKey(entry) === current ? ' on' : ''}`}
          aria-pressed={entryKey(entry) === current}
          onClick={() => onSelect(entryKey(entry))}
        >
          {planEventName(entry.plan)}
        </button>
      ))}
    </div>
  );
}

PlanSwitch.propTypes = {
  entries: PropTypes.arrayOf(PropTypes.object).isRequired,
  current: PropTypes.string.isRequired,
  onSelect: PropTypes.func.isRequired,
};

/** The loading line, or the headline, the line under it, when to check back, and what changed. */
function Words({ answer, opened, now, opensLine }) {
  if (!answer) return <p className="wf-plan-loading" data-testid="trip-plan-loading">Loading your plan…</p>;
  const { headline, sub } = headlineFor({ update: answer, opened, now });
  return (
    <>
      <h3 className="wf-plan-headline" data-testid="trip-plan-headline">{headline}</h3>
      {sub && <p className="wf-plan-sub" data-testid="trip-plan-sub">{sub}</p>}
      {opensLine && <p className="wf-plan-sub" data-testid="trip-plan-opens">{opensLine}</p>}
      {changeLines(answer, now).map((line) => {
        const fact = answer.places.find((p) => p.locationId === line.id);
        const name = fact?.name ?? 'A place';
        return (
          <p key={line.id} className="wf-plan-line" data-testid="trip-plan-line">
            <b>{name}</b>
            {line.text.slice(name.length)}
          </p>
        );
      })}
    </>
  );
}

Words.propTypes = {
  answer: PropTypes.object,
  opened: PropTypes.bool.isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  opensLine: PropTypes.string,
};

/** The words, in a region that says them as they arrive; or the failure with its Try again. */
function Answer({
  answer, failed, opened, now, opensLine, onRetry,
}) {
  if (failed) {
    const retry = () => {
      closeButton()?.focus();
      onRetry();
    };
    return (
      <div className="wf-plan-failed" role="alert" data-testid="trip-plan-error">
        <p>Couldn&apos;t load your plan</p>
        <button type="button" className="wf-btn wf-btn--secondary" onClick={retry} data-testid="trip-plan-retry">
          Try again
        </button>
      </div>
    );
  }
  return (
    <div className="wf-plan-answer" role="status">
      <Words answer={answer} opened={opened} now={now} opensLine={opensLine} />
    </div>
  );
}

Answer.propTypes = {
  answer: PropTypes.object,
  failed: PropTypes.bool.isRequired,
  opened: PropTypes.bool.isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  opensLine: PropTypes.string,
  onRetry: PropTypes.func.isRequired,
};

/** One amber button for the best place, then a plain "Directions to …" for each other place. */
function Directions({ places, answer, bestId }) {
  const factOf = (id) => answer?.places.find((p) => p.locationId === id) ?? null;
  const best = places.find((p) => p.id === bestId && p.go) ?? null;
  return (
    <div className="wf-plan-go">
      {best && <GoLink go={best.go} testId="trip-plan-go" />}
      {places.filter((p) => p !== best && p.go).map((place) => {
        const name = nameOf(place, factOf(place.id));
        return (
          <a
            key={place.id}
            className="wf-btn wf-btn--secondary wf-plan-directions"
            data-testid="trip-plan-directions"
            href={place.go.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Directions to ${name}. Opens maps in a new tab.`}
          >
            <span>{`Directions to ${name}`}</span>
            <span aria-hidden="true">↗</span>
          </a>
        );
      })}
    </div>
  );
}

Directions.propTypes = {
  places: PropTypes.arrayOf(PropTypes.object).isRequired,
  answer: PropTypes.object,
  bestId: PropTypes.number,
};

/** The page's heading, the forecast it shows and the ✕. */
function PageHead({
  plan, latest = null, now, onClose,
}) {
  const day = dayName(plan.date);
  return (
    <div className="wf-plan-head">
      <div className="wf-plan-titles">
        <h2 className="wf-plan-title">
          {planEventName(plan)}
          {day.word && (
            <>
              <span className="sr-only">,</span>
              {' '}
              <span className="wf-dn-date">{day.date}</span>
            </>
          )}
        </h2>
        {latest && (
          <p className="wf-plan-latest" data-testid="trip-plan-latest">
            {`Latest forecast ${stampWords(latest, now)}`}
          </p>
        )}
      </div>
      <CloseButton label="Close the plan" testId="trip-plan-close" onClick={onClose} />
    </div>
  );
}

PageHead.propTypes = {
  plan: PropTypes.shape({ date: PropTypes.string, type: PropTypes.string }).isRequired,
  latest: PropTypes.string,
  now: PropTypes.instanceOf(Date).isRequired,
  onClose: PropTypes.func.isRequired,
};

/**
 * The page seen after its opening time, however it got there, is the one opening: said once, and only from the page
 * itself, so a chunk still on its way or failed spends nothing. A hidden tab's page is not seen (its clock still ticks),
 * so it is checked again on each return to the front.
 */
function useSeenOpening(plan, seen) {
  const { markOpened, visit } = useTripPlans();
  const { date, type } = plan;
  useEffect(() => {
    if (seen && document.visibilityState === 'visible') markOpened(date, type);
  }, [seen, date, type, visit, markOpened]);
}

/**
 * The plan page (plan-a-shoot-plan.md §4): a full-screen layer on a phone and a centred 560px column on wider screens, on
 * the shared dialog shell; its Back layer is the hook's. Pills, headline, best and changes all come from the one update answer.
 *
 * @param {object} props
 * @param {object[]} props.entries the plans still ahead, nearest first
 * @param {object} props.entry the one shown
 * @param {object} props.view {@code usePlanUpdate}'s answer for it
 * @param {Date} props.now
 * @param {?object} props.scoreIndex
 * @param {?object} props.slotIndex
 * @param {function(string): void} props.onSelect shows the other plan
 * @param {function(): void} props.onClose
 * @param {?function(): void} props.onShowOnMap opens the map at this window; null with no map
 * @param {function(number): void} props.onRemove takes a place off this plan
 * @param {function(): ?Element} props.restoreFocusFallback
 * @param {boolean} [props.stacked] the guide is over it: inert, no {@code aria-modal}, Escape withheld
 * @param {?number} [props.opensFrom] when it opens by itself; null once it has, or that time has gone
 * @param {?function(object): void} [props.onWent] the event has passed: asks which place instead of the forecast
 */
export default function TripPlanPage({
  entries, entry, view, now, scoreIndex, slotIndex, onSelect, onClose, onShowOnMap, onRemove, restoreFocusFallback,
  stacked = false, opensFrom = null, onWent = null,
}) {
  const { plan, places } = entry;
  const { answer, opened } = view;
  useSeenOpening(plan, Boolean(!onWent && answer && opened));
  const book = useMediaQuery(BOOK_QUERY);
  const crossing = useBookCrossing(book, closeButton);
  const kind = plan.type === 'SUNRISE' ? 'sunrise' : 'sunset';
  const bestId = answer ? headlineFor({ update: answer, opened, now }).bestId : null;
  const factOf = (id) => answer?.places.find((p) => p.locationId === id) ?? null;
  const remove = (id) => {
    // The pressed card leaves at once, so focus moves to the ✕ first rather than dropping to the page.
    closeButton()?.focus();
    onRemove(id);
  };
  const opensLine = !opened && opensFrom != null ? checkBackWords(opensFrom, now) : null;
  return (
    <Modal
      label={planTitle(plan)}
      onClose={onClose}
      bare
      closeOnEscape={!stacked}
      stacked={stacked}
      restoreFocusFallback={restoreFocusFallback}
      data-testid="trip-plan-page"
    >
      <div className="wf-trip-page">
        <PageHead plan={plan} latest={onWent ? null : answer?.latestForecastAt} now={now} onClose={onClose} />
        {onWent ? (
          <div className="wf-plan-body">
            <PlanSwitch entries={entries} current={entryKey(entry)} onSelect={onSelect} />
            <TripPlanAfter entry={entry} onPick={onWent} />
          </div>
        ) : (
        <div className="wf-plan-body" onScrollCapture={crossing.onScrollCapture}>
          {/* The two halves of the book (a folding phone held open sideways); in every other shape they are not boxes. */}
          <div className="wf-plan-left" {...crossing.leftProps}>
          <PlanSwitch entries={entries} current={entryKey(entry)} onSelect={onSelect} />
          <TripPlanWarnings plan={plan} places={places} slotIndex={slotIndex} scoreIndex={scoreIndex} />
          <Answer
            answer={answer} failed={view.failed} opened={opened} now={now} opensLine={opensLine} onRetry={view.retry}
          />
          </div>
          <div className="wf-plan-right" {...crossing.rightProps}>
          <ul className="wf-plan-cards">
            {places.map((place) => (
              <TripPlanCard
                key={place.id}
                fact={factOf(place.id)}
                place={place}
                name={nameOf(place, factOf(place.id))}
                best={place.id === bestId}
                kind={kind}
                now={now}
                baselinePassed={Boolean(answer?.baselinePassed)}
                onRemove={() => remove(place.id)}
              />
            ))}
          </ul>
          <Directions places={places} answer={answer} bestId={bestId} />
          {onShowOnMap && (
            <button type="button" className="wf-btn wf-btn--quiet wf-plan-map" onClick={onShowOnMap} data-testid="trip-plan-map">
              See on the map
            </button>
          )}
          </div>
        </div>
        )}
      </div>
    </Modal>
  );
}

TripPlanPage.propTypes = {
  entries: PropTypes.arrayOf(PropTypes.object).isRequired,
  entry: PropTypes.shape({
    plan: PropTypes.shape({ date: PropTypes.string, type: PropTypes.string }).isRequired,
    places: PropTypes.arrayOf(PropTypes.object).isRequired,
  }).isRequired,
  view: PropTypes.shape({
    answer: PropTypes.object, failed: PropTypes.bool, opened: PropTypes.bool, retry: PropTypes.func,
  }).isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
  scoreIndex: PropTypes.object,
  slotIndex: PropTypes.object,
  onSelect: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  onShowOnMap: PropTypes.func,
  onRemove: PropTypes.func.isRequired,
  restoreFocusFallback: PropTypes.func.isRequired,
  stacked: PropTypes.bool,
  opensFrom: PropTypes.number,
  onWent: PropTypes.func,
};
