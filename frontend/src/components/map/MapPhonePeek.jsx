import { useMemo } from 'react';
import PropTypes from 'prop-types';
import RegionsJump from './RegionsJump.jsx';
import FiltersPopover from './FiltersPopover.jsx';
import MapPeekSheet, { OtherWindowValue, MapPeekWindowsSection } from './MapPeekSheet.jsx';
import MapPeekTideSection from './MapPeekTideSection.jsx';
import MapPeekAsk, { MapPeekAskButton } from './MapPeekAsk.jsx';
import MapTopicStrip from './MapTopicStrip.jsx';
import MapPhonePeekLayers from './MapPhonePeekLayers.jsx';
import TideWave from './TideWave.jsx';
import { tideSummary } from '../../utils/mapPeek.js';
import { landingHeader } from '../../utils/mapLanding.js';
import { foreignModalOver } from '../../utils/mapForeignModal.js';

/**
 * The Tide peek button's value: the wave and the state word stay whole; only the trailing "· N dim" clause may
 * ellipsise when the 390px row is tight (C2 review), never the word that says what the tide is doing.
 *
 * @param {object} props
 * @param {?string} props.summary {@code mapPeek.tideSummary}'s string, e.g. "Mid ↑ · 17 dim"
 */
function TideButtonValue({ summary = null }) {
  const at = summary ? summary.indexOf(' · ') : -1;
  const state = at < 0 ? summary : summary.slice(0, at);
  const dim = at < 0 ? null : summary.slice(at);
  return (
    <>
      <TideWave />
      <span className="wf-map-peek-v-state">{state}</span>
      {dim && <span className="wf-map-peek-v-dim">{dim}</span>}
    </>
  );
}

TideButtonValue.propTypes = {
  summary: PropTypes.string,
};

/**
 * The Ask peek section's two doors onto it. `open` is `handlePeekPress('ask')`'s write without its toggle —
 * same gate, same clearing of the selection (the callout and an EXPANDED sheet must never coexist; only the
 * minimised line may) — behind the one refusal every Ask entry makes: it never opens over a dialog
 * (`foreignModalOver`, the predicate every Escape rule on this tab and the shell's own `openAskSheet` apply).
 * `toggle` is the Ask peek button's: open the section, or close it when it is open — the toggle every other peek
 * button has (C2 step 2); closing never needs the refusal.
 */
function askSectionHandlers({ openMapMenu, setOpenMapMenu, mapPaneRef, setSelectedLocationName }) {
  function open() {
    if (foreignModalOver(mapPaneRef.current)) return;
    // Not `handlePeekPress`'s toggle: this only ever OPENS (the minimised line is not drawn while the
    // section is open), and a second press landing before the first has re-rendered must not shut it.
    setSelectedLocationName(null);
    setOpenMapMenu('peek:ask');
  }
  function toggle() {
    if (openMapMenu === 'peek:ask') setOpenMapMenu(null);
    else open();
  }
  return { open, toggle };
}

/** The Ask answer's two plan-side doors: open a card's place in Plan, and set the postcode in Settings. */
function buildAskPlanActions({ onOpenLocationSheet, onOpenSettings }) {
  return {
    openInPlan: onOpenLocationSheet
      ? (card) => onOpenLocationSheet({
        id: card.locationId ?? null,
        name: card.name,
        regionName: card.regionName ?? null,
        inPlan: true,
        date: card.date,
        targetType: card.targetType,
      })
      : undefined,
    setPostcode: onOpenSettings ? () => onOpenSettings() : undefined,
  };
}

/**
 * Where focus lands when a peek section's body unmounts holding it and no answer is minimised: the Ask
 * button, unless it is DISABLED (unreachable, `down`; a locked button is live) or not drawn (Ask off) —
 * `.focus()` on a disabled button does nothing and focus would fall to `<body>` — in which case the Other
 * windows button, which is the one peek button guaranteed to stay mounted. A stable object with a getter,
 * so it reads the button's state at the moment focus is handed on.
 */
function useAskEntryFocusRef(askButtonRef, windowsPeekBtnRef) {
  return useMemo(() => ({
    get current() {
      const button = askButtonRef.current;
      return button && !button.disabled ? button : windowsPeekBtnRef.current;
    },
  }), [askButtonRef, windowsPeekBtnRef]);
}

