import React, { useId, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useWarnings } from '../../context/WarningsContext.jsx';
import {
  validityCompact, validityText, warningLabel, warningsForMapWindow,
} from '../../utils/warnings.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import WarningStrip from '../WarningStrip.jsx';
import WarningChip, { ServedWarningFooter } from '../WarningChip.jsx';
import { WarningDetail, WHAT_SHOULD_I_DO_URL } from '../WindowWarningsBody.jsx';
import Chevron from '../shared/Chevron.jsx';
import { regionsSummary } from '../../utils/warningWhere.js';
import { whereSpoken } from '../../utils/warningLens.js';
import {
  hiddenCount, moreLabel, placeTotal, regionDomId, rowClassName, toggleClassName, visibleWarnings, whereCount,
  whereCountSpoken, whereRowClassName,
} from './mapWarningChipsModel.js';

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
 * @param {object} args the same four inputs both mounts take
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

/** The row's disclosure mark: the shared chevron (it turns 180 degrees open, none under reduced motion), boxed 20px. */
function RowChevron({ open }) {
  return (
    <span
      aria-hidden="true"
      data-testid="map-warning-chevron"
      className="flex h-5 w-5 flex-none items-center justify-center text-plex-text"
    >
      <Chevron open={open} />
    </span>
  );
}

RowChevron.propTypes = { open: PropTypes.bool.isRequired };

