import { useCallback, useLayoutEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import BigSeasChip from './BigSeasChip.jsx';
import {
  HomeLabel, RegionLabel, RingLabel, StoodLabel,
} from './MapLabelItems.jsx';
import { LocationChip } from './MapLabelChips.jsx';
import { TopicBadgesAlone } from './MapTopicSymbols.jsx';
import { rankOnPress } from '../../utils/askPickChip.js';
import {
  aloneBadgeModel, buttonBoxStyle, inDomOrder, isBookmarked, labelBoxStyle, regionWarns, storeRef, tipPlaceLine, tipRatingLine, tipTideLine, warnOf,
} from '../../utils/mapLabelLayout.js';

/**
 * A big-seas chip (F2): it stands for its place, so only a PLACED one may carry the selected mark.
 *
 * @param {object} entry {@code {seas: item}}, from {@code inDomOrder}
 * @param {object} view the per-render values every label reads (see {@code MapLabelLayer})
 * @returns {import('react').ReactElement} the chip
 */
function seasChip(entry, view) {
  const it = entry.seas;
  const { tip } = view;
  return (
    <BigSeasChip
      key={it.key}
      item={it}
      style={view.buttonStyleFor(it.key)}
      // Only a PLACED chip may carry the selected mark: a hidden one is the first match for `closeCallout`'s
      // lookup and would take focus nowhere. Unplaced, the visible fallback ordinary chip of the same place
      // carries it.
      selected={view.selectedName === it.name && view.boxFor(it.key) != null}
      fade={view.askActive}
      warn={warnOf(view.warnCovered, it.name)}
      refCallback={storeRef(view.nodes.seasRefs, it.locationId)}
      onSelect={view.onSelect}
      onTipEnter={(e) => tip.showSeasTip(it.locationId, e)}
      onTipMove={tip.moveTip}
      onTipLeave={tip.hideTip}
    />
  );
}

/**
 * One entry of the chip tier: a big-seas chip, an Ask pick's chip or an ordinary place's chip.
 *
 * @param {object} entry an {@code inDomOrder} entry
 * @param {object} view the per-render values every label reads (see {@code MapLabelLayer})
 * @returns {import('react').ReactElement} the chip
 */
function renderChip(entry, view) {
  if (entry.seas) return seasChip(entry, view);
  const { spot } = entry;
  const { tip, placement } = view;
  const common = {
    spot,
    refCallback: storeRef(view.nodes.chipRefs, spot.name),
    style: view.buttonStyleFor(`chip:${spot.name}`),
    selectedName: view.selectedName,
    warnCovered: view.warnCovered,
  };
  return (
    <LocationChip
      key={spot.name}
      {...common}
      compact={Boolean(spot.askPick && view.isMeasured && placement.compact?.has(spot.name))}
      onSelect={view.onSelect}
      onSelectAskPick={view.onSelectAskPick}
      askActive={view.askActive}
      bookmarked={isBookmarked(view.favourites, spot)}
      planned={Boolean(view.plannedNames?.has(spot.name))}
      rampHex={view.rampHex}
      words={view.words}
      eventType={view.eventType}
      onPress={view.press(spot.name)}
      onTipEnter={(e) => tip.showTip(spot.name, e)}
      onTipMove={tip.moveTip}
      onTipLeave={tip.hideTip}
    />
  );
}

/**
 * One marked place's badges alone, for a place the placement pass gave no label. Always mounted, keyed by the place,
 * so a press (which changes the selection and so the frame) never unmounts the button it just focused: the placed box
 * is its position, hidden (parked off-screen while measuring, {@code display: none} once measured with no box) while
 * the place carries a label of its own. Its press is exactly the place's chip press (a pick's press chooses the pick's
 * card; any other selects the place).
 *
 * @param {object} entry a {@code frame.marked} entry
 * @param {object} view the per-render values every label reads (see {@code MapLabelLayer})
 * @returns {import('react').ReactElement} the badges
 */
function aloneBadges(entry, view) {
  const { spot } = entry;
  const model = aloneBadgeModel({
    spot, selectedName: view.selectedName, askActive: view.askActive, warnCovered: view.warnCovered,
  });
  const press = view.press(spot.name);
  return (
    <TopicBadgesAlone
      key={`topic:${spot.name}`}
      marks={spot.topicMarks}
      placeName={spot.name}
      ariaLabel={model.ariaLabel}
      style={view.buttonStyleFor(`topic:${spot.name}`)}
      refCallback={storeRef(view.nodes.aloneRefs, spot.name)}
      dataAsk={model.dataAsk}
      dataWarn={model.dataWarn}
      dataSelected={model.dataSelected}
      onPress={(pressEvent) => {
        // Focuses itself first, as a chip does: macOS and iOS Safari do not focus a tapped <button>.
        pressEvent.currentTarget.focus({ preventScroll: true });
        view.rememberFocus(spot.name);
        if (spot.askPick && view.onSelectAskPick) {
          view.tip.hideTip();
          view.onSelectAskPick(rankOnPress(spot.askPick));
        } else press();
      }}
    />
  );
}

/** How long after a press the focus hand-off may still act, in ms. */
const FOCUS_WAIT_MS = 1000;

/**
 * The chip, big-seas chip or badges that stand for a place once placed, to take focus from a pressed alone badge whose
 * place has just been given a label of its own (the selection moves `chipCandidates` first).
 *
 * @param {object} args {@code frame}, {@code placement}, {@code nodes} and the place's {@code name}
 * @returns {?HTMLElement} the visible stand-in, or null
 */
function focusStandIn({ frame, placement, nodes, name }) {
  const { placed } = placement;
  const sea = frame.bigSeasItems.find((it) => it.name === name);
  const stands = [
    [`topic:${name}`, nodes.aloneRefs.current.get(name)],
    [`chip:${name}`, nodes.chipRefs.current.get(name)],
    [sea?.key, nodes.seasRefs.current.get(sea?.locationId)],
  ];
  return stands.find(([key, el]) => placed.has(key) && el?.isConnected)?.[1] ?? null;
}

/**
 * Hands focus on after an alone badge was pressed: once the frame is measured, if the pressed button is no longer the
 * visible stand-in for its place (focus is on {@code <body>}, or on the button the pass has hidden), it goes to the
 * place's chip or badges, never to {@code <body>}. A reader who has moved focus elsewhere is left alone.
 *
 * @param {object} args {@code frame}, {@code isMeasured}, {@code placement} and {@code nodes}
 * @returns {{rememberFocus: Function, ownsFocus: Function}} {@code rememberFocus(name)}, called when an alone badge is
 *   pressed; {@code ownsFocus(node)}, true while this hand-off is waiting on a press or has given {@code node} up
 */
function useAloneFocusHandoff({ frame, isMeasured, placement, nodes }) {
  const pending = useRef(null);
  const givenUp = useRef(null);
  const ownsFocus = useCallback((node) => givenUp.current === node
    || (pending.current != null && Date.now() - pending.current.at <= FOCUS_WAIT_MS), []);
  const rememberFocus = useCallback((name) => { pending.current = { name, at: Date.now(), frame: null }; }, []);
  useLayoutEffect(() => {
    const wait = pending.current;
    if (!wait || !isMeasured) return;
    // The press itself re-renders the layer on the OLD frame: the hand-off waits for the frame the selection builds,
    // and gives up after a second so a later pan never takes focus from where the reader went.
    wait.frame ??= frame;
    if (wait.frame === frame) return;
    pending.current = null;
    const active = document.activeElement;
    const lost = !active?.isConnected || active === document.body || active.style.display === 'none';
    if (!lost) return;
    if (Date.now() - wait.at > FOCUS_WAIT_MS) givenUp.current = active;
    else focusStandIn({ frame, placement, nodes, name: wait.name })?.focus({ preventScroll: true });
  });
  return { rememberFocus, ownsFocus };
}

/** The place a chip, badges alone, big-seas chip or stood label stands for, or null when the node is none of them. */
function labelName({ frame, nodes, node }) {
  const keyOf = (store) => [...(store?.current ?? [])].find(([, el]) => el === node)?.[0];
  const seaId = keyOf(nodes.seasRefs);
  const stoodKey = keyOf(nodes.stoodRefs);
  return keyOf(nodes.chipRefs)
    ?? keyOf(nodes.aloneRefs)
    ?? frame.bigSeasItems.find((it) => it.locationId === seaId)?.name
    ?? frame.stood.find(({ place }) => place.key === stoodKey)?.place.name ?? null;
}

/**
 * The placement pass hides ({@code display: none}) a label it has no room for, and a browser drops focus from a
 * hidden element to {@code <body>}. A focused label it has just hidden hands focus to another label of its place,
 * else to the map itself (which pans with the arrows and still hears Escape). A pressed badge alone is left to
 * {@link useAloneFocusHandoff}, which has its own rule for when to give up.
 */
function useHiddenLabelRescue({ frame, isMeasured, placement, nodes, ownsFocus }) {
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (!isMeasured || active?.style?.display !== 'none' || ownsFocus(active)) return;
    const name = labelName({ frame, nodes, node: active });
    if (name == null) return;
    const target = focusStandIn({ frame, placement, nodes, name }) ?? active.closest('.leaflet-container');
    target?.focus({ preventScroll: true });
  });
}

