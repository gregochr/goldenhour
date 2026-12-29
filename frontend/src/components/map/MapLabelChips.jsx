import PropTypes from 'prop-types';
import { hasRatedBadge } from '../../utils/mapLabels.js';
import { rankBadge, rankOnPress } from '../../utils/askPickChip.js';
import { pickChipModel, placeChipModel } from '../../utils/mapLabelLayout.js';
import { TopicBadges } from './MapTopicSymbols.jsx';
import RatedBadge from './RatedBadge.jsx';
import VerdictMark from '../shared/VerdictMark.jsx';
import TideWave from './TideWave.jsx';
import { matchState } from '../../utils/mapTideFit.js';
import { ratingFace } from '../../utils/ratingFace.js';
import { RULED_OUT_FACE } from '../../utils/standDown.js';
import { NIGHT_TYPE } from '../../utils/askNights.js';
import { FavouriteMark } from '../shared/FavouriteToggle.jsx';

/**
 * The label layer's location chip (code-quality-plan.md §4.1): an Ask PhotoCast pick or an ordinary place.
 * Each variant renders exactly the button `MapLabels` used to render inline, with its ref, inline position and
 * handlers handed in; none holds state.
 *
 * <p>⚠️ ONE component, one root `<button>`: a place whose `askPick` appears or disappears keeps the same DOM
 * node (as it did when both variants were one inline `<button key={spot.name}>`), so focus stays on it and a
 * resting pointer does not re-enter it and reopen a tooltip. Never split the variants into two component types.
 */

/**
 * Ask PhotoCast's pick chip (F3): built from the PICK'S OWN window — its rank circle, that window's mark, name and
 * short window — with no tide glyph and no tooltip, because both would speak for
 * the window on screen, which is not necessarily this pick's. The accessible name is the card's own, so a pick
 * is one thing to a screen reader on the map and in the answer; it opens with the chip's visible run (label in
 * name). {@code data-compact} (set only once placed) is the bare circle.
 *
 * @param {object} props
 * @param {object} props.spot the place, carrying {@code askPick}
 * @param {Function} props.refCallback files the node under its name
 * @param {object} props.style the inline position
 * @param {boolean} props.compact whether the pick is drawn as its bare rank circle
 * @param {?string} props.selectedName the selected place's name
 * @param {?Set<string>} props.warnCovered the names inside the picked-out warning, or null
 * @param {?Function} props.onSelect called with the place's name when no pick handler is given
 * @param {?Function} props.onSelectAskPick called with the pick's rank
 * @returns {import('react').ReactElement} the chip's button
 */
function pickButton({
  spot, refCallback, style, compact, selectedName, warnCovered, onSelect, onSelectAskPick,
}) {
  const pick = spot.askPick;
  const model = pickChipModel({ spot, selectedName, warnCovered });
  return (
    <button
      type="button"
      ref={refCallback}
      className="wf-maplab-chip wf-maplab-pick"
      data-testid="map-label-chip"
      data-ask="pick"
      data-ask-rank={pick.rank}
      data-ask-ranks={model.dataAskRanks}
      data-ask-selected={model.dataAskSelected}
      data-rating={Number.isFinite(pick.rating) ? pick.rating : undefined}
      data-topic-mark={model.dataTopicMark}
      data-warn={model.dataWarn}
      data-compact={compact ? 'true' : undefined}
      data-selected={model.dataSelected}
      style={style}
      aria-label={model.ariaLabel}
      aria-current={model.ariaCurrent}
      onClick={(pressEvent) => {
        // ⚠️ Focuses itself first: macOS and iOS Safari do not focus a tapped <button>, and on the phone a pick
        // press no longer expands the Ask section (whose `park()` used to rescue focus), so without this focus
        // is on <body> and the pane's Escape rule never fires. The `MapCallout` pattern. `preventScroll`: the
        // map frame must not jump.
        pressEvent.currentTarget.focus({ preventScroll: true });
        if (onSelectAskPick) onSelectAskPick(rankOnPress(pick));
        else onSelect?.(spot.name);
      }}
    >
      {/* The place's topic badges lead the chip (decorative: the card's own name stays the chip's name, and the
          callout's topic line names them). Hidden on the bare rank circle, which gets badges alone instead. */}
      <TopicBadges marks={spot.topicMarks} />
      <span
        className="wf-maplab-pick-rk"
        data-multi={model.dataMulti}
        aria-hidden="true"
      >
        {rankBadge(pick)}
      </span>
      {/* Separators for axe's label-in-name (WCAG 2.5.3), which glues sibling text ("Whitby
          Sat AM"); the chip is inline-flex, so they are not drawn. */}
      {Number.isFinite(pick.rating) && <VerdictMark rating={pick.rating} eventType={pick.eventType} />}
      {' '}
      <b className="wf-maplab-chip-n wf-maplab-pick-n" aria-hidden="true">{spot.name}</b>
      {' '}
      <span className="wf-maplab-pick-w" aria-hidden="true">{pick.shortWindow}</span>
      {' '}
    </button>
  );
}

