import { useId, useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useAsk } from '../../context/AskContext.jsx';
import { useFavourites } from '../../context/FavouritesContext.jsx';
import { useWindowFirstBriefing } from '../../context/WindowFirstBriefingContext.jsx';
import useAskRequestContext from '../../hooks/useAskRequestContext.js';
import { useClockBoundary } from '../../hooks/useClockBoundary.js';
import BookmarkMark from '../shared/BookmarkMark.jsx';
import Facts from '../shared/Facts.jsx';
import { followUps } from '../../utils/askFollowUps.js';
import {
  questionButtons, windowWords, WORTH_GOING_OUT, WORTH_GOING_OUT_LONG_LABEL,
} from '../../utils/askQuestionButtons.js';
import { nextUkMidnightMs } from '../../utils/mapDates.js';
import { appNow, getRewindTo } from '../../utils/rewind.js';

/** The phases a next question can be asked from: not while busy, in the plan view or over an error. */
const PHASES = new Set(['empty', 'answer', 'cant']);

/** The mark a button leads with: the app's home glyph, the bookmark ribbon, a map pin, or none. Decorative. */
function Mark({ kind }) {
  if (kind === 'places') return <BookmarkMark />;
  if (kind === 'home' || kind === 'near') return <span aria-hidden="true" className="wf-ask-q-mark">⌂</span>;
  if (kind === 'worth' || kind === 'day') return null;
  return (
    <svg className="wf-ask-q-mark" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.6A2.6 2.6 0 1 1 12 6.4a2.6 2.6 0 0 1 0 5.2Z"
      />
    </svg>
  );
}

const KINDS = ['home', 'places', 'place', 'worth', 'why', 'compare', 'day', 'near'];

Mark.propTypes = { kind: PropTypes.oneOf(KINDS).isRequired };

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
      onClick={() => onPress(offer)}
    >
      <Mark kind={offer.kind} />
      <span>{offer.label}</span>
    </button>
  );
}

QuestionButton.propTypes = {
  offer: PropTypes.shape({
    kind: PropTypes.oneOf(KINDS).isRequired,
    label: PropTypes.string.isRequired,
    question: PropTypes.string.isRequired,
  }).isRequired,
  onPress: PropTypes.func.isRequired,
  keepFocus: PropTypes.func.isRequired,
};

/**
 * The questions asked this session: the earlier exchanges', the live one's and the one on screen. None of them is
 * offered again.
 */
function askedThisSession(ask) {
  return new Set([...(ask.thread ?? []).map((x) => x.question), ask.question]);
}

/**
 * The follow-ups for the answer on screen, or null when it has no subject (the opening row stays). Nothing is
 * followed up while nothing is asked.
 */
function followUpsFor(ask, facts, now) {
  if (ask.phase === 'empty') return null;
  return followUps({
    answerPicks: ask.answer?.picks,
    offeredFrom: ask.asked?.offeredFrom,
    selectedPick: ask.selectedPick,
    days: facts.briefing?.days,
    upcomingEvents: facts.upcomingEvents,
    travelDayDates: facts.travelDayDates,
    reachById: facts.reachById,
    homePlace: facts.homePlace,
    asked: askedThisSession(ask),
    rewound: getRewindTo() != null,
    now,
  });
}

/**
 * The map's window as the next question carries it, and the opening-row buttons for it: the best near home, the
 * best of the reader's places, the last place opened, and on the opening view "Worth going out?". Null when none
 * can be offered (a travel day's window, a night, a passed window, or nothing to ask).
 */
