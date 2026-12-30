import PropTypes from 'prop-types';

/** Up arrow — the spot wants the water HIGHER than the light gives it (`map-tide-v5.js:159`). */
const ARROW_UP = 'M17.5 6.8V1.2M15.4 3.3L17.5 1.2L19.6 3.3';
/** Down arrow — the spot wants the water LOWER than the light gives it (`map-tide-v5.js:160`). */
const ARROW_DOWN = 'M17.5 1.2V6.8M15.4 4.7L17.5 6.8L19.6 4.7';

/** Up-and-down arrow — a miss with no served direction (the spot's wanted sets straddle this water). */
const ARROW_EITHER = 'M17.5 1.2V6.8M15.4 3.3L17.5 1.2L19.6 3.3M15.4 4.7L17.5 6.8L19.6 4.7';

/** Stroke widths of the slot's mark: the arrow's own, and the letter's (tuned to the old 7.2px bold glyph). */
const ARROW_STROKE = '1.4';
const LETTER_STROKE = '1.2';
/**
 * The match side's own letter, drawn in the arrow's slot as a stroked PATH (see the header doc: an SVG
 * `<text>` would be read by axe as visible label text). Centred on x=17.5, y 2.1 to 6.4.
 */
const STATE_LETTER = { HIGH: 'H', MID: 'M', LOW: 'L' };
const LETTER_PATH = {
  H: 'M16.2 2.1V6.4M18.9 2.1V6.4M16.2 4.2H18.9',
  M: 'M16.1 6.4V2.1L17.55 4.6L19 2.1V6.4',
  L: 'M16.5 2.1V6.4H18.9',
};

/** What the slot draws: the arrow of a miss, else the matched state's letter, else nothing. */
function tideMark(shortfall, state, tier) {
  let arrow = tier === 'miss' ? ARROW_EITHER : null;
  if (shortfall === 'HIGHER') arrow = ARROW_UP;
  if (shortfall === 'LOWER') arrow = ARROW_DOWN;
  return { arrow, letter: !arrow && state ? STATE_LETTER[state] : null };
}

/**
 * The tide-alignment glyph — the served preference-axis tier for this window and this spot
 * (tide-window-plan.md §3 T4 item 2, superseding bundle rev 2's on-the-light-only glyph — §1 #6 /
 * §4 #11 record why the SAME wave now answers a different question).
 *
 * <p>The design bundle's own `TIDEGLYPH`/`missGlyph` paths verbatim (`map-tide-v5.js:152–161`),
 * extracted because three surfaces draw one or the other: the map label chip, the card's tide
 * row (T5) and the region panel's location rows. The tooltip's third line
 * states the same fact in words alone — no glyph, so it is not a fourth mount. Copied into the first two independently once already, and a further copy of a
 * bezier nobody can proof-read is how the map ends up with two subtly different waves.
 *
 * <p><b>{@code shortfall}</b> is null for a match (or for "no served tide fact at all" — a caller
 * simply does not mount this component then) and draws the PLAIN wave; {@code 'HIGHER'}/
 * {@code 'LOWER'} draw the wave WITH the bundle's arrow variant, pointing the direction the water
 * needs to move — never derived here from a level or a threshold (that comparison is
 * {@code BriefingSlot.TideInfo.tideShortfall}, served; CLAUDE.md's Backend-heavy rule). A set that
 * straddles the state has no served shortfall: told {@code tier='miss'} it draws an up-and-down
 * arrow, so it cannot read as the plain wave of an untimed match, which only colour would part
 * (golden-labels-plan.md §7); without the tier it draws the plain wave, never guessing a direction.
 *
 * <p>A match that is good water but not timed to the light passes no state (`mapTideFit.matchState`), so it
 * draws the plain wave.
 *
 * <p><b>{@code state}</b> is the match side's own counterpart of the arrow (tide-window-plan.md §4
 * #21): a miss spends the wide box's extra 7px on a direction, and a match now spends the same
 * space on the water it matched — H, M or L, drawn in the SAME slot the arrow occupies. Two
 * neighbouring coastal spots can otherwise show different glyphs for one identical tide (a plain
 * wave here, an arrow two kilometres away) purely because their wanted sets differ, which reads as
 * a contradiction rather than as two different questions answered correctly. Read only when
 * {@code shortfall} is null — an arrow always wins, since a miss has nothing to letter and the
 * class's one wide slot cannot hold both. A match with {@code state} null (should not happen for a
 * served match, but this component stays defensive) draws the ordinary plain 14×8 wave, exactly as
 * before this letter existed.
 *
 * <p><b>The letter is a stroked {@code <path>} (with {@code data-letter}), never SVG {@code <text>}.</b>
 * axe's {@code label-content-name-mismatch} rule (WCAG 2.5.3) counts SVG text as visible label text
 * even inside {@code aria-hidden}, so a text letter made the chip's visible string "Bamburgh M 4"
 * while its accessible name says "mid tide, right here". The letter is symbolic, drawn as an icon
 * stroke, and the name carries its meaning. This is the map chip's label-in-name fix.
 *
 * <p><b>Always `aria-hidden`.</b> It is a glyph, not a label: every mount states the fact in words
 * beside it — the callout's block heading, the chip/Pins tooltip line, the panel row's `sr-only`
 * span — because a bare wave (arrow, letter or neither) announces as nothing at all. `currentColor`
 * so each mount's own ink rule (`--color-tide` on a match, the muted ink a miss's own CSS applies)
 * decides the colour.
 */