/** The label style `map.css` draws for a place: the word's mark name on a words window, else why it has no rating. */
function labelMark({
  outside, ruledOut, hasRating, rating, words, eventType,
}) {
  if (outside) return 'outside';
  if (ruledOut) return RULED_OUT_FACE.mark;
  if (!hasRating) return 'unrated';
  return words ? ratingFace(rating, true, eventType).mark : undefined;
}

/**
 * The mark ahead of a label's name: a small cross for a place outside the reader's sub-regions, else the element
 * `map.css` shapes from the label's `data-mark` (a hollow ring for a place with no rating yet, or the word's own
 * shape), and on a past window the ramp's swatch. A Standout draws none: its whole plate is the mark.
 *
 * @param {object} props
 * @param {boolean} props.outside whether the place is outside the reader's sub-regions
 * @param {boolean} props.hasRating whether the place has a rating
 * @param {?number} props.rating the rating
 * @param {boolean} props.words whether the window speaks words
 * @param {Function} props.rampHex score to {@code '#rrggbb'}
 * @param {string} [props.mark] the label's {@code data-mark}
 * @returns {?import('react').ReactElement} the mark
 */
function ChipMark({
  outside, ruledOut, hasRating, rating, words, rampHex, mark,
}) {
  if (mark === 'standout') return null;
  if (outside) {
    return (
      <svg
        className="wf-plabel-mark"
        viewBox="0 0 8 8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        aria-hidden="true"
        data-testid="map-label-chip-outside"
      >
        <path d="M1 1l6 6M7 1 1 7" />
      </svg>
    );
  }
  // Shaped by the label's `data-mark`, on a past window too: no swatch, and no star.
  if (ruledOut) return <i aria-hidden="true" className="wf-plabel-mark" />;
  if (!hasRating) {
    return <i aria-hidden="true" className="wf-plabel-mark" data-testid="map-label-chip-unrated" />;
  }
  if (words) return <i aria-hidden="true" className="wf-plabel-mark" />;
  return <i aria-hidden="true" className="wf-maplab-chip-m" style={{ background: rampHex(rating) }} />;
}

ChipMark.propTypes = {
  outside: PropTypes.bool.isRequired,
  ruledOut: PropTypes.bool.isRequired,
  hasRating: PropTypes.bool.isRequired,
  rating: PropTypes.number,
  words: PropTypes.bool.isRequired,
  rampHex: PropTypes.func.isRequired,
  mark: PropTypes.string,
};

/** The ✓ of a planned place (plan-a-shoot-plan.md §4): a mark only, its words in the chip's name. */
export function PlannedMark() {
  return <span className="wf-plan-tick" aria-hidden="true" data-testid="planned-mark">✓</span>;
}

/**
 * An ordinary location label (the "Lit end" label): the rating's mark, the topic badges, the name, the star rating on a
 * past window, the tide glyph, the planned tick, the bookmark mark and, on a past window the reader rated,
 * the rated badge.
 *
 * @param {object} props
 * @param {object} props.spot the place
 * @param {Function} props.refCallback files the node under its name
 * @param {object} props.style the inline position
 * @param {?string} props.selectedName the selected place's name
 * @param {boolean} props.askActive whether an answer's picks are on the map (every other chip steps back)
 * @param {?Set<string>} props.warnCovered the names inside the picked-out warning, or null
 * @param {boolean} props.bookmarked whether the reader bookmarked the place
 * @param {boolean} props.planned whether the place is in the reader's plan for this window
 * @param {boolean} props.words whether the window speaks words: the label's style then says the rating, so no
 *   figure follows the name
 * @param {Function} props.rampHex score to {@code '#rrggbb'}
 * @param {Function} props.onPress called when the chip is pressed (hides any tooltip, then selects)
 * @param {Function} props.onTipEnter called with the pointer-enter event
 * @param {Function} props.onTipMove called with the pointer-move event
 * @param {Function} props.onTipLeave called on pointer-leave
 * @returns {import('react').ReactElement} the chip's button
 */
