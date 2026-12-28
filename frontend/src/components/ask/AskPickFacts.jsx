import PropTypes from 'prop-types';
import MarkedRating from '../shared/MarkedRating.jsx';
import TideWave from '../map/TideWave.jsx';
import VerdictMark from '../map/VerdictMark.jsx';
import { useTheme } from '../../hooks/useTheme.js';
import { NIGHT_TYPE } from '../../utils/askNights.js';
import { rampForKind } from '../../utils/kindRamp.js';
import { ratingFace } from '../../utils/ratingFace.js';
import { sentenceStart } from '../../utils/sentenceStart.js';
import { matchState } from '../../utils/mapTideFit.js';
import { STATE_WORD } from '../../utils/windowFirstRows.js';

/**
 * The facts a pick card and its "Plan this" view both print about one pick, written once: the verdict
 * word with its mark, the tide glyph with its state word and clause, and the "Sat 06:12" time. Each is
 * a join over the card {@code buildPickCards} built from served data; nothing here is computed.
 *
 * <p>The two hosts differ only in the wrapper they draw around a fact (the card's score pill and the
 * plan view's carry different test-ids and one extra class) and in whether the tide's spoken clause
 * leads with its own "Tide: ". Every surface says Tide exactly once (owner decision, 2026-10-08): the
 * card has no visible label, so its clause carries the word; the plan view's cell has a {@code <dt>}
 * that already says Tide, so its clause is bare — a screen reader reading straight through would
 * otherwise say it twice.
 */

/**
 * "Sat 06:12" — the weekday and the served event time, or the weekday alone with no time. A NIGHT pick
 * reads "Tonight" then "21:40–05:10" as separate facts: the night's own word (the Map pill's) and its served dark window, or the
 * word alone when the window is not served.
 *
 * @param {{dayWord: string, eventTime: ?string, night: ?boolean, nightWord: ?string,
 *        nightWindow: ?string}} card
 * @returns {string[]} the facts, for {@code Facts}
 */
export function pickWhen(card) {
  if (card.night) return [card.nightWord, card.nightWindow].filter(Boolean);
  return [card.eventTime ? `${card.dayWord} ${card.eventTime}` : card.dayWord];
}

/** The two ratings a night card can carry, primary first: the pick's own kind, then the other if held. */
function nightScores(card) {
  const sky = {
    key: 'astro', eventType: NIGHT_TYPE.ASTRO, rating: card.astroStars, word: 'sky', spoken: 'Sky forecast',
  };
  const aurora = {
    key: 'aurora', eventType: NIGHT_TYPE.AURORA, rating: card.auroraStars, word: 'aurora', spoken: 'Aurora forecast',
  };
  const ordered = card.kind === 'aurora' ? [aurora, sky] : [sky, aurora];
  return ordered.filter((figure) => figure.rating != null);
}

/**
 * A NIGHT pick's ratings (`docs/engineering/night-words-plan.md` N7): "sky" with its mark and word for the astro
 * forecast and, beside it when the reader has one, "aurora" with its own, the pick's own kind first. Each mark is
 * coloured by its own kind, and a 5 is Standout on the aurora one only. The visible forms are {@code aria-hidden}
 * and a spoken form says each once ("Sky forecast Worth it").
 *
 * @param {object} props
 * @param {object} props.card a night card of {@code buildPickCards}
 * @param {string} props.testId the group's {@code data-testid}; each pill's is {@code `${testId}-sky|aurora`}
 */
export function NightScore({ card, testId }) {
  const theme = useTheme();
  const figures = nightScores(card);
  if (figures.length === 0) return null;
  return (
    <span className="wf-ask-scs" data-testid={testId}>
      {figures.map((figure) => {
        const face = ratingFace(figure.rating, true, figure.eventType);
        return (
          <span
            key={figure.key}
            className="wf-ask-sc wf-ask-sc-night"
            data-kind={figure.key}
            data-rating={figure.rating}
            data-testid={`${testId}-${figure.key === 'astro' ? 'sky' : 'aurora'}`}
          >
            <span aria-hidden="true">
              {`${figure.word} `}
              <VerdictMark
                rating={figure.rating}
                color={rampForKind(figure.eventType, theme).hex(figure.rating)}
                eventType={figure.eventType}
              />
              {` ${face.text}`}
            </span>
            <span className="sr-only">{`${figure.spoken} ${face.spoken}`}</span>
          </span>
        );
      })}
    </span>
  );
}

