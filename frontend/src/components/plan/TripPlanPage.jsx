import PropTypes from 'prop-types';
import Modal from '../shared/Modal.jsx';
import CloseButton from '../shared/CloseButton.jsx';
import { GoLink } from '../map/MapPlaceActions.jsx';
import TripPlanCard from './TripPlanCard.jsx';
import TripPlanWarnings from './TripPlanWarnings.jsx';
import { dayName } from '../../utils/dayNames.js';
import { stampWords } from '../../utils/movedWords.js';
import { changeLines, headlineFor, planEventName } from '../../utils/tripPlanWords.js';
import { entryKey } from '../../hooks/useTripPlanView.js';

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

/** The loading line, or the headline, the line under it and what changed. */
function Words({ answer, opened, now }) {
  if (!answer) return <p className="wf-plan-loading" data-testid="trip-plan-loading">Loading your plan…</p>;
  const { headline, sub } = headlineFor({ update: answer, opened, now });
  return (
    <>
      <h3 className="wf-plan-headline" data-testid="trip-plan-headline">{headline}</h3>
      {sub && <p className="wf-plan-sub" data-testid="trip-plan-sub">{sub}</p>}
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
};

/** The words, in a region that says them as they arrive; or the failure with its Try again. */
function Answer({
  answer, failed, opened, now, onRetry,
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
      <Words answer={answer} opened={opened} now={now} />
    </div>
  );
}

Answer.propTypes = {
  answer: PropTypes.object,
  failed: PropTypes.bool.isRequired,
  opened: PropTypes.bool.isRequired,
  now: PropTypes.instanceOf(Date).isRequired,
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

/**
 * The plan page (plan-a-shoot-plan.md §4): a full-screen layer on a phone and a centred 560px column on wider screens, on
 * the shared dialog shell with Back closing it. Pills, headline, best and changes all come from the one update answer.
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
 */
export default function TripPlanPage({
  entries, entry, view, now, scoreIndex, slotIndex, onSelect, onClose, onShowOnMap, onRemove, restoreFocusFallback,
  stacked = false,
}) {
  const { plan, places } = entry;
  const { answer, opened } = view;
  const kind = plan.type === 'SUNRISE' ? 'sunrise' : 'sunset';
  const day = dayName(plan.date);
  const bestId = answer ? headlineFor({ update: answer, opened, now }).bestId : null;
  const factOf = (id) => answer?.places.find((p) => p.locationId === id) ?? null;
  const remove = (id) => {
    // The pressed card leaves at once, so focus moves to the ✕ first rather than dropping to the page.
    closeButton()?.focus();
    onRemove(id);
  };
  return (
    <Modal
      label={`${planEventName(plan)} plan`}
      onClose={onClose}
      bare
      closeOnEscape={!stacked}
      stacked={stacked}
      back="close"
      restoreFocusFallback={restoreFocusFallback}
      data-testid="trip-plan-page"
    >
      <div className="wf-trip-page">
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
            {answer?.latestForecastAt && (
              <p className="wf-plan-latest" data-testid="trip-plan-latest">
                {`Latest forecast ${stampWords(answer.latestForecastAt, now)}`}
              </p>
            )}
          </div>
          <CloseButton label="Close the plan" testId="trip-plan-close" onClick={onClose} />
        </div>
        <div className="wf-plan-body">
          <PlanSwitch entries={entries} current={entryKey(entry)} onSelect={onSelect} />
          <TripPlanWarnings plan={plan} places={places} slotIndex={slotIndex} scoreIndex={scoreIndex} />
          <Answer answer={answer} failed={view.failed} opened={opened} now={now} onRetry={view.retry} />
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
};
