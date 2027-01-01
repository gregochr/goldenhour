import { useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { useFitToFrame } from '../../hooks/useFitToFrame.js';
import { creditFor, issuedLines } from '../../utils/warningCredit.js';
import { validityText, warningLabel } from '../../utils/warnings.js';
import { regionsSummary } from '../../utils/warningWhere.js';
import { whereSpoken } from '../../utils/warningLens.js';
import { ServedWarningFooter } from '../WarningChip.jsx';
import { WarningDetail, WHAT_SHOULD_I_DO_URL } from '../WindowWarningsBody.jsx';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import {
  hiddenCount, placeTotal, whereCount, whereCountSpoken,
} from './mapWarningChipsModel.js';

/** The gap kept between the popover and the map's edges. */
const EDGE_PX = 8;

/**
 * Keeps the popover's left edge at its chip's, clamped to the map's room: the frame less the docked place panel. On a
 * phone the stylesheet gives it the chip row's full width instead.
 */
function useClampedLeft(panelRef, anchorRef, phone) {
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const anchor = anchorRef.current;
    if (!panel || !anchor) return undefined;
    if (phone) {
      panel.style.left = '';
      return undefined;
    }
    const clamp = () => {
      const pane = anchor.closest('.wf-map-tab');
      const holder = anchor.offsetParent;
      if (!pane || !holder) return;
      const paneRect = pane.getBoundingClientRect();
      const placeWidth = Number.parseFloat(getComputedStyle(pane).getPropertyValue('--wf-place-w')) || 0;
      const origin = holder.getBoundingClientRect().left;
      const room = paneRect.right - placeWidth - EDGE_PX - origin - panel.offsetWidth;
      const floor = paneRect.left + EDGE_PX - origin;
      panel.style.left = `${Math.max(floor, Math.min(anchor.offsetLeft, room))}px`;
    };
    clamp();
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, [panelRef, anchorRef, phone]);
}

/**
 * The popover's Where row (WG2): the regions the warning covers, how many places and how many the reader's filters hide,
 * and the Show on map toggle, which acts on this map so it is a button.
 */
function WhereRow({
  warning, hiddenById = undefined, lensWarningId = null, onToggleLens = undefined,
}) {
  const regions = regionsSummary(warning);
  const total = placeTotal(warning);
  const hidden = hiddenCount(hiddenById, warning.warningId);
  const pressed = lensWarningId === warning.warningId;
  // One sentence per covered region, spoken from here (the labels on the map stay aria-hidden).
  const spoken = whereSpoken(warning);
  return (
    <div data-testid="map-warning-where" data-pressed={pressed ? 'true' : undefined} className="flex items-start gap-2">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {regions && (
          <span data-testid="map-warning-regions" aria-hidden="true" className="tabular-nums text-meta text-ink-2">
            {regions}
          </span>
        )}
        {spoken && <span className="sr-only">{spoken}</span>}
        <span
          data-testid="map-warning-where-count"
          aria-hidden="true"
          className="whitespace-nowrap tabular-nums text-meta text-ink-2"
        >
          {whereCount(total, hidden)}
        </span>
        <span className="sr-only">{whereCountSpoken(total, hidden)}</span>
      </div>
      {onToggleLens && (
        <button
          type="button"
          data-testid="map-warning-where-toggle"
          aria-pressed={pressed}
          className="inline-flex h-[34px] flex-none items-center whitespace-nowrap rounded-ctl border border-edge bg-surface px-3 tabular-nums text-meta text-ink hover:bg-chip aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-bg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          onClick={() => onToggleLens(warning.warningId)}
        >
          Show on map
          <span className="sr-only">{`, ${warningLabel(warning)}`}</span>
        </button>
      )}
    </div>
  );
}

WhereRow.propTypes = {
  warning: PropTypes.object.isRequired,
  hiddenById: PropTypes.instanceOf(Map),
  lensWarningId: PropTypes.string,
  onToggleLens: PropTypes.func,
};

/** A new-tab link of the popover. */
function OutLink({ testId, href, children }) {
  return (
    <a data-testid={testId} className="underline" href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <span aria-hidden="true">{' ↗'}</span>
      <span className="sr-only">, opens in a new tab</span>
    </a>
  );
}

OutLink.propTypes = {
  testId: PropTypes.string.isRequired,
  href: PropTypes.string,
  children: PropTypes.node.isRequired,
};

/**
 * One warning in full, opened from its chip: the Where row, the validity, when it was issued, the Met Office's text, the
 * two Met Office links and the licence footer with this warning's own year. A non-modal region (no scrim, no Back
 * layer) that hangs under the toolbar or the phone's chip row: absolutely placed, so it never changes the height of the
 * top-left group, and a label obstacle of its own.
 */
export default function MapWarningPopover({
  id, anchorRef, warning, served, locations = undefined, openPlaceId = undefined, onPickPlaces = undefined,
  hiddenById = undefined, lensWarningId = null, onToggleLens = undefined,
}) {
  const panelRef = useRef(null);
  const phone = useIsMobile();
  useFitToFrame(panelRef, anchorRef, { direction: 'down', open: true });
  useClampedLeft(panelRef, anchorRef, phone);
  const full = validityText(warning);
  // In place (no mark): the doors act on this very map, so they are quiet buttons, never a ›.
  const placesDoor = onPickPlaces
    ? { view: false, onShow: (regionId) => onPickPlaces(warning.warningId, regionId) }
    : undefined;
  return (
    <div
      ref={panelRef}
      id={id}
      role="region"
      aria-label={`${warningLabel(warning)}, in full`}
      data-testid="map-warning-region"
      data-map-obstacle="box"
      className="wf-warning-region wf-warnpop flex flex-col gap-2 overflow-y-auto overscroll-contain rounded-ctl border border-line bg-surface px-2.5 pb-2.5 pt-2 text-left text-ink"
    >
      {placeTotal(warning) > 0 && (
        <WhereRow
          warning={warning}
          hiddenById={hiddenById}
          lensWarningId={lensWarningId}
          onToggleLens={onToggleLens}
        />
      )}
      {full && <p data-testid="map-warning-full-validity" className="tabular-nums text-meta text-ink-2">{full}</p>}
      {issuedLines(warning).map((line) => (
        <p key={line} data-testid="map-warning-issued" className="tabular-nums text-meta text-ink-2">{line}</p>
      ))}
      <WarningDetail
        warning={warning}
        locations={locations}
        openPlaceId={openPlaceId}
        placesDoor={placesDoor}
        showChip={false}
        bare
        showValidity={false}
      />
      <div className="flex flex-col gap-1 text-row">
        <OutLink testId="map-warning-source-link" href={served.metOfficeUrl}>Read it on the Met Office site</OutLink>
        <OutLink testId="map-warning-advice-link" href={WHAT_SHOULD_I_DO_URL}>
          What should I do? Advice on severe weather
        </OutLink>
      </div>
      <ServedWarningFooter
        showAttribution
        guideAtEnd
        className="border-t border-line pt-2"
        attribution={creditFor([warning], served.attribution)}
      />
    </div>
  );
}

MapWarningPopover.propTypes = {
  id: PropTypes.string.isRequired,
  anchorRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  warning: PropTypes.object.isRequired,
  served: PropTypes.shape({ metOfficeUrl: PropTypes.string, attribution: PropTypes.string }).isRequired,
  locations: PropTypes.arrayOf(PropTypes.object),
  openPlaceId: PropTypes.number,
  onPickPlaces: PropTypes.func,
  hiddenById: PropTypes.instanceOf(Map),
  lensWarningId: PropTypes.string,
  onToggleLens: PropTypes.func,
};
