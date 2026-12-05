import React from 'react';
import PropTypes from 'prop-types';

/**
 * The change line, under the footer and above the beyond line: a statement about the whole matrix. Only when something
 * moved: the bare "Last forecast run 6h ago" moved into the This week `?` panel (strip-back-plan.md SB1), so this line
 * is the one place the age sits beside the movement it explains.
 *
 * <p>⚠️ THE PREPOSITION IS "AT", NEVER "SINCE": the delta's basis is the build BEFORE the one whose age this line
 * prints, so "since the last forecast run 52m ago" would claim the one interval in which almost none of the
 * movement happened. "Changed at" attributes the change to the run, which is true of the run-to-run component and
 * honest about the rest. The age stays `generatedAt` (not `previousGeneratedAt`), the stamp the whole screen uses.
 *
 * @param {object} props
 * @param {Array<{key: string, label: string, regionName: string, chip: object}>} props.movers the windows that moved;
 *        none draws nothing
 * @param {?string} [props.runAge] the last forecast run's age, already formatted by the shell
 */
export default function HeatStripChange({ movers, runAge }) {
  if (movers.length === 0) return null;
  return (
    <p data-testid="wf-heat-change" className="wf-hstrip-change">
      {runAge
        ? `Changed at the last forecast run, ${runAge}`
        : 'Changed at the last forecast run'}
      {movers.map((mover) => (
        <span key={mover.key} data-testid="wf-heat-change-item">
          {/* ⚠️ THE SEPARATOR AND THE REGION SIT OUTSIDE THE `nowrap` ATOM, and that is a
              reflow fix rather than a preference. With `white-space: nowrap` on the whole item
              the clause was ONE unbreakable run — JSX strips the whitespace-only lines between
              array elements, so the last break opportunity in the paragraph was the space
              before the run age, and a 25-character region name (the arm's own
              "Northumberland & Tyneside") put ~328px of unbreakable text into a 315px line at
              375px. That is a horizontal page scroller, which is exactly what `.wf-hstrip`'s
              own comment says this surface exists not to be. Only `label ▲0.6` may not break.

              The middle dot is `aria-hidden` with a real comma beside it: NVDA, JAWS and
              VoiceOver do not speak `·` at default punctuation levels and do not pause on it,
              so without the comma the clauses fuse into one run-on — while this file's own
              accessible-name rule is that "the comma-separated form is what a screen reader
              pauses on". */}
          <span aria-hidden="true">{' · '}</span>
          <span className="sr-only">{', '}</span>
          <span className="wf-hstrip-chg">
            {mover.label}
            {' '}
            {/* The glyph carries the direction visually and is unreadable aloud, so it is
                hidden and the words beside it say the same thing — the treatment the region
                band's direction dots already use. */}
            <b
              data-testid="wf-heat-change-mark"
              data-tone={mover.chip.tone}
              aria-hidden="true"
            >
              {mover.chip.mark}
            </b>
          </span>
          <span className="sr-only">{` ${mover.chip.shortSpoken}`}</span>
          {` in ${mover.regionName}`}
        </span>
      ))}
    </p>
  );
}

HeatStripChange.propTypes = {
  movers: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    label: PropTypes.string,
    regionName: PropTypes.string,
    chip: PropTypes.shape({
      tone: PropTypes.string,
      mark: PropTypes.string,
      shortSpoken: PropTypes.string,
    }).isRequired,
  })).isRequired,
  runAge: PropTypes.string,
};