NightScore.propTypes = {
  card: PropTypes.shape({
    kind: PropTypes.string,
    astroStars: PropTypes.number,
    auroraStars: PropTypes.number,
  }).isRequired,
  testId: PropTypes.string.isRequired,
};

/** The kind badge's word for a day card: the served SUNRISE / SUNSET type read as a word (the `data-target` keeps the enum). */
export function dayKindWord(card) {
  return sentenceStart(String(card.targetType ?? '').toLowerCase());
}

/** The kind badge's word for a night card: "Astro" or "Aurora" — the Map's own night kind chips. */
export function nightKindWord(card) {
  return card.kind === 'aurora' ? 'Aurora' : 'Astro';
}

/**
 * A sunrise or sunset pick's verdict, in the score pill: the word's mark and the word, "Standout" at 5 with "Worth it"
 * spoken after it. A place with no rating prints its served word ("Not rated", "Not scored") with no mark.
 *
 * @param {object} props
 * @param {object} props.card a card of {@code buildPickCards}
 * @param {string} props.testId the pill's {@code data-testid}
 * @param {string} [props.className] extra classes after the pill's own {@code wf-ask-sc}
 */
export function PickScore({ card, testId, className = undefined }) {
  return (
    <span
      className={className ? `wf-ask-sc ${className}` : 'wf-ask-sc'}
      data-tier={card.verdict}
      data-testid={testId}
    >
      {card.rating == null ? card.verdictLabel : <MarkedRating rating={card.rating} />}
    </span>
  );
}

PickScore.propTypes = {
  card: PropTypes.shape({
    verdict: PropTypes.string.isRequired,
    verdictLabel: PropTypes.string.isRequired,
    rating: PropTypes.number,
  }).isRequired,
  testId: PropTypes.string.isRequired,
  className: PropTypes.string,
};

/**
 * The tide fact's contents: the wave glyph (a letter for a match, an arrow for a miss — the map
 * chip's own), the served state word ("good water" for a match not timed to the light), and the accessible clause. The visible words are
 * {@code aria-hidden} and the clause stands in for them, so the one fact is said once.
 *
 * <p>A fragment, not a wrapper: the card puts it in its {@code wf-ask-tide} span, the plan view in the
 * Tide cell's {@code dd}.
 *
 * @param {object} props
 * @param {{tier: string, state: ?string, shortfall: ?string, clause: ?string}} props.tide
 * @param {boolean} [props.labelled=true] lead the spoken clause with "Tide: "; false where an adjacent
 *        label (the plan view's {@code <dt>}) already says it
 */
export function PickTide({ tide, labelled = true }) {
  // A match not timed to the light says so in words: the bare state ("mid tide") would read as no fit.
  const untimed = tide.tier === 'match' && tide.timed === false;
  const words = untimed ? 'good water' : STATE_WORD[tide.state];
  return (
    <>
      <TideWave
        className="wf-ask-tide-wave"
        shortfall={tide.tier === 'miss' ? tide.shortfall : null}
        state={matchState(tide.tier, tide.state, tide.timed)}
      />
      {words && (
        <span aria-hidden="true">{` ${words}`}</span>
      )}
      {tide.clause && (
        <span className="sr-only">{labelled ? `Tide: ${tide.clause}` : tide.clause}</span>
      )}
    </>
  );
}

PickTide.propTypes = {
  tide: PropTypes.shape({
    tier: PropTypes.oneOf(['match', 'miss']).isRequired,
    state: PropTypes.string,
    timed: PropTypes.bool,
    shortfall: PropTypes.string,
    clause: PropTypes.string,
  }).isRequired,
  labelled: PropTypes.bool,
};