export default function TideWave({
  className = undefined, testId = undefined, shortfall = null, state = null, tier = undefined,
}) {
  const { arrow, letter } = tideMark(shortfall, state, tier);
  const wide = Boolean(arrow || letter);
  return (
    // ⚠️ `width`/`height` attributes, not only a `viewBox`. Tailwind's preflight sets
    // `svg { display: block }`, so a `viewBox`-only SVG with no CSS size takes the full width of its
    // container — measured 399.98 × 228.56px unclassed. Every mount today happens to size it
    // (`.wf-tide-fit svg`, `.wf-maplab-chip-tw`, `.wf-reg-tide`), but the whole point of the
    // extraction is that a fourth is easy, and a fourth that forgets the class would get a
    // full-width wave with nothing to catch it. A CSS rule still overrides these. The `data-wide`
    // attribute (T4, now also the match-letter's hook) is the wide variant's own flag — its 21×8
    // viewBox needs a wider box than the 14×8 plain wave's, and every mount's CSS keys its widened
    // rule off this attribute rather than a second class, so a caller never has to know which glyph
    // variant it asked for.
    <svg
      className={className}
      data-testid={testId}
      data-wide={wide ? 'true' : undefined}
      data-tier={tier}
      viewBox={wide ? '0 0 21 8' : '0 0 14 8'}
      width={wide ? '21' : '14'}
      height="8"
      aria-hidden="true"
    >
      <path
        d="M0.6 5.6C3 5.6 3 2.4 5.4 2.4S7.8 5.6 10.2 5.6 12.6 2.4 13.4 2.4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {(arrow || letter) && (
        // The arrow's own slot (x centred on 17.5, the arrow's own axis) — the arrow and the letter
        // never draw together, so one element serves both and a fourth mount never has to choose.
        <path
          d={arrow ?? LETTER_PATH[letter]}
          data-letter={letter ?? undefined}
          fill="none"
          stroke="currentColor"
          strokeWidth={arrow ? ARROW_STROKE : LETTER_STROKE}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

TideWave.propTypes = {
  className: PropTypes.string,
  testId: PropTypes.string,
  shortfall: PropTypes.oneOf(['HIGHER', 'LOWER']),
  /** The served tier: a miss with no shortfall draws the up-and-down arrow; also `data-tier` for a mount's ink. */
  tier: PropTypes.oneOf(['match', 'miss']),
  /** The matched state, read only when `shortfall` is null — an arrow always wins. */
  state: PropTypes.oneOf(['HIGH', 'MID', 'LOW']),
};
