import React from 'react';
import PropTypes from 'prop-types';
import CloseButton from '../shared/CloseButton.jsx';
import WarningChip from '../WarningChip.jsx';
import { useWarnings } from '../../context/WarningsContext.jsx';
import { staleLine } from '../../utils/warnings.js';
import { lensStripModel } from '../../utils/warningLens.js';

/**
 * The warning lens's strip (weather-warnings-plan.md section 16.6, WW3): the one line that says a Met Office warning's
 * places are picked out on the map, with the way to stop. {@code [chip] 23 places inside · ✕}, and with a region
 * {@code · 14 in Northumberland & Tyneside}, and when the reader's own filters hide some {@code · 3 hidden by your
 * filters}.
 *
 * <p>⚠️ Screen-spec section 4, a new element on the map: it is ONE row of {@code --h-row} (36 px) inside
 * {@code .wf-map-chrome-tl}, under the warning chips (and beside the Find-area row, which may stand with it), so the
 * group's height observer re-places the labels when it appears; it displaces the label obstacle by that 36 px and
 * nothing else, and the group's own width bound (504 px on a laptop) is not touched, because the row is
 * {@code w-[24rem] min-w-full max-w-full}. A long line wraps rather than truncating.
 *
 * <p>The level colour is on the chip only. The strip draws no area, outline or shading; the chip is text.
 * The licence's attribution is the credit bar's, which shows while this strip does. The stale line is printed once: by
 * the chips' row where it draws, else here.
 *
 * @param {object} props
 * @param {object} props.warning the polled warning
 * @param {?(string|number)} [props.regionId] the region the lens is filtered to
 * @param {boolean} props.applies whether the warning applies to the window on screen
 * @param {number} [props.hidden] covered places the reader's own filters hide
 * @param {boolean} props.showStale whether the strip carries the stale line (no chips row draws it)
 * @param {function} props.onClear stops showing the warning's places
 * @param {object} [props.ref] forwarded to the strip's box (React 19 ref-as-prop), so the press that turns the lens on can
 *        move focus to it
 */
export default function MapWarningLens({
  warning, regionId = null, applies, hidden = 0, showStale, onClear, ref = undefined,
}) {
  const { lastCheckedAt } = useWarnings();
  const model = lensStripModel({
    warning, regionId, applies, hidden,
  });
  const parts = [model.text, model.regionText, model.hiddenText].filter(Boolean);
  return (
    <div className="pointer-events-none w-[24rem] min-w-full max-w-full" data-testid="wf-map-warn-lens-row">
      <div
        ref={ref}
        // A programmatic-only focus target: the press that turned the lens on moves focus here.
        tabIndex={-1}
        data-testid="map-warn-lens"
        role="group"
        aria-label="Places inside the warning"
        className="pointer-events-auto mt-1 w-full overflow-hidden rounded-ctl border border-line bg-surface"
      >
        {/* The ✕ is pinned to the right edge, so the chip and the words wrap around it: one 36px row where they fit, and
            the words drop under the chip (never over the ✕) where the chip is wide, as an Amber "Updated" one is. */}
        <div className="relative flex min-h-[36px] flex-wrap items-center gap-x-2 gap-y-0.5 py-1 pl-2 pr-9">
          <WarningChip warning={warning} />
          <p data-testid="map-warn-lens-text" className="min-w-[11rem] flex-1 tabular-nums text-meta leading-snug text-ink">
            {/* Each part stays whole and a long line breaks between them, never inside "5 hidden by filters". */}
            {parts.map((part, index) => (
              <span key={part} className="whitespace-nowrap">{`${index > 0 ? '· ' : ''}${part}`}</span>
            )).flatMap((node, index) => (index > 0 ? [' ', node] : [node]))}
          </p>
          <CloseButton
            size="s"
            label="Dismiss the warning's places"
            testId="map-warn-lens-clear"
            className="absolute right-1.5 top-1/2 -translate-y-1/2"
            onClick={onClear}
          />
        </div>
        {showStale && (
          <p data-testid="warning-stale" className="border-t border-line px-2 py-1.5 tabular-nums text-kicker text-ink-2">
            {staleLine(lastCheckedAt)}
          </p>
        )}
      </div>
    </div>
  );
}

MapWarningLens.propTypes = {
  warning: PropTypes.object.isRequired,
  regionId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  applies: PropTypes.bool.isRequired,
  hidden: PropTypes.number,
  showStale: PropTypes.bool.isRequired,
  onClear: PropTypes.func.isRequired,
  ref: PropTypes.oneOfType([PropTypes.func, PropTypes.object]),
};