/**
 * The label layer's content (code-quality-plan.md §4.1): every label of a frame, in the order the DOM has
 * always carried them — home, rings, regions, the chips (Ask picks first, then big-seas chips, then the rest),
 * then the stood-down places. The root `div` stays in `MapLabels`, which portals it into the Leaflet pane; this
 * component is its children, so each label mounts exactly where it did.
 *
 * @param {object} props
 * @param {object} props.frame the frame the paint built
 * @param {boolean} props.isMeasured whether the placement pass has run for this frame
 * @param {?{placed: Map<string, object>, compact: Set<string>}} props.placement the placement pass's result
 * @param {object} props.nodes the layer's refs (home, rings, regions, chips, big-seas chips, stood places)
 * @param {object} props.favourites the favourites context value
 * @param {object} props.tip {@code showTip}, {@code showSeasTip}, {@code moveTip} and {@code hideTip}
 * @param {?string} props.selectedName the selected place's name
 * @param {boolean} props.askActive whether an answer's picks are on the map
 * @param {?Set<string>} props.warnCovered the names inside the picked-out warning, or null
 * @param {?Map<string, number>} props.regionPicks sub-regions held per region, or null
 * @param {?Map<string, Array<object>>} props.warnRegions the warning lines per region name, or null
 * @param {Function} props.rampHex score to {@code '#rrggbb'}
 * @param {boolean} [props.words] whether the window's ratings are told in words
 * @param {?Function} props.onSelect called with a place's name
 * @param {?Function} props.onSelectAskPick called with a pick's rank
 * @returns {import('react').ReactElement} the labels
 */
