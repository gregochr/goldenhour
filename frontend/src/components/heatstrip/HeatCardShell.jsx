import React from 'react';
import PropTypes from 'prop-types';

/**
 * A card's own cell. An away window has no row to open (see {@code WindowFirstHeatStrip}'s comment): it keeps its
 * cell and its sun time and is not a control. Any other is a control, with the stretched `.wf-hc-hit` button first.
 *
 * @param {object} props
 * @param {string} props.date the card's day
 * @param {boolean} [props.away] an away window
 * @param {object} props.view what {@code heatCardView} derived for the card
 * @param {object} props.place the grid placement, as custom properties
 * @param {Function} props.onOpen the card was pressed
 * @param {React.ReactNode} props.children the card's visible face
 */
export default function HeatCardShell({
  date, away, view, place, onOpen, children,
}) {
  return away ? (
    <div
      data-testid="wf-heat-card"
      data-date={date}
      data-away="true"
      className={`${view.className} wf-hc-away`}
      style={place}
    >
      {children}
    </div>
  ) : (
    // ⚠️ A `div` holding a stretched button, not a `<button>` holding the visible spans (WCAG 2.5.3, axe
    // `label-content-name-mismatch`, a11y-heat-card-plan.md). axe counts an `aria-hidden` child as visible
    // text and joins the siblings with no separator, then wants that run INSIDE the name; the card's visible
    // text (sun word, time, verdict, region labels, the Spread numbers, the pick's words) is in no sentence a
    // person would want read aloud. The rule only applies to a control that HAS visible text, so the control
    // is now a transparent button whose only content is the sentence, and the visible card is its sibling
    // text. A reader hears exactly what they did.
    //
    // The pointer and the keyboard take different routes, on purpose (plan A1). `.wf-hc-hit` is
    // `pointer-events: none`, so a pointer lands on the CARD: its `title` tooltips, the week's best notch's overhang
    // and `cursor: pointer` all stay as they were. The keyboard and assistive tech activate the focused
    // button, whose `click` bubbles up to this `onClick` (once, because no pointer ever targets the button).
    // A pointer click focuses the button first: a `div` takes no focus, and without it `activeElement` would
    // be `<body>` when the window sheet opens, so focus restore and Back would return there.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- the keyboard and AT path is the inner `.wf-hc-hit` button; the div's click only serves the pointer
    <div
      data-testid="wf-heat-card"
      data-date={date}
      data-control="true"
      // The same attribute name the region band's swatch uses for the same state, so the two
      // unscored marks on the Plan screen are one convention rather than two. It drives no
      // colour here: the mark is the canvas hatch, and dimming the verdict word instead would
      // put "Poor" — measured to AA in `index.css`, and the one word a reader most needs at a
      // glance — back under the floor that measurement set.
      data-unscored={view.notScored ? 'true' : undefined}
      // Ask PhotoCast's selected pick (F5): a highlight only, it never opens a window.
      data-ask-highlight={view.askRank !== null ? 'true' : undefined}
      className={view.className}
      style={place}
      onClick={(event) => {
        event.currentTarget.querySelector('.wf-hc-hit')?.focus({ preventScroll: true });
        onOpen();
      }}
    >
      {/* ⚠️ A plain button: since G2a a card opens the Map tab with its window selected (no dialog, no
          disclosure), so neither `aria-haspopup` nor `aria-expanded` applies; its name opens with
          "Open <window> on the map".

          `aria-labelledby` at the visually-hidden sentence, rather than leaving
          name-from-contents to find it. Both routes end at the same string, but this one is
          explicit: every accessible-name implementation honours an IDREF, whereas
          name-from-contents has to walk into a clipped 1px box — and a tree dump of the running
          app showed these buttons with NO computed name while every sibling control that uses an
          IDREF or a label was named. Still not an `aria-label`: the label is real text in the
          document, built from the same values the visible words are, so it cannot drift and WCAG
          2.5.3's label-in-name holds by construction.

          ⚠️ FIRST in the card, and the position is load-bearing. It is an absolutely positioned box over the
          whole card, and one placed AFTER the canvas well paints above it, which makes the engine promote it
          to its own compositing layer over the canvas: measured in Chromium, that alone shifted the heat
          field's pixels by one level on ~40,000 of them. First, it paints below the positioned canvas well
          and the week's best notch (tree order within the z-index: auto layer) and above only the unpositioned
          text, so nothing is promoted and the card renders pixel-for-pixel as it did. The focus ring it
          draws sits outside the card and is hidden behind the notch where they cross, as the card's own
          ring always was. */}
      <button
        type="button"
        className="wf-hc-hit"
        data-testid="wf-heat-card-button"
        aria-labelledby={view.nameId}
      >
        <span id={view.nameId} className="sr-only">{view.accessibleName}</span>
      </button>
      {children}
    </div>
  );
}

HeatCardShell.propTypes = {
  date: PropTypes.string.isRequired,
  away: PropTypes.bool,
  view: PropTypes.shape({
    notScored: PropTypes.bool,
    askRank: PropTypes.number,
    className: PropTypes.string,
    nameId: PropTypes.string,
    accessibleName: PropTypes.string,
  }).isRequired,
  place: PropTypes.object.isRequired,
  onOpen: PropTypes.func.isRequired,
  children: PropTypes.node,
};
