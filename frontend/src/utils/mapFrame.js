/** A region or area jump's fit padding. The map never opens on a jump's box, which is how the camera knows one. */
export const JUMP_PADDING = [40, 40];

/** The shaped body's own segment: whether it is offered, and the box its pressed half asks for. */
function picksFrame({ shaped, heat, picksView }) {
  const picksSegment = shaped && heat?.allowedBounds != null;
  const picksBounds = !picksSegment || picksView == null ? null
    : (picksView === 'picks' ? heat?.allowedBounds : heat?.catalogueBounds) || null;
  return { picksSegment, picksBounds };
}

/**
 * Which box the Map's camera is framed on. Pure: the scope states are `hooks/useMapScope.js`'s, the nonce
 * `hooks/useMapCamera.js`'s.
 *
 * @param {object} args
 * @param {boolean} args.shaped whether the reader's sub-region picks shaped the body
 * @param {object} [args.heat] the pane's heat input
 * @param {?string} args.picksView 'picks', 'all' or null
 * @param {?object} args.jumpFitOverride the standing jump
 * @param {boolean} args.heatArea whether the planning area is the scope
 * @param {number} args.heatFitNonce the scope refit's nonce
 * @returns {object} the picks segment's presence, the framed bounds with their nonce and padding, and the opening box
 */
export function buildMapFrame({ shaped, heat, picksView, jumpFitOverride, heatArea, heatFitNonce }) {
  /**
   * The camera's framing for each segment state — `null` when the roster cannot supply a box.
   *
   * <p>`jumpFitOverride` (map-tab-v2-plan.md §3 P11) wins outright while set — see its own
   * declaration (`hooks/useMapScope.js`) for why an override, not a second controller, is what keeps a region jump and an
   * ordinary scope press from racing each other's `fitBounds` call in the same commit.
   */
  const { picksSegment, picksBounds } = picksFrame({ shaped, heat, picksView });
  const heatBounds = jumpFitOverride
    ? jumpFitOverride.bounds
    : picksBounds || (heatArea ? heat?.areaBounds : heat?.catalogueBounds) || null;
  const heatBoundsNonce = jumpFitOverride ? jumpFitOverride.nonce : heatFitNonce;
  /** `[40, 40]` for a region jump (the design bundle's own `jumpTo`), `[28, 28]` otherwise. */
  const heatBoundsPadding = jumpFitOverride ? JUMP_PADDING : [28, 28];
  /** The box the map OPENS on, which is the area one whenever a field exists at all. */
  const openingBounds = (heat?.enabled ? heat.areaBounds : null) || null;
  return { picksSegment, heatBounds, heatBoundsNonce, heatBoundsPadding, openingBounds };
}