/** One warning opened in place: the full validity, then the warning's text, then the two Met Office doors. */
function WarningRegion({
  id, warning, metOfficeUrl, locations = undefined, openPlaceId = undefined, onPickPlaces = undefined,
  where = null,
}) {
  const full = validityText(warning);
  // In place (no mark): the doors act on this very map, so they are quiet buttons, never a ›.
  const placesDoor = onPickPlaces
    ? { view: false, onShow: (regionId) => onPickPlaces(warning.warningId, regionId) }
    : undefined;
  return (
    <div
      id={id}
      role="region"
      aria-label={`${warningLabel(warning)}, in full`}
      data-testid="map-warning-region"
      className="wf-warning-region flex max-h-[300px] flex-col gap-2 overflow-y-auto border-t border-plex-border bg-plex-surface px-2.5 pb-2.5 pt-2 max-sm:max-h-[44vh]"
    >
      {where}
      {full && <p data-testid="map-warning-full-validity" className="tabular-nums text-meta text-plex-text-secondary">{full}</p>}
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
        <a
          data-testid="map-warning-source-link"
          className="underline"
          href={metOfficeUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Read it on the Met Office site
          <span aria-hidden="true">{' ↗'}</span>
          <span className="sr-only">, opens in a new tab</span>
        </a>
        <a
          data-testid="map-warning-advice-link"
          className="underline"
          href={WHAT_SHOULD_I_DO_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          What should I do? Advice on severe weather
          <span aria-hidden="true">{' ↗'}</span>
          <span className="sr-only">, opens in a new tab</span>
        </a>
      </div>
    </div>
  );
}

WarningRegion.propTypes = {
  id: PropTypes.string.isRequired,
  warning: PropTypes.object.isRequired,
  metOfficeUrl: PropTypes.string,
  locations: PropTypes.arrayOf(PropTypes.object),
  openPlaceId: PropTypes.number,
  onPickPlaces: PropTypes.func,
  where: PropTypes.node,
};

/** The Where row's Show on map toggle: it acts on this map, so it is a button (34px inside a region, a pill under the row). */
function WhereToggle({
  warningId, label, pressed, inRegion, onToggleLens,
}) {
  return (
    <button
      type="button"
      data-testid="map-warning-where-toggle"
      aria-pressed={pressed}
      className={toggleClassName(inRegion)}
      onClick={() => onToggleLens(warningId)}
    >
      Show on map
      {label && <span className="sr-only">{`, ${label}`}</span>}
    </button>
  );
}

WhereToggle.propTypes = {
  warningId: PropTypes.string,
  label: PropTypes.string,
  pressed: PropTypes.bool.isRequired,
  inRegion: PropTypes.bool.isRequired,
  onToggleLens: PropTypes.func.isRequired,
};

/**
 * One warning's Where row (WG2): the regions it covers, how many places and how many the reader's filters hide, and the
 * Show on map toggle. Under its row on a laptop or tablet; on a phone (PT1) it is the first thing inside the opened
 * region, the toggle a 34px secondary button (never a pill: it acts) with the count under the names.
 */
function WhereRow({
  warning, hiddenById = undefined, lensWarningId = null, onToggleLens = undefined, inRegion = false,
}) {
  const regions = regionsSummary(warning);
  const total = placeTotal(warning);
  const hidden = hiddenCount(hiddenById, warning.warningId);
  const pressed = lensWarningId === warning.warningId;
  // One sentence per covered region, spoken from the row (the labels on the map stay aria-hidden).
  const spoken = whereSpoken(warning);
  const count = whereCount(total, hidden);
  const toggle = onToggleLens && (
    <WhereToggle
      warningId={warning.warningId}
      label={warningLabel(warning)}
      pressed={pressed}
      inRegion={inRegion}
      onToggleLens={onToggleLens}
    />
  );
  const countSpoken = <span className="sr-only">{whereCountSpoken(total, hidden)}</span>;
  if (inRegion) {
    return (
      <div
        data-testid="map-warning-where"
        data-pressed={pressed ? 'true' : undefined}
        className="flex items-start gap-2"
      >
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {regions && (
            <span
              data-testid="map-warning-regions"
              aria-hidden="true"
              className="tabular-nums text-meta text-plex-text-secondary"
            >
              {regions}
            </span>
          )}
          {spoken && <span className="sr-only">{spoken}</span>}
          <span
            data-testid="map-warning-where-count"
            aria-hidden="true"
            className="whitespace-nowrap tabular-nums text-meta text-plex-text-secondary"
          >
            {count}
          </span>
          {countSpoken}
        </div>
        {toggle}
      </div>
    );
  }
  return (
    <div
      data-testid="map-warning-where"
      data-pressed={pressed ? 'true' : undefined}
      className={whereRowClassName(pressed)}
    >
      {regions && (
        <span
          data-testid="map-warning-regions"
          aria-hidden="true"
          className="min-w-[8rem] flex-1 tabular-nums text-meta text-plex-text-secondary"
        >
          {regions}
        </span>
      )}
      {spoken && <span className="sr-only">{spoken}</span>}
      <span
        data-testid="map-warning-where-count"
        aria-hidden="true"
        className="ml-auto whitespace-nowrap tabular-nums text-meta text-plex-text-secondary"
      >
        {count}
      </span>
      {countSpoken}
      {toggle}
    </div>
  );
}

WhereRow.propTypes = {
  warning: PropTypes.object.isRequired,
  hiddenById: PropTypes.instanceOf(Map),
  lensWarningId: PropTypes.string,
  onToggleLens: PropTypes.func,
  inRegion: PropTypes.bool,
};

/** One warning's compact validity: the visible text (aria-hidden) and the spoken "valid ... UK time" beside it. */
function RowValidity({ validity }) {
  return (
    <>
      <span
        data-testid="map-warning-validity"
        aria-hidden="true"
        className="whitespace-nowrap tabular-nums text-meta text-plex-text"
      >
        {validity}
      </span>
      <span className="sr-only">{`, valid ${validity} UK time`}</span>
    </>
  );
}

RowValidity.propTypes = { validity: PropTypes.string.isRequired };

/** One warning's disclosure row: the button (level chip, validity, chevron), its Where row, and its opened region. */
function WarningRow({
  warning, uid, phone, open, metOfficeUrl, locations, openPlaceId, onToggle, onPickPlaces, lensWarningId, hiddenById,
  onToggleLens,
}) {
  const regionId = regionDomId(uid, warning.warningId);
  const validity = validityCompact(warning);
  const whereRow = placeTotal(warning) > 0 && (
    <WhereRow
      warning={warning}
      hiddenById={hiddenById}
      lensWarningId={lensWarningId}
      onToggleLens={onToggleLens}
      inRegion={phone}
    />
  );
  return (
    <div>
      <button
        type="button"
        data-testid="map-warning-row"
        className={rowClassName(phone)}
        aria-expanded={open}
        aria-controls={open ? regionId : undefined}
        onClick={(click) => onToggle?.(warning.warningId, click.currentTarget)}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <WarningChip warning={warning} compact={phone} />
            {validity && <RowValidity validity={validity} />}
          </span>
        </span>
        <RowChevron open={open} />
      </button>
      {!phone && whereRow}
      {open && <WarningRegion
          id={regionId}
          warning={warning}
          metOfficeUrl={metOfficeUrl}
          locations={locations}
          openPlaceId={openPlaceId}
          onPickPlaces={onPickPlaces}
          where={phone ? whereRow : null}
        />}
    </div>
  );
}

WarningRow.propTypes = {
  warning: PropTypes.object.isRequired,
  uid: PropTypes.string.isRequired,
  phone: PropTypes.bool.isRequired,
  open: PropTypes.bool.isRequired,
  metOfficeUrl: PropTypes.string,
  locations: PropTypes.arrayOf(PropTypes.object),
  openPlaceId: PropTypes.number,
  onToggle: PropTypes.func,
  onPickPlaces: PropTypes.func,
  lensWarningId: PropTypes.string,
  hiddenById: PropTypes.instanceOf(Map),
  onToggleLens: PropTypes.func,
};

/** The box's content: the stale-only line, or the warning rows, the "+N more" row and the licence footer. */
function WarningsStrip({
  warnings, showAll, onShowAll, phone, uid, metOfficeUrl, locations, openId, openPlaceId, onToggle, onPickPlaces,
  lensWarningId, hiddenById, onToggleLens,
}) {
  // Nothing to expand on the stale-only line: it is exactly what it was.
  if (warnings.length === 0) {
    return <WarningStrip warnings={warnings} testId="map-warning-chips" className="px-2 py-1.5" />;
  }
  const shown = visibleWarnings(warnings, showAll, phone);
  const extra = warnings.length - shown.length;
  return (
    <div data-testid="warning-strip" className="flex flex-col">
      <div
        data-testid="map-warning-chips"
        role="group"
        aria-label="Met Office weather warnings"
        className="flex flex-col divide-y divide-plex-border"
      >
        {shown.map((warning) => (
          <WarningRow
            key={warning.warningId}
            warning={warning}
            uid={uid}
            phone={phone}
            open={openId === warning.warningId}
            metOfficeUrl={metOfficeUrl}
            locations={locations}
            openPlaceId={openPlaceId}
            onToggle={onToggle}
            onPickPlaces={onPickPlaces}
            lensWarningId={lensWarningId}
            hiddenById={hiddenById}
            onToggleLens={onToggleLens}
          />
        ))}
      </div>
      {extra > 0 && (
        <button
          type="button"
          data-testid="map-warning-more"
          className="w-full border-t border-plex-border px-2 py-1.5 text-left tabular-nums text-meta text-plex-text-secondary hover:bg-plex-surface-light focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-plex-gold"
          onClick={onShowAll}
        >
          {moreLabel(extra)}
        </button>
      )}
      <ServedWarningFooter showAttribution guideAtEnd className="border-t border-plex-border px-2 py-1.5" />
    </div>
  );
}

WarningsStrip.propTypes = {
  warnings: PropTypes.arrayOf(PropTypes.object).isRequired,
  showAll: PropTypes.bool.isRequired,
  onShowAll: PropTypes.func.isRequired,
  phone: PropTypes.bool.isRequired,
  uid: PropTypes.string.isRequired,
  metOfficeUrl: PropTypes.string,
  locations: PropTypes.arrayOf(PropTypes.object),
  openId: PropTypes.string,
  openPlaceId: PropTypes.number,
  onToggle: PropTypes.func,
  onPickPlaces: PropTypes.func,
  lensWarningId: PropTypes.string,
  hiddenById: PropTypes.instanceOf(Map),
  onToggleLens: PropTypes.func,
};

/**
 * The Map tab's Met Office warnings (weather-warnings-plan.md W4; the row design is map-warning-row-plan.md M1-M4): the
 * warnings in force for the window on screen, one disclosure row each, in one box the width of the event bar, with the
 * licence's one-line attribution (itself the link to the Met Office) and the stale admission at the foot.
 *
 * <p>A row of its own INSIDE {@code .wf-map-chrome-tl}, under the hot-topic chips and never inside that bar (a warning
 * is not a hot topic), so it shares the group's width bound and label obstacle, and the group's height observer
 * ({@code useChromeTlHeight}) re-places the labels and the panels hung under the group whenever this row appears,
 * disappears, opens or changes height. The wrapper is {@code pointer-events: none} and the box {@code auto}, so the gaps
 * never swallow a map drag. The wrapper is {@code width: 24rem; min-width: 100%; max-width: 100%}: it asks the
 * (shrink-to-fit) group for 384px, never less than the group already is (the width of the window control when the
 * control is in the group), and never more than the group's own cap (left and right stretched on a phone,
 * {@code calc(100% - 308px)} on a laptop), so a wide laptop, where the control sits in the screen head and the group is
 * only as wide as the topic pill, still gives the row room, and it can never widen the label obstacle past the
 * measured 504px bound in {@code index.css}; the box is {@code w-full} of it.
 *
 * <p>No geometry, outline or shading is ever drawn on the map for a warning: the Met Office style guide v1.4 forbids
 * overlaying warning geometry with other information (plan section 12), so the text row is the whole map presence.
 * Each warning is ONE {@code <button aria-expanded aria-controls>}: the level chip as text (never a link, since a
 * link is never inside a button), the compact validity in UK time ({@code validityCompact}, never split: too narrow and
 * it drops whole under the chip), and a drawn chevron pinned right. Pressing it opens the warning in full in place,
 * directly under its row ({@link WarningRegion}); {@code MapView} holds which one, so one is open at a time and
 * Escape closes it. Beyond three warnings a "+N more" row reveals the rest. A stale feed with no warning has nothing
 * to expand and prints only the stale line.
 *
 * <p><b>On a phone</b> (PT1, {@code useIsMobile}) the collapsed box is the rows and the footer and nothing else: each row
 * is at least 44px, prints the short chip ({@code Yellow rain}, the card marker's words; the row's spoken name still
 * carries the full "Yellow warning of rain"), the compact validity and the chevron, and two rows show before "+N more".
 * The Where row ({@link WhereRow}) moves inside the opened region as its first content. A laptop or tablet draws exactly
 * what it always did. A warning never changes a rating, the heat field, a verdict or a pick; this
 * reads {@code warnings} and nothing else.
 *
 * <p>Prints nothing while the feature is off, nothing for a window with no warning on a fresh feed (never an
 * all-clear), and only the stale line when the feed is stale. For a window the server never keys a warning to (a
 * night, High water, a past window) it prints nothing at all.
 *
 * @param {object} props
 * @param {?object} props.event the map's active EV row
 * @param {Array<object>} props.locations the whole roster (not the filtered pins)
 * @param {?object} [props.slotIndex] the callout's briefing-slot index (a place's own instant when it has no row)
 * @param {?object} [props.scoreIndex] the callout's score-row index (the last instant source)
 * @param {?string} [props.openId] the warning whose full text is open under its row
 * @param {?number} [props.openPlaceId] the place open on the map (the warning's Includes line names it)
 * @param {?Function} [props.onToggle] opens or closes one warning, given the warning id and the pressed row (so focus
 *        can return to it)
 * @param {?Function} [props.onPickPlaces] picks out a warning's places on this map (the warning lens, section 16.6),
 *        given the warning id and a served region id or null; absent leaves the Where section's rows plain text
 * @param {?string} [props.lensWarningId] the warning whose lens is on (pending included, and a region-narrowed lens
 *        counts): that warning's Where toggle reads pressed
 * @param {?Map<string, number>} [props.hiddenById] each warning's covered places the reader's filters hide, so the Where
 *        row's count reads "23 places · 5 hidden", the very number the strip prints
 * @param {?Function} [props.onToggleLens] the Where row's toggle (WG2), given the warning id: turns the lens on, or off
 *        when it is already on for that warning. Absent leaves the row without a toggle
 */
export default function MapWarningChips({
  event = null, locations = [], slotIndex = null, scoreIndex = null, openId = null, onToggle = null, openPlaceId = undefined,
  onPickPlaces = undefined, lensWarningId = null, hiddenById = undefined, onToggleLens = undefined,
}) {
  const { served, warnings, applies } = useMapWarnings({
    event, locations, slotIndex, scoreIndex,
  });
  const uid = useId();
  const phone = useIsMobile();
  const [showAll, setShowAll] = useState(false);
  if (!applies) return null;
  if (warnings.length === 0 && !served.stale) return null;
  return (
    <div className="pointer-events-none w-[24rem] min-w-full max-w-full" data-testid="wf-map-warnings-row">
      <div
        data-testid="wf-map-warnings"
        className="pointer-events-auto mt-1 w-full overflow-hidden rounded-ctl border border-plex-border-light bg-plex-surface/90"
      >
        <WarningsStrip
          warnings={warnings}
          showAll={showAll}
          onShowAll={() => setShowAll(true)}
          phone={phone}
          uid={uid}
          metOfficeUrl={served.metOfficeUrl}
          locations={locations}
          openId={openId}
          openPlaceId={openPlaceId}
          onToggle={onToggle}
          onPickPlaces={onPickPlaces}
          lensWarningId={lensWarningId}
          hiddenById={hiddenById}
          onToggleLens={onToggleLens}
        />
      </div>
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
  openPlaceId: PropTypes.number,
  onPickPlaces: PropTypes.func,
  lensWarningId: PropTypes.string,
  hiddenById: PropTypes.instanceOf(Map),
  onToggleLens: PropTypes.func,
};