export default function MapLabelLayer(props) {
  const {
    frame, isMeasured, placement, nodes, tip, selectedName, askActive, warnCovered, regionPicks, warnRegions, onSelect,
  } = props;
  const { rememberFocus, ownsFocus } = useAloneFocusHandoff({
    frame, isMeasured, placement, nodes,
  });
  useHiddenLabelRescue({
    frame, isMeasured, placement, nodes, ownsFocus,
  });
  const boxFor = (key) => (isMeasured ? placement.placed.get(key) : undefined);
  const styleFor = (key) => labelBoxStyle(boxFor(key), isMeasured);
  // Every label that is a button (chips, big-seas chips, stood-down labels, badges alone): a reorder can move the one
  // holding focus (see `buttonBoxStyle`). The span labels (home, rings, regions) take no focus and keep `styleFor`.
  const buttonStyleFor = (key) => buttonBoxStyle(boxFor(key), isMeasured);
  const view = {
    ...props,
    boxFor,
    styleFor,
    buttonStyleFor,
    rememberFocus,
    press: (name) => () => {
      // Belt and braces: a tooltip already showing never sits over the callout this opens.
      tip.hideTip();
      onSelect?.(name);
    },
  };
  return (
    <>
      {frame.homeItems.map((it) => (
        <HomeLabel key={it.key} nodeRef={nodes.homeRef} style={styleFor(it.key)} />
      ))}

      {frame.ringItems.map((it) => (
        <RingLabel key={it.key} text={it.text} refCallback={storeRef(nodes.ringRefs, it.key)} style={styleFor(it.key)} />
      ))}

      {frame.regionItems.map((it) => (
        <RegionLabel
          key={it.key}
          item={it}
          refCallback={storeRef(nodes.regionRefs, it.key)}
          style={styleFor(it.key)}
          tiny={frame.tiny}
          regionPicks={regionPicks}
          warns={regionWarns(warnRegions, it.rid)}
        />
      ))}

      {/* Badges alone come BEFORE the chips in the DOM: where a forced group overlaps a chip, the chip wins the pointer. */}
      {(frame.marked ?? []).map((entry) => aloneBadges(entry, view))}

      {inDomOrder([...frame.chips, ...frame.fallbackChips], frame.bigSeasItems).map((entry) => renderChip(entry, view))}

      {frame.stood.map(({ place }) => (
        <StoodLabel
          key={`stood:${place.key}`}
          place={place}
          refCallback={storeRef(nodes.stoodRefs, place.key)}
          style={buttonStyleFor(`stood:${place.key}`)}
          selected={selectedName === place.name}
          tiny={frame.tiny}
          askActive={askActive}
          warnCovered={warnCovered}
          planned={Boolean(props.plannedNames?.has(place.name))}
          onPress={view.press(place.name)}
        />
      ))}
    </>
  );
}

