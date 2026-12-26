import { useId, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useAsk } from '../../context/AskContext.jsx';
import { useFavourites } from '../../context/FavouritesContext.jsx';
import { useWindowFirstBriefing } from '../../context/WindowFirstBriefingContext.jsx';
import useAskRequestContext from '../../hooks/useAskRequestContext.js';
import { useClockBoundary } from '../../hooks/useClockBoundary.js';
import BookmarkMark from '../shared/BookmarkMark.jsx';
import Facts from '../shared/Facts.jsx';
import { questionButtons, windowWords } from '../../utils/askQuestionButtons.js';
import { nextUkMidnightMs } from '../../utils/mapDates.js';
import { appNow } from '../../utils/rewind.js';

/** The phases a next question can be asked from: not while busy, in the plan view or over an error. */
const PHASES = new Set(['empty', 'answer', 'cant']);

/** The mark each button leads with: the app's home glyph, the bookmark ribbon, a map pin. Decorative. */
function Mark({ kind }) {
  if (kind === 'places') return <BookmarkMark />;
  if (kind === 'home') return <span aria-hidden="true" className="wf-ask-q-mark">⌂</span>;
  return (
    <svg className="wf-ask-q-mark" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.6A2.6 2.6 0 1 1 12 6.4a2.6 2.6 0 0 1 0 5.2Z"
      />
    </svg>
  );
}

Mark.propTypes = { kind: PropTypes.oneOf(['home', 'places', 'place']).isRequired };

/**
 * One question button. A button that goes while it holds focus (its offer lapsed, or the whole group did) parks
 * focus on the conversation first: the cleanup runs while the node is still in the document. A press has already
 * moved focus, so it does nothing then.
 */
function QuestionButton({ offer, onPress, keepFocus }) {
  const ref = useRef(null);
  const keepRef = useRef(keepFocus);
  useLayoutEffect(() => { keepRef.current = keepFocus; });
  useLayoutEffect(() => {
    const node = ref.current;
    return () => { if (document.activeElement === node) keepRef.current(); };
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      className="wf-btn wf-btn--secondary"
      data-testid={`ask-question-button-${offer.kind}`}
      onClick={() => onPress(offer.question)}
    >
      <Mark kind={offer.kind} />
      <span>{offer.label}</span>
    </button>
  );
}

QuestionButton.propTypes = {
  offer: PropTypes.shape({
    kind: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    question: PropTypes.string.isRequired,
  }).isRequired,
  onPress: PropTypes.func.isRequired,
  keepFocus: PropTypes.func.isRequired,
};

/**
 * The question buttons inside the conversation (`docs/engineering/ask-question-buttons-plan.md`): the best near
 * home, the best of the reader's places, and the last place they opened, each asked for the window the next typed
 * question would carry, and always across all regions.
 *
 * @param {object} props
 * @param {'map'|'plan'} props.view the view the question is sent with
 * @param {string} props.viewLabel the surface's own view chip text
 * @param {function(): void} props.keepFocus moves focus to the conversation's root
 */
export default function AskQuestionButtons({ view, viewLabel, keepFocus }) {
  const ask = useAsk();
  const requestContext = useAskRequestContext(view, viewLabel);
  const { homePlace } = useWindowFirstBriefing();
  const favourites = useFavourites();
  const headingId = useId();
  // "Tomorrow" is read from the clock, so the group draws again at UK midnight.
  const now = appNow();
  useClockBoundary(nextUkMidnightMs(now.getTime()));
  const [, setStaleDraws] = useState(0);

  if (ask.typedDisabled || !PHASES.has(ask.phase)) return null;
  const {
    windowId: published, windowLabel, windowAway, placeName,
  } = requestContext;
  // The server holds no travel-day window, so a button for one would spend a question on a miss.
  if (windowAway) return null;
  const windowId = published !== ask.removedWindow ? published : null;
  const words = windowWords(windowId, now);
  if (!words) return null;
  const offers = questionButtons({
    words, homePlace, favourites, placeName, asked: ask.question,
  });
  if (offers.length === 0) return null;

  // A map scope narrower than everywhere is named by the chip beside this, so the heading says these are not.
  const scope = requestContext.regionIds.length > 0 ? ', all regions' : '';
  const heading = `${ask.phase === 'empty' ? 'Ask about' : 'Ask next about'} ${words.about}${scope}`;
  const press = (question) => {
    // `askTyped` guards neither of these.
    if (ask.typedDisabled || ask.phase === 'busy') return;
    // The day can turn before the timer fires (a slept tab): never send words other than those drawn, redraw instead.
    if (windowWords(windowId, appNow())?.when !== words.when) {
      setStaleDraws((n) => n + 1);
      return;
    }
    keepFocus();
    void ask.askTyped(question, {
      regionIds: [],
      windowId,
      windowLabel: windowId ? windowLabel : null,
      view,
      viewLabel: view === 'map' ? 'Map · all regions' : viewLabel,
    });
  };

  return (
    <div className="wf-ask-q" role="group" aria-labelledby={headingId} data-testid="ask-question-buttons">
      <p className="wf-ask-k wf-ask-ready-h" id={headingId}>
        <Facts items={[heading, 'uses 1 question']} />
      </p>
      <div className="wf-ask-q-row">
        {offers.map((offer) => (
          <QuestionButton key={offer.kind} offer={offer} onPress={press} keepFocus={keepFocus} />
        ))}
      </div>
    </div>
  );
}

AskQuestionButtons.propTypes = {
  view: PropTypes.oneOf(['map', 'plan']).isRequired,
  viewLabel: PropTypes.string.isRequired,
  keepFocus: PropTypes.func.isRequired,
};
