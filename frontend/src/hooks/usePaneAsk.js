import { useCallback, useEffect, useMemo } from 'react';
import { useAsk } from '../context/AskContext.jsx';
import { buildMapAskContext } from '../utils/askMapContext.js';

/**
 * The Map pane's end of Ask PhotoCast: what the conversation hands {@code MapView} as props, and the channel
 * the Map's scope and window go up through.
 *
 * @param {Array<object>} regions the regions payload the briefing provider publishes, to name-match region ids
 * @returns {{askPicks: Array<object>, askSelectedRank: ?number, onSelectAskPick: Function, askWindow: ?object,
 *   askAnswerId: ?number, onAskContext: Function, askOffered: boolean, askPhase: ?string}}
 */
export function usePaneAsk(regions) {
  // ── Ask PhotoCast (F3, docs/engineering/ask-photocast-plan.md §2.7) ─────────────────────────────
  // This pane is a descendant of `AskProvider` (the shell's tree) and `MapView` is the pane's own
  // child, so the pane is the one place both ends of the linkage meet: it hands the answer DOWN as
  // props and takes the Map's scope and window UP into `AskContext`'s registration channel, which the
  // dock and the tablet sheet read. With no provider (every pane test that predates Ask) the context
  // default is Ask OFF with no cards, so every value below is the empty one and `MapView` draws
  // exactly what it did before.
  const ask = useAsk();
  const {
    pickCards, selectedPick, selectionNonce, selectionCallout, answer: askAnswer, selectPick: selectAskPick,
    registerMapContext, availability: askAvailability, phase: askPhase,
  } = ask;
  /**
   * Whether the phone's peek sheet draws Ask's row (F4): Ask is on, locked (a live door to the upsell), or unreachable and shown disabled
   * — the shell's own "an entry exists" test, `pending` and `off` draw nothing (and the default
   * context, with no provider, is `off`: a rewound page and every test that predates Ask). `MapView`
   * adds the phone and the tab.
   */
  const askOffered = askAvailability === 'on' || askAvailability === 'down' || askAvailability === 'locked';
  /**
   * The picks `MapView` marks, each already joined to the briefing (`utils/askModel.buildPickCards`):
   * the rating and verdict are the PICK'S window's, never the active window's. Filter/map over served
   * facts. Stable while the cards are.
   */
  const askPicks = useMemo(() => pickCards.map((card) => ({
    rank: card.rank,
    locationId: card.locationId,
    name: card.name,
    date: card.date,
    eventType: card.targetType,
    shortWindow: card.shortWindow,
    rating: card.rating,
    verdict: card.verdict,
    label: card.label,
  })), [pickCards]);
  /**
   * The window the CHOSEN pick names, with a nonce that is new on every choice — the pick chosen
   * twice is two choices, and the second must move the map back if the reader has moved it since. The
   * window-follow channel lives here (and in `MapView`'s own effect), not in `App`: `AppInner` is
   * ABOVE `AskProvider` and cannot hear the conversation. Not `planHandoff`: see `MapView`.
   */
  const chosenCard = pickCards.find((card) => card.rank === selectedPick) ?? null;
  const chosenDate = chosenCard?.date ?? null;
  const chosenType = chosenCard?.targetType ?? null;
  const chosenLocationId = chosenCard?.locationId ?? null;
  // `callout` and `locationId` ride the nonce (docs/engineering/phone-pick-callout-plan.md §3 P1): the
  // intent belongs to the choice that made it, so a card choice (callout false) can never inherit a chip's.
  const askWindow = useMemo(
    () => (chosenDate && chosenType && selectionNonce > 0
      ? {
        date: chosenDate,
        eventType: chosenType,
        nonce: selectionNonce,
        callout: selectionCallout === true,
        locationId: chosenLocationId,
      }
      : null),
    [chosenDate, chosenType, selectionNonce, selectionCallout, chosenLocationId],
  );
  /** The camera fits once per answer that has picks on the map. */
  const askAnswerId = pickCards.length > 0 ? (askAnswer?.id ?? null) : null;
  /**
   * The Map's scope and window, as `AskContext` wants them: names become region ids by name (the one
   * key the briefing and the regions payload share), and the words for the chips are written once.
   * `useCallback`'d, not a literal — `MapView` is `React.memo`'d and an unstable function would defeat it.
   */
  const onAskContext = useCallback(
    (facts) => registerMapContext(buildMapAskContext(facts, regions)),
    [registerMapContext, regions],
  );
  // The pane never unmounts while the app lives, but a test (or a future change) can unmount it: the
  // dock must not go on quoting a scope that no longer exists.
  useEffect(() => () => registerMapContext(null), [registerMapContext]);

  return {
    askPicks,
    askSelectedRank: selectedPick,
    onSelectAskPick: selectAskPick,
    askWindow,
    askAnswerId,
    onAskContext,
    askOffered,
    askPhase,
  };
}
