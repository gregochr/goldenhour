import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { useAskPlaceSlot } from '../../context/AskPlaceSlotContext.jsx';

/**
 * Registers the Map's doors for the shell and the Ask dock (map-place-panel-plan.md K5, section 6 #17, #18 and #20),
 * and draws nothing. A component of its own so the registration is a hook that lives below {@code MapView}'s
 * "no forecast" early return, where its inputs are known.
 *
 * <p>Each door is a ref in {@link useAskPlaceSlot}'s offer that its reader calls at press time, so it can be a stable
 * function that always reaches the latest handler, and it is cleared the moment it stops being true:
 * <ul>
 *   <li>{@code pickRef}: how a pick card in the dock opens its place (only while the map is on screen beside the dock;
 *       with no door, a card only chooses the pick, as it always did);</li>
 *   <li>{@code backRef}: "Back to Ask", only while a panel is stacked over Ask (so {@code /} and the masthead field never
 *       reach into Plan or Coming up);</li>
 *   <li>{@code placeOpenRef}: a place is up and would stack, so a dock that opens over it mounts without taking focus.</li>
 * </ul>
 *
 * @param {object} props
 * @param {boolean} props.pickOn a pick card may open its place
 * @param {boolean} props.backOn a panel is stacked over Ask
 * @param {boolean} props.placeOpen a place is up that would stack over Ask
 * @param {function(number, ?object): void} props.onPick opens a pick's place: {@code (rank, {opener})}
 * @param {function(): void} props.onBack Back to Ask
 */
export default function AskPlaceDoors({
  pickOn, backOn, placeOpen, onPick, onBack,
}) {
  const placeSlot = useAskPlaceSlot();
  const latest = useRef(null);
  useEffect(() => {
    latest.current = { onPick, onBack };
  });
  useEffect(() => {
    if (!placeSlot) return undefined;
    const { pickRef, backRef, placeOpenRef } = placeSlot;
    pickRef.current = pickOn ? (rank, options) => latest.current.onPick(rank, options) : null;
    backRef.current = backOn ? () => latest.current.onBack() : null;
    placeOpenRef.current = placeOpen;
    return () => {
      pickRef.current = null;
      backRef.current = null;
      placeOpenRef.current = false;
    };
  }, [placeSlot, pickOn, backOn, placeOpen]);
  return null;
}

AskPlaceDoors.propTypes = {
  pickOn: PropTypes.bool.isRequired,
  backOn: PropTypes.bool.isRequired,
  placeOpen: PropTypes.bool.isRequired,
  onPick: PropTypes.func.isRequired,
  onBack: PropTypes.func.isRequired,
};
