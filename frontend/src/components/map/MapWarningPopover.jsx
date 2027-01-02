import { useCallback, useMemo, useRef } from 'react';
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
/** The least the popover stands, where the map has that much room above the credit. */
const MIN_HEIGHT_PX = 240;

/** A pixel figure off the pane, 0 where it is not published. */
const px = (value) => Number.parseFloat(value) || 0;

/**
 * Keeps the popover's left edge at its chip's, clamped to the map's room: the frame less the docked place panel. On a
 * phone the stylesheet gives it the chip row's full width instead.
 */
function clampLeft(panel, pane, phone) {
  const anchor = panel.parentElement;
  const holder = anchor?.offsetParent;
  if (phone || !holder) {
    panel.style.left = '';
    return;
  }
  const paneRect = pane.getBoundingClientRect();
  const placeWidth = px(getComputedStyle(pane).getPropertyValue('--wf-place-w'));
  const origin = holder.getBoundingClientRect().left;
  const room = paneRect.right - placeWidth - EDGE_PX - origin - panel.offsetWidth;
  const floor = paneRect.left + EDGE_PX - origin;
  panel.style.left = `${Math.max(floor, Math.min(anchor.offsetLeft, room))}px`;
}

/**
 * The popover's floor where the stylesheet's cap would leave it a sliver (a short phone, a tall chip row): never under
 * {@link MIN_HEIGHT_PX}, or the room between the pane's top and the credit if that is less. It first runs over the peek
 * bar down to the credit, and if that is still not enough it is pulled up over the chip rows so that its foot stands at
 * the credit's top. It never covers the credit or leaves the pane. Nothing is written where there is room.
 */
function floorHeight(panel, pane, phone) {
  const paneRect = pane.getBoundingClientRect();
  const credit = px(pane.style.getPropertyValue('--wf-credit-h'));
  const creditTop = Math.min(paneRect.bottom, window.innerHeight) - credit;
  const peek = phone ? Math.max(px(getComputedStyle(pane).getPropertyValue('--psh')) - credit, 0) : 0;
  const floor = Math.min(MIN_HEIGHT_PX, creditTop - Math.max(paneRect.top, 0));
  const top = panel.getBoundingClientRect().top;
  if (floor <= 0 || creditTop - peek - EDGE_PX - top >= floor) return;
  panel.style.maxHeight = `${Math.floor(Math.max(floor, creditTop - top))}px`;
  panel.style.marginTop = `${Math.floor(Math.min(0, creditTop - top - panel.offsetHeight))}px`;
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
  id, warning, served, locations = undefined, openPlaceId = undefined, onPickPlaces = undefined,
  hiddenById = undefined, lensWarningId = null, onToggleLens = undefined,
}) {
  const panelRef = useRef(null);
  const phone = useIsMobile();
  // The anchor is the panel's own parent, read when asked: a ref held by the parent is not yet attached when the chip
  // and the popover mount together (a breakpoint crossing), since a child's layout effects run first.
  const anchorRef = useMemo(() => ({ get current() { return panelRef.current?.parentElement ?? null; } }), []);
  const place = useCallback((panel) => {
    const pane = panel.closest('.wf-map-tab');
    if (!pane) return;
    clampLeft(panel, pane, phone);
    floorHeight(panel, pane, phone);
  }, [phone]);
  useFitToFrame(panelRef, anchorRef, { direction: 'down', open: true, onFit: place });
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
  warning: PropTypes.object.isRequired,
  served: PropTypes.shape({ metOfficeUrl: PropTypes.string, attribution: PropTypes.string }).isRequired,
  locations: PropTypes.arrayOf(PropTypes.object),
  openPlaceId: PropTypes.number,
  onPickPlaces: PropTypes.func,
  hiddenById: PropTypes.instanceOf(Map),
  lensWarningId: PropTypes.string,
  onToggleLens: PropTypes.func,
};