MapLabelLayer.propTypes = {
  frame: PropTypes.shape({
    homeItems: PropTypes.arrayOf(PropTypes.shape({ key: PropTypes.string })).isRequired,
    ringItems: PropTypes.arrayOf(PropTypes.shape({ key: PropTypes.string, text: PropTypes.string })).isRequired,
    regionItems: PropTypes.arrayOf(PropTypes.shape({ key: PropTypes.string, rid: PropTypes.string })).isRequired,
    chips: PropTypes.arrayOf(PropTypes.shape({})).isRequired,
    fallbackChips: PropTypes.arrayOf(PropTypes.shape({})).isRequired,
    bigSeasItems: PropTypes.arrayOf(PropTypes.shape({})).isRequired,
    stood: PropTypes.arrayOf(PropTypes.shape({})).isRequired,
    marked: PropTypes.arrayOf(PropTypes.shape({})),
    tiny: PropTypes.bool,
  }).isRequired,
  isMeasured: PropTypes.bool.isRequired,
  placement: PropTypes.shape({
    placed: PropTypes.instanceOf(Map),
    compact: PropTypes.instanceOf(Set),
  }),
  nodes: PropTypes.shape({
    homeRef: PropTypes.shape({}),
    ringRefs: PropTypes.shape({}),
    regionRefs: PropTypes.shape({}),
    chipRefs: PropTypes.shape({}),
    aloneRefs: PropTypes.shape({}),
    seasRefs: PropTypes.shape({}),
    stoodRefs: PropTypes.shape({}),
  }).isRequired,
  favourites: PropTypes.shape({
    status: PropTypes.string,
    isPlaceStarred: PropTypes.func,
  }).isRequired,
  tip: PropTypes.shape({
    showTip: PropTypes.func,
    showSeasTip: PropTypes.func,
    moveTip: PropTypes.func,
    hideTip: PropTypes.func,
  }).isRequired,
  selectedName: PropTypes.string,
  askActive: PropTypes.bool.isRequired,
  warnCovered: PropTypes.instanceOf(Set),
  regionPicks: PropTypes.instanceOf(Map),
  plannedNames: PropTypes.instanceOf(Set),
  warnRegions: PropTypes.instanceOf(Map),
  rampHex: PropTypes.func.isRequired,
  words: PropTypes.bool,
  eventType: PropTypes.string,
  onSelect: PropTypes.func,
  onSelectAskPick: PropTypes.func,
};

/**
 * The hover card's lines: the place's name, the event and rating line, region, drive time and sky class, and
 * the served tide fit phrase for either tier (tide-window-plan.md §3 T4 item 4), teal-inked only for a match.
 *
 * @param {object} props
 * @param {object} props.hover the hovered spot
 * @param {string|function} props.eventLabel the active event's label, or a function of the hovered spot giving it
 *   (while a place is selected, so another place never reads under that place's time)
 * @param {boolean} [props.words] whether the window's ratings are told in words
 * @param {string} [props.eventType] the window's kind
 * @returns {import('react').ReactElement} the lines
 */
export function ChipTipLines({
  hover, eventLabel, words, eventType,
}) {
  return (
    <>
      <div className="wf-maplab-tip-n">{hover.name}</div>
      <div className="wf-maplab-tip-s">
        {tipRatingLine(hover, typeof eventLabel === 'function' ? eventLabel(hover) : eventLabel, words, eventType)}
      </div>
      <div className="wf-maplab-tip-s">{tipPlaceLine(hover)}</div>
      {hover.tideTier && hover.tideFitPhrase && (
        <div
          className={`wf-maplab-tip-s${hover.tideTier === 'match' ? ' wf-maplab-tip-t' : ''}`}
          data-testid="map-label-tip-tide"
        >
          {tipTideLine(hover)}
        </div>
      )}
    </>
  );
}

ChipTipLines.propTypes = {
  hover: PropTypes.shape({
    name: PropTypes.string,
    tideTier: PropTypes.string,
    tideFitPhrase: PropTypes.string,
  }).isRequired,
  eventLabel: PropTypes.oneOfType([PropTypes.string, PropTypes.func]),
  words: PropTypes.bool,
  eventType: PropTypes.string,
};