/**
 * The two Ask slots of the peek sheet — the Ask peek button and the Ask section — each drawn only while the Ask row
 * is on (`ask.rowOn`).
 */
function askSlots({ ask, askMode, askSection, askPlanActions, refs, setOpenMapMenu, onPeekPress }) {
  const { layersPeekBtnRef, askDoorRef, askButtonRef, windowsPeekBtnRef } = refs;
  return {
    askButton: ask.rowOn ? (
      <MapPeekAskButton
        mode={askMode}
        onPress={askSection.toggle}
        buttonRef={askButtonRef}
        seenError={ask.seenError}
      />
    ) : null,
    ask: ask.rowOn ? (
      <MapPeekAsk
        mode={askMode}
        onOpen={askSection.open}
        onClose={() => setOpenMapMenu(null)}
        onOpenLayers={() => onPeekPress('lay')}
        buttonRef={askButtonRef}
        seenError={ask.seenError}
        onSeenError={ask.onSeenError}
        windowsRef={windowsPeekBtnRef}
        doorRef={askDoorRef}
        layersRef={layersPeekBtnRef}
        planActions={askPlanActions}
      />
    ) : null,
  };
}

/**
 * The Tide section: its button's value and its body, both inside the peek sheet.
 *
 * @param {object} props
 * @param {object} props.tide the tide inputs (see {@link MapPhonePeek})
 * @param {?object} props.activeEvent the active window row
 * @param {{current: ?HTMLElement}} props.tidePeekBtnRef the Tide peek button's ref (the next-fit jump's focus target)
 */
function PeekTideBody({ tide, activeEvent, tidePeekBtnRef }) {
  return (
    <MapPeekTideSection
      tide={activeEvent?.tide ?? null}
      activeRow={activeEvent}
      sunriseTime={tide.sunriseTime}
      sunsetTime={tide.sunsetTime}
      model={tide.model}
      locked={tide.locked}
      onSelectEv={tide.onSelectEv}
      focusTargetRef={tidePeekBtnRef}
    />
  );
}

PeekTideBody.propTypes = {
  tide: PropTypes.shape({
    sunriseTime: PropTypes.string,
    sunsetTime: PropTypes.string,
    model: PropTypes.object.isRequired,
    locked: PropTypes.bool.isRequired,
    onSelectEv: PropTypes.func.isRequired,
  }).isRequired,
  activeEvent: PropTypes.object,
  tidePeekBtnRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
};

/** The topic strip inside the Windows section (`variant="sheet"`), mounted only while the phone shows topics. */
function PeekTopics({ topics, tideShown, upsellOpen, windowsPeekBtnRef, mapPaneRef }) {
  return (
    <MapTopicStrip
      variant="sheet"
      grid={topics.grid}
      selectedType={topics.activeChip?.type ?? null}
      currentTypes={topics.chipTypes}
      openByDefault={topics.suppressed}
      fallbackFocus={() => (windowsPeekBtnRef.current ?? mapPaneRef.current)?.focus({ preventScroll: true })}
      onToggleType={topics.onToggleType}
      lockedTopicTypes={topics.lockedTypes}
      upsellOpen={upsellOpen}
      doorPopup={false}
      doorDisabled={!tideShown}
      onPick={topics.onPick}
      onSelectHw={topics.onSelectHw}
    />
  );
}

PeekTopics.propTypes = {
  topics: PropTypes.shape({
    grid: PropTypes.any,
    activeChip: PropTypes.shape({ type: PropTypes.string }),
    chipTypes: PropTypes.arrayOf(PropTypes.string),
    suppressed: PropTypes.bool,
    onToggleType: PropTypes.func.isRequired,
    lockedTypes: PropTypes.arrayOf(PropTypes.string),
    onPick: PropTypes.func.isRequired,
    onSelectHw: PropTypes.func.isRequired,
  }).isRequired,
  tideShown: PropTypes.bool.isRequired,
  upsellOpen: PropTypes.bool.isRequired,
  windowsPeekBtnRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  mapPaneRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
};

