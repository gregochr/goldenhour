import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { useWarnings } from '../../context/WarningsContext.jsx';
import { staleLine, validityCompact, warningsForMapWindow } from '../../utils/warnings.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { useChipOverflow } from '../../hooks/useChipOverflow.js';
import { useWarningPopoverDismiss } from '../../hooks/useWarningPopoverDismiss.js';
import WarningStrip from '../WarningStrip.jsx';
import WarningChip from '../WarningChip.jsx';
import Caret from '../shared/Caret.jsx';
import MapWarningPopover from './MapWarningPopover.jsx';
import { moreLabel, regionDomId, visibleWarnings } from './mapWarningChipsModel.js';

/** The Map's active window row, as far as the warnings read it. */
const EVENT_SHAPE = PropTypes.shape({
  kind: PropTypes.string,
  past: PropTypes.bool,
  date: PropTypes.string,
  eventType: PropTypes.string,
});

/**
 * The polled warnings that apply to the Map's window, matched on every render (never cached or trusted from a stored
 * row's ids), so a withdrawn or new warning changes at the next poll (the licence's 10 minutes).
 *
 * @param {object} args the same four inputs every mount takes
 * @returns {{served: object, warnings: Array<object>, applies: boolean}} {@code applies} is false off a solar window
 *          that is not past, and while the feature is off
 */
export function useMapWarnings({
  event, locations, slotIndex, scoreIndex,
}) {
  const served = useWarnings();
  const warnings = useMemo(
    () => warningsForMapWindow(served, {
      event, locations, slotIndex, scoreIndex,
    }),
    [served, event, locations, slotIndex, scoreIndex],
  );
  const applies = event?.kind === 'solar' && !event.past && served.enabled === true;
  return { served, warnings, applies };
}

/** One warning's chip, and its popover straight after it so Tab goes from the chip into it. */
function ChipItem({
  warning, uid, phone, open, onToggle, popoverProps,
}) {
  const anchorRef = useRef(null);
  const id = regionDomId(uid, warning.warningId);
  const validity = validityCompact(warning);
  return (
    <span ref={anchorRef} className="wf-warnchip">
      <button
        type="button"
        data-testid="map-warning-chip"
        data-warning-chip={warning.warningId}
        className="wf-warnchip-btn"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(click) => onToggle?.(warning.warningId, click.currentTarget)}
      >
        <WarningChip warning={warning} compact={phone} />
        {validity && (
          <>
            <span data-testid="map-warning-validity" aria-hidden="true" className="whitespace-nowrap">{validity}</span>
            <span className="sr-only">{`, valid ${validity} UK time`}</span>
          </>
        )}
        <Caret />
      </button>
      {open && <MapWarningPopover id={id} anchorRef={anchorRef} warning={warning} {...popoverProps} />}
    </span>
  );
}

ChipItem.propTypes = {
  warning: PropTypes.object.isRequired,
  uid: PropTypes.string.isRequired,
  phone: PropTypes.bool.isRequired,
  open: PropTypes.bool.isRequired,
  onToggle: PropTypes.func,
  popoverProps: PropTypes.shape({}).isRequired,
};

/** The "+N more warnings" chip, while any is held back. */
function MoreChip({ extra, onPress }) {
  if (extra <= 0) return null;
  return (
    <button type="button" data-testid="map-warning-more" className="wf-warnchip-btn wf-warnchip-more" onClick={onPress}>
      {moreLabel(extra)}
    </button>
  );
}

MoreChip.propTypes = { extra: PropTypes.number.isRequired, onPress: PropTypes.func.isRequired };

/** Whether the window has any chip to draw. */
function hasChips(applies, warnings) {
  return applies && warnings.length > 0;
}

/** Whether the warning whose popover is asked for has a chip on screen. */
function isOpen(applies, openId, shown) {
  return applies && openId != null && shown.some((w) => w.warningId === openId);
}

/** "+N more" draws the rest in place and hands focus to the first chip it reveals. */
function useShowMore(groupRef, showAll, setShowAll) {
  const focusRef = useRef(null);
  useEffect(() => {
    const id = focusRef.current;
    if (id == null || !showAll) return;
    focusRef.current = null;
    [...(groupRef.current?.querySelectorAll('[data-warning-chip]') ?? [])]
      .find((chip) => chip.dataset.warningChip === id)?.focus({ preventScroll: true });
  }, [groupRef, showAll]);
  return (firstHiddenId) => {
    focusRef.current = firstHiddenId ?? null;
    setShowAll(true);
  };
}