function placeButton({
  spot, refCallback, style, selectedName, askActive, warnCovered, bookmarked, planned, words, eventType, rampHex, onPress,
  onTipEnter, onTipMove, onTipLeave,
}) {
  const model = placeChipModel({
    spot, selectedName, askActive, warnCovered, bookmarked, planned, words, eventType,
  });
  const { tideTier } = model;
  const mark = labelMark({
    outside: model.outside, ruledOut: model.ruledOut, hasRating: model.hasRating, rating: spot.rating, words, eventType,
  });
  return (
    <button
      type="button"
      ref={refCallback}
      className="wf-maplab-chip wf-plabel"
      data-mark={mark}
      // An aurora night's marks are its own greens (index.css).
      data-night={eventType === NIGHT_TYPE.AURORA ? 'aurora' : undefined}
      data-testid="map-label-chip"
      data-selected={model.dataSelected}
      data-gated={model.dataGated}
      // The corner badge hangs over the label's end: map.css pads that end so the last item clears it.
      data-rated={!model.outside && hasRatedBadge(spot) ? 'true' : undefined}
      data-tide={model.dataTide}
      data-rating={model.hasRating && !model.outside ? spot.rating : undefined}
      // A place the selected hot topics mark keeps full strength while the rest step back: the dim rule excludes it.
      data-topic-mark={model.dataTopicMark}
      // While an answer's picks are on the map every OTHER chip steps back (opacity .25, which beats the tide
      // rule's .72 — see the cascade in index.css).
      data-ask={model.dataAsk}
      // Inside or outside the picked-out warning (index.css's warning fade; absent while no lens is on).
      data-warn={model.dataWarn}
      style={style}
      aria-label={model.ariaLabel}
      onClick={onPress}
      onPointerEnter={onTipEnter}
      onPointerMove={onTipMove}
      onPointerLeave={onTipLeave}
    >
      <ChipMark
        outside={model.outside}
        ruledOut={model.ruledOut}
        hasRating={model.hasRating}
        rating={spot.rating}
        words={words}
        rampHex={rampHex}
        mark={mark}
      />
      {/* The topics marking this place follow the mark, inside its own element so the placer measures them. */}
      <TopicBadges marks={spot.topicMarks} />
      <b className="wf-maplab-chip-n">{spot.name}</b>
      {/* A text separator between the flex items: axe's label-in-name check glues sibling text
          ("Ridge4"), and a space between flex items renders nothing. Do not remove. */}
      {' '}
      {model.hasRating && !words && <em className="wf-maplab-chip-r">{ratingFace(spot.rating, false).text}</em>}
      {tideTier && (
        // A glyph, not a second number: `shortfall` is null for a match, so the plain wave still draws there;
        // for a miss it is the served `HIGHER`/`LOWER` direction, or null for a straddling want, which
        // `TideWave` itself draws as the plain wave rather than guessing.
        <TideWave
          className="wf-maplab-chip-tw"
          testId="map-label-chip-tide"
          shortfall={tideTier === 'miss' ? spot.tideShortfall : null}
          state={matchState(tideTier, spot.tideState, spot.tideTimed)}
        />
      )}
      {planned && <PlannedMark />}
      {/* Your places (F4): a mark and nothing more, for a place the reader bookmarked itself. No z-order, no
          ranking: chip selection above never reads it. */}
      <FavouriteMark id={spot.id} />
      {' '}
      {!model.outside && hasRatedBadge(spot) && <RatedBadge value={spot.myRating} />}
    </button>
  );
}

/**
 * One location chip: the pick's button when the place carries an Ask pick, else the ordinary place's button. The
 * props of the variant not drawn are ignored.
 *
 * @param {object} props the props of {@code pickButton} (when {@code spot.askPick}) or of {@code placeButton}
 * @returns {import('react').ReactElement} the chip's button
 */
export function LocationChip(props) {
  const { spot } = props;
  return spot.askPick ? pickButton(props) : placeButton(props);
}

LocationChip.propTypes = {
  spot: PropTypes.shape({
    name: PropTypes.string.isRequired,
    id: PropTypes.number,
    rating: PropTypes.number,
    tideShortfall: PropTypes.string,
    tideState: PropTypes.string,
    myRating: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    topicMarks: PropTypes.arrayOf(PropTypes.shape({ type: PropTypes.string.isRequired })),
    askPick: PropTypes.shape({
      rank: PropTypes.number.isRequired,
      shortWindow: PropTypes.string,
      rating: PropTypes.number,
      eventType: PropTypes.string,
    }),
  }).isRequired,
  refCallback: PropTypes.func.isRequired,
  style: PropTypes.shape({}).isRequired,
  compact: PropTypes.bool,
  selectedName: PropTypes.string,
  askActive: PropTypes.bool,
  warnCovered: PropTypes.instanceOf(Set),
  bookmarked: PropTypes.bool,
  planned: PropTypes.bool,
  words: PropTypes.bool,
  rampHex: PropTypes.func,
  eventType: PropTypes.string,
  onSelect: PropTypes.func,
  onSelectAskPick: PropTypes.func,
  onPress: PropTypes.func,
  onTipEnter: PropTypes.func,
  onTipMove: PropTypes.func,
  onTipLeave: PropTypes.func,
};
