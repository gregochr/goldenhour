import { useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { verdictWord } from '../../../utils/verdictWord.js';
import { kindClass, verdictWhen } from '../../../utils/placeCard.js';
import { speaksWords } from '../../../utils/ratingFace.js';
import RatingPill, { RuledOutPill } from './RatingPill.jsx';
import WordPill from './WordPill.jsx';

/**
 * A rated window's verdict. In words the pill says it, with the Standout beside it at 5; on a past window the pill
 * holds the stars and the word follows, as before.
 */
function Rating({ rating, words, eventType }) {
  return (
    <span className="wf-place-score" data-testid="map-callout-score">
      {words ? (
        <WordPill
          rating={rating}
          eventType={eventType}
          standoutClass="wf-place-score-word"
          markTestId="map-callout-standout-mark"
        />
      ) : (
        <>
          <RatingPill rating={rating} />
          {' '}
          <b className="wf-place-score-word">{verdictWord(rating)}</b>
        </>
      )}
    </span>
  );
}

Rating.propTypes = {
  rating: PropTypes.number.isRequired, words: PropTypes.bool.isRequired, eventType: PropTypes.string,
};

/** The window's rating, or the state that stands in for it. */
function Score({ verdict, words, eventType }) {
  const { state, rating, word } = verdict;
  if (state === 'hw') {
    return (
      <span className="wf-callout-verdict-score wf-callout-verdict-comfort" data-testid="map-callout-hw-word">{word}</span>
    );
  }
  if (state === 'rating') return <Rating rating={rating} words={words} eventType={eventType} />;
  if (verdict.ruledOut) return <span className="wf-place-score" data-testid="map-callout-score"><RuledOutPill /></span>;
  // A wildlife hide's is a permanent label, not the muted line a place still waiting for a score shares.
  const quiet = state === 'comfort' ? 'wf-callout-verdict-comfort' : 'unscored';
  return <span className={`wf-callout-verdict-score ${quiet}`} data-testid="map-callout-score">{word}</span>;
}

Score.propTypes = {
  verdict: PropTypes.shape({
    state: PropTypes.string.isRequired, rating: PropTypes.number, word: PropTypes.string, ruledOut: PropTypes.bool,
  }).isRequired,
  words: PropTypes.bool.isRequired,
  eventType: PropTypes.string,
};

/**
 * Whether the new words can be read whole: every line of them inside the box the window's name sized, and the confidence
 * either inside it too or dropped whole below it.
 */
function wordsFit(box, words, confidence) {
  const room = box.getBoundingClientRect();
  const shown = (rect) => (rect.top + rect.bottom) / 2 <= room.bottom;
  const inside = (rect) => shown(rect) && rect.right <= room.right + 0.5;
  return [...words.getClientRects()].every(inside)
    && [...(confidence?.getClientRects() ?? [])].every((rect) => !shown(rect) || inside(rect));
}

/**
 * The quiet line while the forecast has moved: "slipped slightly since last night · medium confidence" in place of the window's name.
 * The name's own words stay, unseen, to size the line, so the block is never taller than before the answer arrived; the
 * new words are drawn over them, and where they need another line the confidence is the part that goes. Where the new
 * words themselves would be cut, the window's name stays instead.
 */
function MovedLine({
  when, kind, confidence, movedLine,
}) {
  const boxRef = useRef(null);
  const wordsRef = useRef(null);
  const confidenceRef = useRef(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    let live = true;
    const read = () => {
      if (live) setFits(wordsFit(boxRef.current, wordsRef.current, confidenceRef.current));
    };
    read();
    // A late font changes the words' width without changing the box.
    void document.fonts?.ready.then(read);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    observer?.observe(boxRef.current);
    return () => {
      live = false;
      observer?.disconnect();
    };
  }, [when, confidence, movedLine]);
  return (
    <>
      <span className={fits ? 'wf-place-when-ghost' : undefined} aria-hidden={fits ? 'true' : undefined}>
        <span className="wf-place-kind" data-kind={fits ? undefined : kind}>{when}</span>
        {confidence && ` · ${confidence}`}
      </span>
      <span
        ref={boxRef}
        className={fits ? 'wf-place-when-moved' : 'wf-place-when-moved wf-place-when-moved--out'}
        data-testid="map-callout-moved-line"
      >
        <span className="sr-only">{`${when}, `}</span>
        <span ref={wordsRef} className="wf-place-kind" data-kind={kind}>{movedLine}</span>
        {confidence && (
          <>
            {' '}
            <span ref={confidenceRef} className="wf-place-when-conf">{`· ${confidence}`}</span>
          </>
        )}
      </span>
    </>
  );
}

MovedLine.propTypes = {
  when: PropTypes.string.isRequired,
  kind: PropTypes.string.isRequired,
  confidence: PropTypes.string,
  movedLine: PropTypes.string.isRequired,
};

/**
 * The verdict line of the place card: the rating (or the state that replaces it), then a quiet line naming the window
 * and, for a rated upcoming solar window, how much the forecast is trusted. An aurora window keeps its level colour.
 *
 * @param {object} props
 * @param {{state: string, rating: ?number, word: ?string}} props.verdict {@code windowState}'s answer
 * @param {object} props.event the window on screen
 * @param {?object} props.slot the briefing slot, for its confidence
 * @param {?string} [props.auroraLevel] the alert level that colours an aurora window's word
 * @param {?string} [props.movedLine] "Worth it until last night", which takes the window's name's place while it is set
 */
export default function PlaceVerdict({
  verdict, event, slot, auroraLevel = null, movedLine = null,
}) {
  const { when, confidence } = verdictWhen(event, { rated: verdict.state === 'rating', slot });
  return (
    <div className="wf-place-verdict" data-testid="map-callout-verdict">
      <Score verdict={verdict} words={speaksWords(event)} eventType={event.eventType} />
      <span className={movedLine ? 'wf-place-when wf-place-when--moved' : 'wf-place-when'} data-testid="map-callout-when">
        {movedLine ? (
          <MovedLine when={when} kind={kindClass(event)} confidence={confidence} movedLine={movedLine} />
        ) : (
          <>
            <span className="wf-place-kind" data-kind={kindClass(event)} data-aurora-level={auroraLevel ?? undefined}>
              {when}
            </span>
            {confidence && ` · ${confidence}`}
          </>
        )}
      </span>
    </div>
  );
}

PlaceVerdict.propTypes = {
  verdict: PropTypes.object.isRequired,
  event: PropTypes.shape({
    kind: PropTypes.string, eventType: PropTypes.string, date: PropTypes.string, time: PropTypes.string,
  }).isRequired,
  slot: PropTypes.object,
  auroraLevel: PropTypes.string,
  movedLine: PropTypes.string,
};
