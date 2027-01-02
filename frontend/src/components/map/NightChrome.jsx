import { useEffect, useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import TopicIcon from './TopicIcon.jsx';
import SegmentButtons from '../shared/SegmentButtons.jsx';
import ProUpsellDoor, { AURORA_UPSELL_BODY, AURORA_UPSELL_HEADING, auroraUpsellLabel } from '../shared/ProUpsell.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useMapList } from '../../context/MapListContext.jsx';
import { LAYER } from '../../utils/mapSequences.js';
import { nightLabel } from '../../utils/mapEvents.js';
import { nightLines } from '../../utils/nightCard.js';
import { focusPill } from '../../utils/focusPill.js';
import { MAP_PANE_SELECTOR } from '../../utils/mapForeignModal.js';

const LAYER_OPTIONS = [{ id: LAYER.AURORA, label: 'Aurora' }, { id: LAYER.DARK_SKY, label: 'Dark sky' }];

/**
 * Once the commit that took the control away is done, so a pill drawn by that same commit counts: focus to the pill,
 * else (none drawn yet) to the map pane. Focus that has moved on meanwhile is left alone.
 */
function handBack(pillRef, pane) {
  queueMicrotask(() => {
    if (document.activeElement !== document.body) return;
    if (pillRef?.current) focusPill(pillRef.current);
    else pane?.focus({ preventScroll: true });
  });
}

/** Controls that can go away under focus (a note once answered, the chips as an alert ends): focus to the pill. */
function HandsFocusToPill({ pillRef, children }) {
  const rootRef = useRef(null);
  useLayoutEffect(() => {
    const root = rootRef.current;
    const pane = root.closest(MAP_PANE_SELECTOR);
    return () => {
      if (root.contains(document.activeElement)) handBack(pillRef, pane);
    };
  }, [pillRef]);
  return <div ref={rootRef} className="contents">{children}</div>;
}

HandsFocusToPill.propTypes = {
  pillRef: PropTypes.shape({ current: PropTypes.any }),
  children: PropTypes.node.isRequired,
};

/** A night whose layer is not scored: the aurora's own words, since its places are still being rated. */
function UnscoredNote({ row }) {
  const aurora = row.eventType === LAYER.AURORA;
  return (
    <p className="wf-night-note" data-testid="night-note-unscored">
      <strong>{aurora ? `${row.label}’s aurora isn’t rated yet` : `${row.label} isn’t scored yet`}</strong>
      {' '}
      {aurora
        ? 'The alert has just come in and places are still being rated.'
        : 'Scores arrive each afternoon for the next four nights. This night isn’t in yet.'}
      {aurora && row.night?.darkSky?.scored && ' Dark sky has stargazing scores for this night.'}
    </p>
  );
}

/**
 * The night on screen: the layer chips (or, for a Lite reader on an aurora night, the Pro door in the Aurora chip's
 * place), the served sky lines, and the note for a night that is not scored yet.
 */
function NightOnScreen({
  nightNav, row, todayStr, hotTopics, pillRef,
}) {
  const { role } = useAuth();
  const lite = role === 'LITE_USER';
  return (
    <>
      {lite && row.nightEvent?.kind === 'AURORA' && (
        <ProUpsellDoor
          label={auroraUpsellLabel(nightLabel(row.date, todayStr))}
          heading={AURORA_UPSELL_HEADING}
          body={AURORA_UPSELL_BODY}
          testIdPrefix="wf-aurora-upsell"
          className="wf-pro-upsell-door--inline"
          guide={{ section: 'auroraMap' }}
          unmountFocusRef={pillRef}
        />
      )}
      {!lite && row.night?.aurora && (
        <HandsFocusToPill pillRef={pillRef}>
          <span id="wf-night-layer-label" className="sr-only">Night layer</span>
          <SegmentButtons id="wf-night-layer" options={LAYER_OPTIONS} value={nightNav.layer} onSelect={nightNav.setLayer} />
        </HandsFocusToPill>
      )}
      {nightLines({ night: row.night, eventType: row.eventType, hotTopics }).map((line) => (
        <p key={line.key} className="wf-night-line" data-testid="night-line">
          <TopicIcon type={line.type} className="wf-tch-ico" />
          {' '}
          {line.text}
        </p>
      ))}
      {row.scored === false && <UnscoredNote row={row} />}
    </>
  );
}

const ROW_SHAPE = PropTypes.shape({
  date: PropTypes.string,
  label: PropTypes.string,
  eventType: PropTypes.string,
  scored: PropTypes.bool,
  night: PropTypes.shape({ aurora: PropTypes.object, darkSky: PropTypes.shape({ scored: PropTypes.bool }) }),
  nightEvent: PropTypes.shape({ kind: PropTypes.string }),
});

UnscoredNote.propTypes = { row: ROW_SHAPE.isRequired };

NightOnScreen.propTypes = {
  nightNav: PropTypes.shape({ layer: PropTypes.string, setLayer: PropTypes.func.isRequired }).isRequired,
  row: ROW_SHAPE.isRequired,
  todayStr: PropTypes.string.isRequired,
  hotTopics: PropTypes.arrayOf(PropTypes.object),
  pillRef: PropTypes.shape({ current: PropTypes.any }),
};

/** The Night view's chrome (night-nav-plan.md "Night view (B3)"): what the night on screen says. */
export default function NightChrome({
  nightNav, todayStr, hotTopics, listCard, auroraScores, liveAuroraOnScreen, pillRef,
}) {
  // Live aurora ratings have landed for a night served as not rated: ask the nights again, once for that night.
  const askedRef = useRef(null);
  const { activeRow, retry } = nightNav;
  const landed = liveAuroraOnScreen && Object.keys(auroraScores ?? {}).length > 0;
  useEffect(() => {
    if (!landed || activeRow?.eventType !== LAYER.AURORA || activeRow.scored !== false) return;
    if (askedRef.current === activeRow.date) return;
    askedRef.current = activeRow.date;
    retry?.();
  }, [landed, activeRow, retry]);
  // A night's open List follows the served night as it refreshes.
  const mapList = useMapList();
  useEffect(() => {
    if (listCard?.isNight) mapList?.refreshCard?.(listCard);
  }, [mapList, listCard]);
  if (!nightNav.nightOffered) return null;
  const inNight = nightNav.mode === 'night';
  return (
    <div className="wf-night-chrome" data-testid="night-chrome">
      {inNight && nightNav.activeRow?.night && (
        <NightOnScreen nightNav={nightNav} row={nightNav.activeRow} todayStr={todayStr} hotTopics={hotTopics} pillRef={pillRef} />
      )}
      {inNight && nightNav.status === 'failed' && (
        <HandsFocusToPill pillRef={pillRef}>
          <p className="wf-night-note" data-testid="night-note-failed">
            Couldn’t load the nights.{' '}
            <button type="button" className="wf-night-link" onClick={nightNav.retry}>Try again</button>
          </p>
        </HandsFocusToPill>
      )}
      {nightNav.nightEmpty && (
        <HandsFocusToPill pillRef={pillRef}>
          <p className="wf-night-note" data-testid="night-note-empty">
            No night-sky events in the next four nights.{' '}
            <button type="button" className="wf-night-link" onClick={nightNav.showDarkSky}>Show dark-sky forecast</button>
          </p>
        </HandsFocusToPill>
      )}
    </div>
  );
}

NightChrome.propTypes = {
  nightNav: PropTypes.shape({
    mode: PropTypes.oneOf(['sun', 'night']).isRequired,
    nightOffered: PropTypes.bool.isRequired,
    nightEmpty: PropTypes.bool.isRequired,
    status: PropTypes.oneOf(['loading', 'ready', 'failed']).isRequired,
    activeRow: ROW_SHAPE,
    layer: PropTypes.string,
    setLayer: PropTypes.func.isRequired,
    showDarkSky: PropTypes.func.isRequired,
    retry: PropTypes.func,
  }).isRequired,
  todayStr: PropTypes.string.isRequired,
  hotTopics: PropTypes.arrayOf(PropTypes.object),
  pillRef: PropTypes.shape({ current: PropTypes.any }),
  auroraScores: PropTypes.object,
  liveAuroraOnScreen: PropTypes.bool,
  listCard: PropTypes.shape({ key: PropTypes.string.isRequired, isNight: PropTypes.bool }),
};