/**
 * The Map's Met Office warnings (weather-warnings-plan.md section 18): one chip per warning in force for the window on
 * screen, in served order, never merged, each opening that warning's full text in a popover under the chip row. Inside
 * the toolbar on a laptop or tablet (the group is `display: contents`, so the chips are the toolbar's own flex items),
 * and a wrapping row of their own on a phone. Every chip is drawn unless they would take more than two lines, when
 * "+N more" holds the rest back. The credit is not here: it is in the map's credit bar ({@code MapCredit}).
 *
 * <p>No geometry, outline or shading is ever drawn on the map for a warning: the Met Office style guide v1.4 forbids
 * overlaying warning geometry with other information, so the words are the whole map presence. A warning never changes a
 * rating, the heat field, a verdict or a pick. Prints nothing while the feature is off, and nothing off a solar window.
 *
 * @param {object} props
 * @param {?object} props.event the map's active EV row
 * @param {Array<object>} props.locations the whole roster (not the filtered pins)
 * @param {?object} [props.slotIndex] the callout's briefing-slot index (a place's own instant when it has no row)
 * @param {?object} [props.scoreIndex] the callout's score-row index (the last instant source)
 * @param {?string} [props.openId] the warning whose popover is open ({@code MapView} holds it: one at a time)
 * @param {?number} [props.openPlaceId] the place open on the map (the warning's Includes line names it)
 * @param {?Function} [props.onToggle] opens or closes one warning, given the id and the pressed chip
 * @param {?Function} [props.onClose] closes the popover (a tap elsewhere)
 * @param {?Function} [props.onPickPlaces] picks out a warning's places on this map (the warning lens), given the warning
 *        id and a served region id or null
 * @param {?string} [props.lensWarningId] the warning whose lens is on: its Show on map toggle reads pressed
 * @param {?Map<string, number>} [props.hiddenById] each warning's covered places the reader's filters hide
 * @param {?Function} [props.onToggleLens] the popover's Show on map toggle
 */
export default function MapWarningChips({
  event = null, locations = [], slotIndex = null, scoreIndex = null, openId = null, onToggle = null, onClose = null,
  openPlaceId = undefined, onPickPlaces = undefined, lensWarningId = null, hiddenById = undefined,
  onToggleLens = undefined,
}) {
  const { served, warnings, applies } = useMapWarnings({
    event, locations, slotIndex, scoreIndex,
  });
  const uid = useId();
  const phone = useIsMobile();
  const groupRef = useRef(null);
  const [showAll, setShowAll] = useState(false);
  const overflowing = useChipOverflow(groupRef, warnings.map((w) => w.warningId).join(','));
  const shown = visibleWarnings(warnings, overflowing && !showAll, phone, openId);
  const open = isOpen(applies, openId, shown);
  useWarningPopoverDismiss({ open, rootRef: groupRef, onClose });
  const popoverProps = {
    served, locations, openPlaceId, onPickPlaces, hiddenById, lensWarningId, onToggleLens,
  };

  const showMore = useShowMore(groupRef, showAll, setShowAll);

  if (!hasChips(applies, warnings)) return null;

  return (
    <div
      ref={groupRef}
      role="group"
      aria-label="Met Office weather warnings"
      data-testid="map-warning-chips"
      className="wf-warnchips"
    >
      {shown.map((warning) => (
        <ChipItem
          key={warning.warningId}
          warning={warning}
          uid={uid}
          phone={phone}
          open={openId === warning.warningId}
          onToggle={onToggle}
          popoverProps={popoverProps}
        />
      ))}
      <MoreChip
        extra={warnings.length - shown.length}
        onPress={() => showMore(warnings.find((w) => !shown.includes(w))?.warningId)}
      />
    </div>
  );
}

MapWarningChips.propTypes = {
  event: EVENT_SHAPE,
  locations: PropTypes.arrayOf(PropTypes.object),
  slotIndex: PropTypes.object,
  scoreIndex: PropTypes.object,
  openId: PropTypes.string,
  onToggle: PropTypes.func,
  onClose: PropTypes.func,
  openPlaceId: PropTypes.number,
  onPickPlaces: PropTypes.func,
  lensWarningId: PropTypes.string,
  hiddenById: PropTypes.instanceOf(Map),
  onToggleLens: PropTypes.func,
};

/**
 * The stale admission under the chips: one small line whenever the feed is stale, so an empty or an old list never reads
 * as an all-clear. With no warning it is the whole of the line the map always had (the sentence and the source).
 *
 * @param {object} props {@link MapWarningChips}' window inputs
 */
export function MapWarningStale({
  event = null, locations = [], slotIndex = null, scoreIndex = null,
}) {
  const { served, warnings, applies } = useMapWarnings({
    event, locations, slotIndex, scoreIndex,
  });
  if (!applies || !served.stale) return null;
  if (warnings.length > 0) {
    return (
      <p data-testid="map-warning-stale-line" className="wf-warnstale" role="note">
        {staleLine(served.lastCheckedAt)}
      </p>
    );
  }
  return (
    <div data-testid="wf-map-warnings" className="wf-warnstale wf-warnstale--alone">
      <WarningStrip warnings={warnings} testId="map-warning-chips" />
    </div>
  );
}

MapWarningStale.propTypes = {
  event: EVENT_SHAPE,
  locations: PropTypes.arrayOf(PropTypes.object),
  slotIndex: PropTypes.object,
  scoreIndex: PropTypes.object,
};
