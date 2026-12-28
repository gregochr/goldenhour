import { useId, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import MovedGraph from './MovedGraph.jsx';
import { graphName } from '../../../utils/movedGraph.js';
import { movedSentence, reasonLine } from '../../../utils/movedWords.js';
import { appNow } from '../../../utils/rewind.js';

/** The block's frame: the rule above it and its title, kept while loading and after a failure. */
function Frame({ testId = undefined, children }) {
  const headingId = useId();
  return (
    <section className="wf-place-moved" aria-labelledby={headingId} data-testid={testId}>
      <h3 id={headingId} className="wf-place-moved-head">How it&apos;s changed</h3>
      {children}
    </section>
  );
}

Frame.propTypes = { testId: PropTypes.string, children: PropTypes.node.isRequired };

/** The sentence, the graph when there is more than one point, and the reason. */
function History({
  history, event, eventAt, mine,
}) {
  const now = appNow();
  const kind = event.eventType === 'SUNRISE' ? 'sunrise' : 'sunset';
  const past = Boolean(event.past);
  const why = reasonLine(history, { past });
  return (
    <Frame testId="map-callout-moved">
      <p className="wf-place-moved-sentence" data-testid="map-callout-moved-sentence">
        {movedSentence({
          history, kind, past, mine, now,
        })}
      </p>
      {history.points.length > 1 && (
        <MovedGraph
          points={history.points}
          name={graphName(history, { now, mine: past ? mine : null })}
          kind={kind}
          past={past}
          eventAt={past ? eventAt : null}
          mine={past ? mine : null}
        />
      )}
      {why && <p className="wf-place-moved-why" data-testid="map-callout-moved-why">{why}</p>}
    </Frame>
  );
}

History.propTypes = {
  history: PropTypes.object.isRequired,
  event: PropTypes.shape({ eventType: PropTypes.string, past: PropTypes.bool }).isRequired,
  eventAt: PropTypes.string,
  mine: PropTypes.number,
};

/** What the live region says once the reader has pressed Try again; a second failure is the alert's to say. */
function retrySaid(moved) {
  if (moved.status === 'loading') return 'Loading how it’s changed…';
  if (moved.status === 'loaded' && moved.history.points.length > 0) return 'How it’s changed loaded';
  return '';
}

/** The history, the loading line, or the failure with its Try again. Null where there is nothing to draw. */
function Answer({
  moved, onRetry, event, eventAt, mine,
}) {
  if (moved.status === 'failed') {
    return (
      <Frame>
        <div className="wf-place-moved-failed" role="alert" data-testid="map-callout-moved-error">
          <p className="wf-place-moved-status">Couldn&apos;t load how it&apos;s changed</p>
          <button type="button" className="wf-btn wf-btn--secondary" onClick={onRetry} data-testid="map-callout-moved-retry">
            Try again
          </button>
        </div>
      </Frame>
    );
  }
  if (moved.status === 'loading') {
    return (
      <Frame>
        <p className="wf-place-moved-status" data-testid="map-callout-moved-loading">Loading how it&apos;s changed…</p>
      </Frame>
    );
  }
  if (moved.status !== 'loaded' || moved.history.points.length === 0) return null;
  return <History history={moved.history} event={event} eventAt={eventAt} mine={mine} />;
}

const answerProps = {
  moved: PropTypes.shape({
    status: PropTypes.string.isRequired, history: PropTypes.object, retry: PropTypes.func.isRequired,
  }).isRequired,
  event: PropTypes.shape({ eventType: PropTypes.string, past: PropTypes.bool }).isRequired,
  eventAt: PropTypes.string,
  mine: PropTypes.number,
};

Answer.propTypes = { ...answerProps, onRetry: PropTypes.func.isRequired };

/**
 * "How it's changed" on the place card (docs/engineering/forecast-moved-plan.md §4), for a Pro or Admin reader. It asks
 * nothing itself: {@code usePlaceBodyState} holds the read. Pressing Try again takes the button away, so focus moves to
 * the block's wrapper, which stays through the loading line, the history and a second failure; only a retry does this.
 * The caller keys the block on the place and window.
 *
 * @param {object} props
 * @param {object} props.moved {@code useForecastHistory}'s answer
 * @param {object} props.event the window on screen
 * @param {?string} [props.eventAt] the place's own event instant
 * @param {?number} [props.mine] the reader's own rating of a past window
 */
export default function PlaceMoved({
  moved, event, eventAt = null, mine = null,
}) {
  const slotRef = useRef(null);
  const [retries, setRetries] = useState(0);
  // A layout effect, so focus has moved before the card looks for a control that was taken out.
  useLayoutEffect(() => {
    if (retries > 0) slotRef.current?.focus({ preventScroll: true });
  }, [retries]);
  const retried = retries > 0;
  const nothing = moved.status === 'hidden' || (moved.status === 'loaded' && moved.history.points.length === 0);
  if (!retried && nothing) return null;
  const onRetry = () => {
    setRetries((n) => n + 1);
    moved.retry();
  };
  return (
    <div ref={slotRef} className="wf-place-moved-slot" tabIndex={retried ? -1 : undefined} data-testid="map-callout-moved-slot">
      {/* Mounted before the press, so the reload that follows it is announced. */}
      <span className="sr-only" role="status">{retried ? retrySaid(moved) : ''}</span>
      <Answer moved={moved} onRetry={onRetry} event={event} eventAt={eventAt} mine={mine} />
    </div>
  );
}

PlaceMoved.propTypes = answerProps;