/** The Windows section's body: the window list, its landing heading, the older-day door and the topic strip. */
function PeekWindowsBody({ windows, topics, activeEvent, section, tideShown, upsellOpen, refs }) {
  const listDoor = windows.onOpenList && windows.selectedCard && section === 'win'
    ? { count: windows.listSpotCount(), onOpen: windows.onPressList }
    : null;
  return (
    <MapPeekWindowsSection
      shaped={windows.shaped}
      auroraAlertNight={windows.auroraAlertNight}
      auroraAlertLevel={windows.auroraAlertLevel}
      // A night-only list (the aurora-only tab) has no solar rows for the landing header to
      // name, which left an empty heading: fall back to the first row's own label ("Tonight").
      heading={landingHeader(windows.nextTwo) || (windows.noSolarEvent ? (windows.rows[0]?.label ?? '') : '')}
      rows={windows.rows}
      verdicts={windows.verdicts}
      activeId={activeEvent?.id ?? null}
      onSelect={windows.onSelect}
      onOpenDrilldown={activeEvent && activeEvent.served !== false ? windows.onOpenDrilldown : null}
      listDoor={listDoor}
      canLoadOlder={windows.canLoadOlder}
      olderDayLabel={windows.olderDayLabel}
      emptyOlderDayLabel={windows.emptyOlderDayLabel}
      olderDayLoadingLabel={windows.olderDayLoadingLabel}
      onLoadOlderDay={windows.onLoadOlder}
      ratedCounts={windows.ratedCounts}
      auroraDoor={windows.auroraDoor}
      topics={topics.mounted ? (
        <PeekTopics
          topics={topics}
          tideShown={tideShown}
          upsellOpen={upsellOpen}
          windowsPeekBtnRef={refs.windowsPeekBtnRef}
          mapPaneRef={refs.mapPaneRef}
        />
      ) : null}
    />
  );
}

PeekWindowsBody.propTypes = {
  windows: PropTypes.shape({
    shaped: PropTypes.any,
    auroraAlertNight: PropTypes.any,
    auroraAlertLevel: PropTypes.any,
    nextTwo: PropTypes.any,
    noSolarEvent: PropTypes.bool,
    rows: PropTypes.arrayOf(PropTypes.object).isRequired,
    verdicts: PropTypes.instanceOf(Map),
    onSelect: PropTypes.func.isRequired,
    onOpenDrilldown: PropTypes.func,
    onOpenList: PropTypes.func,
    selectedCard: PropTypes.any,
    listSpotCount: PropTypes.func.isRequired,
    onPressList: PropTypes.func,
    canLoadOlder: PropTypes.bool,
    olderDayLabel: PropTypes.any,
    emptyOlderDayLabel: PropTypes.any,
    olderDayLoadingLabel: PropTypes.any,
    onLoadOlder: PropTypes.func,
    ratedCounts: PropTypes.any,
    auroraDoor: PropTypes.any,
  }).isRequired,
  topics: PropTypes.shape({ mounted: PropTypes.bool }).isRequired,
  activeEvent: PropTypes.shape({ id: PropTypes.any, served: PropTypes.bool }),
  section: PropTypes.string,
  tideShown: PropTypes.bool.isRequired,
  upsellOpen: PropTypes.bool.isRequired,
  refs: PropTypes.shape({
    windowsPeekBtnRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
    mapPaneRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  }).isRequired,
};