function openingRow({
  ask, requestContext, facts, favourites, now,
}) {
  const {
    windowId: published, windowLabel, windowAway, placeName,
  } = requestContext;
  // The server holds no travel-day window, so a button for one would spend a question on a miss.
  if (windowAway) return null;
  const windowId = published !== ask.removedWindow ? published : null;
  const words = windowWords(windowId, now);
  if (!words) return null;
  const asked = askedThisSession(ask);
  const own = questionButtons({
    words, homePlace: facts.homePlace, favourites, placeName, asked,
  });
  const worthLabel = windowId ? WORTH_GOING_OUT_LONG_LABEL : WORTH_GOING_OUT.label;
  const worth = ask.phase === 'empty' && !asked.has(WORTH_GOING_OUT.question)
    ? [{ ...WORTH_GOING_OUT, label: worthLabel }] : [];
  const offers = [...worth, ...own];
  if (offers.length === 0) return null;
  // A map scope narrower than everywhere is named by the chip beside this, so the heading says these are not.
  const scope = requestContext.regionIds.length > 0 ? ', all regions' : '';
  return {
    offers,
    heading: `${ask.phase === 'empty' ? 'Ask about' : 'Ask next about'} ${words.about}${scope}`,
    windowId,
    windowLabel: windowId ? windowLabel : null,
    words,
  };
}

/**
 * The question buttons inside the conversation (`docs/engineering/ask-question-buttons-plan.md`, extended by
 * `ask-follow-ups-plan.md`). Under an answer with a subject pick they are its follow-ups; otherwise they are the
 * best near home, the best of the reader's places, the last place they opened and, on the opening view, "Worth going
 * out?", asked for the window the next typed question would carry. All are asked across all regions.
 *
 * @param {object} props
 * @param {'map'|'plan'} props.view the view the question is sent with
 * @param {string} props.viewLabel the surface's own view chip text
 * @param {function(): void} props.keepFocus moves focus to the conversation's root
 */
export default function AskQuestionButtons({ view, viewLabel, keepFocus }) {
  const ask = useAsk();
  const requestContext = useAskRequestContext(view, viewLabel);
  const facts = useWindowFirstBriefing();
  const favourites = useFavourites();
  const headingId = useId();
  const now = appNow();
  // Decided before the map's window is looked at: a follow-up carries its own.
  const follow = PHASES.has(ask.phase) ? followUpsFor(ask, facts, now) : null;
  // "Tomorrow" is read from the clock, and a window passes: the group draws again at UK midnight or then.
  useClockBoundary(Math.min(nextUkMidnightMs(now.getTime()), follow?.expiresAt ?? Infinity));
  const [, setStaleDraws] = useState(0);

  if (ask.typedDisabled || !PHASES.has(ask.phase)) return null;
  const row = follow ? null : openingRow({
    ask, requestContext, facts, favourites, now,
  });
  const offers = follow?.offers ?? row?.offers ?? [];
  if (offers.length === 0) return null;

  /** The window a press sends, or null when the words drawn have gone stale: the group redraws instead. */
  const requestFor = (offer) => {
    const pressedAt = appNow();
    if (follow) {
      const current = followUpsFor(ask, facts, pressedAt)?.offers.find((o) => o.kind === offer.kind);
      return current?.question === offer.question ? current : null;
    }
    if (offer.kind === WORTH_GOING_OUT.kind) return { windowId: null, windowLabel: null };
    return windowWords(row.windowId, pressedAt)?.when === row.words.when ? row : null;
  };
  const press = (offer) => {
    // `askTyped` guards neither of these.
    if (ask.typedDisabled || ask.phase === 'busy') return;
    // The day can turn before the timer fires (a slept tab): never send words other than those drawn, redraw instead.
    const request = requestFor(offer);
    if (!request) {
      setStaleDraws((n) => n + 1);
      return;
    }
    keepFocus();
    void ask.askTyped(offer.question, {
      regionIds: [],
      windowId: request.windowId,
      windowLabel: request.windowLabel,
      view,
      viewLabel: view === 'map' ? 'Map · all regions' : viewLabel,
      ...(follow ? { offeredFrom: follow.offeredFrom } : null),
    });
  };

  return (
    <div className="wf-ask-q" role="group" aria-labelledby={headingId} data-testid="ask-question-buttons">
      <p className="wf-ask-k wf-ask-ready-h" id={headingId}>
        <Facts
          items={[follow ? `Ask next about ${follow.subject.name}, ${follow.subject.about}` : row.heading, 'uses 1 question']}
        />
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