/**
 * The phone's peek sheet and its two chip-hidden hosts (code-quality-plan.md Phase 2f-6): the part of `MapView`
 * that draws only under `isMobile`, mounted by the caller behind that gate so the state it owns lives exactly as long
 * as the old inline JSX did. The section state (`openMapMenu`, `sheetSection`, `askMode`), the peek-press handlers and
 * the Escape order stay in `MapView`; this draws them.
 *
 * <p>The two hosts stay mounted OUTSIDE the peek body with their chip withheld (a Codex finding on the plan's M0,
 * gregochr/goldenhour#923): the peek body unmounts the moment `openMapMenu` leaves `'peek:lay'`, so a host mounted
 * INSIDE the Layers section would be torn down by the very press that opens its sheet. The restore target is the
 * Layers peek button, which stays mounted while the sheet is collapsed (map-mobile-sheet-plan.md §3 M2 task 6).
 *
 * @param {object} props
 * @param {{regionsJumpProps: object, filtersPopoverProps: object}} props.hosts the two hosts' own props
 * @param {object} props.refs the refs shared with `MapView`: `layersPeekBtnRef`, `askDoorRef`, `askButtonRef`,
 *   `windowsPeekBtnRef`, `tidePeekBtnRef`, `mapPaneRef` (passed through as the same ref objects)
 * @param {?string} props.section the open peek section (`'ask'|'win'|'lay'|'tide'`, or null)
 * @param {string} props.askMode the Ask conversation's mode (`'minimised'` while an answer is parked on the line)
 * @param {?string} props.openMapMenu the pane's one open-menu value
 * @param {Function} props.setOpenMapMenu writes it
 * @param {Function} props.onPeekPress `handlePeekPress` — takes `'win' | 'lay' | 'tide'`
 * @param {?object} props.activeEvent the active window row
 * @param {object} props.ask the Ask row: `rowOn`, `seenError`, `onSeenError`, `planActions` inputs
 *   (`onOpenLocationSheet`, `onOpenSettings`), `setSelectedLocationName`
 * @param {object} props.tide the Tide section: `shown`, `pulse`, `onPulseEnd`, the button's focus handlers, the strip
 *   `model` and its sunrise/sunset times, `locked`, `onSelectEv`, and the saved `mode` with its `onModePress`
 * @param {object} props.windows the Windows section's inputs, with `otherRow`/`otherVerdict` for its button
 * @param {object} props.topics the topic strip's inputs (`mounted` gates it)
 * @param {object} props.layers the Layers section's inputs (see {@link MapPhonePeekLayers})
 */
export default function MapPhonePeek({
  hosts, refs, section, askMode, openMapMenu, setOpenMapMenu, onPeekPress, activeEvent, ask, tide, windows, topics,
  layers,
}) {
  const {
    layersPeekBtnRef, askDoorRef, askButtonRef, windowsPeekBtnRef, tidePeekBtnRef, mapPaneRef,
  } = refs;
  const askSection = askSectionHandlers({
    openMapMenu, setOpenMapMenu, mapPaneRef, setSelectedLocationName: ask.setSelectedLocationName,
  });
  const askPlanActions = buildAskPlanActions(ask);
  const askEntryFocusRef = useAskEntryFocusRef(askButtonRef, windowsPeekBtnRef);
  // The Layers button is not drawn while the minimised line has replaced the buttons (F4), so the
  // return address falls back to the line's Layers door, then to the Ask button.
  const restoreFallback = () => layersPeekBtnRef.current ?? askDoorRef.current ?? askButtonRef.current;
  return (
    <>
      <RegionsJump {...hosts.regionsJumpProps} chipHidden restoreFallback={restoreFallback} />
      <FiltersPopover {...hosts.filtersPopoverProps} chipHidden restoreFallback={restoreFallback} />
      {/* The peek sheet itself (map-mobile-sheet-plan.md §3 M2, Tide wired at M3, its
          fuller Auto/Always/Off gate and pulse wired at M5). The Tide button is gated on
          `tideCuesOn` — the SAME one gate the spot-build site's `tideTier` null reads
          (§1 #6) — never a second flag. */}
      <MapPeekSheet
        section={section}
        askMode={askMode}
        /* The door while an answer is minimised (the buttons or the open section's body unmount
           holding focus onto the line); the Ask button otherwise — still reachable: a section
           closing with no answer standing (Escape in the Layers body) leaves the four buttons. */
        fallbackFocusRef={askMode === 'minimised' ? askDoorRef : askEntryFocusRef}
        {...askSlots({
          ask, askMode, askSection, askPlanActions, refs, setOpenMapMenu, onPeekPress,
        })}
        onPressWindows={() => onPeekPress('win')}
        onPressLayers={() => onPeekPress('lay')}
        onPressTide={() => onPeekPress('tide')}
        tideVisible={tide.shown}
        tidePulse={tide.pulse}
        onTidePulseEnd={tide.onPulseEnd}
        layersButtonRef={layersPeekBtnRef}
        windowsButtonRef={windowsPeekBtnRef}
        tideButtonRef={tidePeekBtnRef}
        onTideButtonFocus={tide.onButtonFocus}
        onTideButtonBlur={tide.onButtonBlur}
        tideButtonContent={(
          <TideButtonValue
            summary={tideSummary(activeEvent?.tide, tide.locked ? 0 : tide.model.dimmed.length)}
          />
        )}
        tideBody={<PeekTideBody tide={tide} activeEvent={activeEvent} tidePeekBtnRef={tidePeekBtnRef} />}
        otherWindowContent={(
          <OtherWindowValue row={windows.otherRow} verdict={windows.otherVerdict} />
        )}
        windowsBody={(
          <PeekWindowsBody
            windows={windows}
            topics={topics}
            activeEvent={activeEvent}
            section={section}
            tideShown={tide.shown}
            upsellOpen={openMapMenu === 'peek:tide'}
            refs={refs}
          />
        )}
        layersBody={(
          <MapPhonePeekLayers
            layers={layers}
            tide={{ locked: tide.locked, mode: tide.mode, onModePress: tide.onModePress }}
            setOpenMapMenu={setOpenMapMenu}
          />
        )}
      />
    </>
  );
}

const REF_PROP_TYPE = PropTypes.shape({ current: PropTypes.any });

MapPhonePeek.propTypes = {
  hosts: PropTypes.shape({
    regionsJumpProps: PropTypes.object.isRequired,
    filtersPopoverProps: PropTypes.object.isRequired,
  }).isRequired,
  refs: PropTypes.shape({
    layersPeekBtnRef: REF_PROP_TYPE.isRequired,
    askDoorRef: REF_PROP_TYPE.isRequired,
    askButtonRef: REF_PROP_TYPE.isRequired,
    windowsPeekBtnRef: REF_PROP_TYPE.isRequired,
    tidePeekBtnRef: REF_PROP_TYPE.isRequired,
    mapPaneRef: REF_PROP_TYPE.isRequired,
  }).isRequired,
  section: PropTypes.string,
  askMode: PropTypes.oneOf(['off', 'collapsed', 'expanded', 'minimised', 'section']).isRequired,
  openMapMenu: PropTypes.string,
  setOpenMapMenu: PropTypes.func.isRequired,
  onPeekPress: PropTypes.func.isRequired,
  activeEvent: PropTypes.shape({ id: PropTypes.any, tide: PropTypes.any, served: PropTypes.bool }),
  ask: PropTypes.shape({
    rowOn: PropTypes.bool.isRequired,
    seenError: PropTypes.string,
    onSeenError: PropTypes.func.isRequired,
    onOpenLocationSheet: PropTypes.func,
    onOpenSettings: PropTypes.func,
    setSelectedLocationName: PropTypes.func.isRequired,
  }).isRequired,
  tide: PropTypes.shape({
    shown: PropTypes.bool.isRequired,
    pulse: PropTypes.bool.isRequired,
    onPulseEnd: PropTypes.func.isRequired,
    onButtonFocus: PropTypes.func.isRequired,
    onButtonBlur: PropTypes.func.isRequired,
    model: PropTypes.shape({ dimmed: PropTypes.arrayOf(PropTypes.any).isRequired }).isRequired,
    sunriseTime: PropTypes.string,
    sunsetTime: PropTypes.string,
    locked: PropTypes.bool.isRequired,
    onSelectEv: PropTypes.func.isRequired,
    mode: PropTypes.oneOf(['auto', 'always', 'off']).isRequired,
    onModePress: PropTypes.func.isRequired,
  }).isRequired,
  windows: PropTypes.shape({
    otherRow: PropTypes.any,
    otherVerdict: PropTypes.any,
  }).isRequired,
  topics: PropTypes.shape({ mounted: PropTypes.bool }).isRequired,
  layers: PropTypes.shape({
    filterActiveCount: PropTypes.number.isRequired,
    heatOffered: PropTypes.bool.isRequired,
    unscoredLineShown: PropTypes.bool.isRequired,
    windowUnscored: PropTypes.bool.isRequired,
    colourKey: PropTypes.shape({ label: PropTypes.string }).isRequired,
    bigSeasShown: PropTypes.bool.isRequired,
    // `heatOffered && shaped && …` upstream, so a `false` is as possible as a null.
    legendPicks: PropTypes.oneOfType([
      PropTypes.shape({ allowed: PropTypes.number, total: PropTypes.number }),
      PropTypes.bool,
    ]),
    isAuroraMode: PropTypes.bool.isRequired,
    isAstroMode: PropTypes.bool.isRequired,
    stoodPoints: PropTypes.arrayOf(PropTypes.any).isRequired,
  }).isRequired,
};
