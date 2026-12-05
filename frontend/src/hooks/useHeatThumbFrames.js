import {
  useCallback, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import {
  buildFrame, drawThumb, firstPlacedKey, placeAllLabels, splitCardPlaces,
} from '../utils/heatThumbPaint.js';

/**
 * The heat strip's thumbnail painting and label placement: one paint per card canvas, the per-card frames
 * that paint leaves behind, and the greedy label placement over them.
 *
 * <p>Called from {@code WindowFirstHeatStrip} at the one place its cluster used to sit, so the declaration
 * order of its state and layout effect relative to the component's other hooks is unchanged. It returns the
 * frames and placements the markup reads, the label-node registrar the markup's refs call, the {@code paint}
 * callback the canvas hook takes, and the {@code measureKey} that hook's gate measures.
 *
 * @param {object} inputs
 * @param {Array} inputs.cards the window cards
 * @param {Map} inputs.pointSets keyed point sets, by card key
 * @param {Map} inputs.stoodSets stood-down places, by card key
 * @param {*} inputs.fieldReachById the reach lookup the split reads
 * @param {Function} inputs.plateHatched whether a card's plate is hatched "not rated yet"
 * @param {Function} inputs.unratedFor a card's "not rated yet" places
 * @param {object} inputs.fitTo the framing the thumbnails fit to
 * @param {string} inputs.todayStr the UK civil date
 * @param {number} inputs.frameAspect the thumbnail frame's clamped aspect
 * @param {?string} inputs.colourMode a repaint key only
 * @param {Array} inputs.framed the framing spots the region anchors read
 * @param {Array<string>} inputs.scopeNames the scope region names
 * @param {?object} inputs.origin the away origin, or null at home
 * @param {?{lat: number, lon: number}} inputs.homeCoords the reader's home
 * @param {boolean} inputs.shaped whether the body is shaped by the reader's picks
 * @param {?Map} inputs.groundSets the per-window grounds
 * @param {{days: Array}} inputs.matrix the window matrix
 * @param {*} inputs.quietDates the quiet dates
 * @param {*} inputs.quietOpen the opened quiet days
 * @returns {{frames: Map, labelPlacements: Map, registerLabelNode: Function, paint: Function,
 *   measureKey: ?string}} what the strip's markup and canvas hook read
 */
export function useHeatThumbFrames({
  cards, pointSets, stoodSets, fieldReachById, plateHatched, unratedFor, fitTo, todayStr, frameAspect, colourMode,
  framed, scopeNames, origin, homeCoords, shaped, groundSets, matrix, quietDates, quietOpen,
}) {
  /**
   * Per-card geography for the thumbnail overlay's home marker and area names (field-geography
   * plan §2.5) — one state object keyed by card key, replaced WHOLESALE on every paint, never
   * mutated incrementally. Anchors must never outlive the projection that produced them: a card
   * whose {@code drawGeo} call declines (geo failed, or too small) is simply absent from the next
   * map, which is what clears its labels rather than leaving them pinned to a stale coastline.
   */
  const [frames, setFrames] = useState(() => new Map());
  /**
   * Where each card's home marker and region labels actually ended up, or absent while the placer
   * has not run for that card's current frame — the same two-pass measurement
   * the since-deleted {@code WindowRowFieldMap} uses for its chips, because these labels are droppable (G1's
   * {@code placeWithNudges}) rather than the deleted popup's own never-dropped region labels.
   */
  const [labelPlacements, setLabelPlacements] = useState(() => new Map());
  /** Candidate DOM nodes for the measurement pass, keyed by `${cardKey}::home` / `${cardKey}::region::${name}`. */
  const labelNodeRefs = useRef(new Map());
  const registerLabelNode = useCallback((key, node) => {
    if (node) labelNodeRefs.current.set(key, node);
    else labelNodeRefs.current.delete(key);
  }, []);

  /**
   * One paint per card, at that card's OWN width.
   *
   * <p>⚠️ <b>The single measurement P2 took is no longer valid, and this is the change.</b> The
   * strip's six cards were one row of equal columns, so measuring the first well and spending it
   * on all six was exactly right. In the matrix they are not equal: on the phone a day holding one
   * window spans the full row, which is twice the width of a paired card in the same grid. Painting
   * it at a sibling's width would draw it at half scale inside its own box.
   *
   * <p>So the hook's measurement is used for the GATE (its retry budget, its floors, its
   * null-context guard — all properties of the document rather than of one card) and each canvas is
   * then measured against its own unpadded well. The fallback to the hook's width covers the
   * environment with no layout at all: jsdom reports every {@code clientWidth} as 0 unless a test
   * stubs it, and a zero-width paint would be a silent no-op rather than a visible one.
   *
   * <p>Memoised because the hook makes it a dependency of its paint effect; an inline arrow would
   * repaint on every render.
   *
   * <h3>Measured, because the plan asks for a number rather than an assertion (§10.1)</h3>
   *
   * <p>A full matrix repaint costs <b>60–210 ms</b> of main thread (median ~97 ms at 1180px, ~99 ms
   * at 390px), measured in Chrome with a {@code PerformanceObserver} on {@code longtask} over a
   * twelve-step width storm. The control run — the identical storm with this section
   * {@code display: none} — produced <b>zero</b> long tasks, so the cost is this surface's and not
   * the shell's. It is ~1.0–1.3 M device pixels across six canvases at DPR 2, roughly 3× P2's
   * one-row strip: the matrix trades six narrow thumbnails for two rows of wider ones. This figure
   * is the CANVAS paint alone and predates G2.
   *
   * <p><b>G2 re-measured the ADDED cost</b> — the geometry pass this paragraph now sits above
   * (anchor computation via {@code centroid}, plus the label placement {@code useLayoutEffect}) —
   * rather than replace the figure above with one from a different-sized catalogue, which would be
   * its own citation-rot. An eight-step width storm (1180→1000→820→640→390 and back) against a
   * seeded 21-location, 4-region local catalogue — far short of production's ~61-location roster,
   * so not a like-for-like comparison with the number above — recorded exactly <b>one</b> long
   * task, at 54 ms, across the whole storm. That is at the LOW end of the pre-G2 range on a
   * fraction of the roster, which is consistent with the added work being cheap relative to the
   * canvas paint it rides alongside, but a production-scale re-measurement of the combined pass is
   * a browser claim this session's local roster cannot make.
   *
   * <p>It is a cost per LAYOUT CHANGE, not per render — a resize, a rotate, an origin move — and the
   * dials are the plan's §5 invariants, so nothing here is retuned to buy it back. The identified
   * mitigation is a debounce on the observer's nonce (the design's own "debounced resize (170ms)"),
   * which would coalesce a desktop window-drag's many observations into one paint; it belongs in
   * {@link useHeatCanvas}, which the Map pane shares, and therefore in M5's performance pass rather
   * than here.
   */
  const paint = useCallback(({ width, canvases }) => {
    const nextFrames = new Map();
    for (const card of cards) {
      const canvas = canvases.get(card.key);
      if (!canvas) continue;
      const well = canvas.parentElement;
      // A card inside a folded quiet day has no layout box: its well measures 0, and the fallback below would paint it
      // at the frame's width, which `fit()` writes inline and which an opened fold would then keep (the hook's repaint
      // compares only the frame's width). Skipped, and repainted when the fold opens (the layout effect below).
      // `closest('[hidden]')` rather than `getClientRects()`: jsdom has no layout and reports no box for any well.
      if (well?.closest('[hidden]')) continue;
      const cardWidth = well && well.clientWidth > 0 ? well.clientWidth : width;
      const cardHeight = Math.round(cardWidth * frameAspect);
      const splits = splitCardPlaces(card, {
        pointSets, stoodSets, fieldReachById, hatched: plateHatched(card), unrated: unratedFor(card),
      });
      const projection = drawThumb(card, canvas, {
        cardWidth, cardHeight, splits, todayStr, fitTo, shaped, groundSets,
      });
      // No projection, no anchors — three different reasons (P0's note on `drawGeo`), none of
      // which leaves geometry worth keeping. Simply absent from `nextFrames`, which is what clears
      // this card's overlay below.
      if (!projection) continue;
      nextFrames.set(card.key, buildFrame(card, {
        cardWidth, cardHeight, projection, origin, homeCoords, framed, scopeNames,
      }));
    }
    // Replaced wholesale, never merged with the previous map — a card missing from this pass (its
    // canvas not yet attached, or `drawGeo` declining) must not keep last paint's anchors.
    setFrames(nextFrames);
  // `colourMode` is a REPAINT KEY, not a colour source — the same rule `MapHeatLayer` states.
  // These thumbnails paint through `heatField.js` -> `rampRgb`, which reads `scoreRamp`'s live
  // module state; when the settings fetch resolves after the first paint, `MODE` changes with no
  // card, point or frame changing, so a memoised callback keeps the OLD ramp on every thumbnail
  // while the verdict words and badges beside them repaint. Whether that happens at all depends
  // on which fetch wins, which makes it a race rather than a consistent bug.
    // Referenced so it is a REAL dependency, not a suppressed one: `exhaustive-deps` cannot see
    // that this callback's colours come from `scoreRamp`'s module state, so it reads the entry as
    // unnecessary. `void` makes the dependency honest and keeps the rule on.
    void colourMode;
  }, [cards, pointSets, stoodSets, fieldReachById, plateHatched, fitTo, todayStr, frameAspect, colourMode, framed, scopeNames,
    origin, homeCoords, shaped, groundSets, unratedFor]);

  /**
   * The greedy placement pass for the thumbnail overlay — home first, then regions in scope order
   * (field-geography plan §2.5), each through G1's {@code placeWithNudges} against the accumulating
   * box list. A layout effect rather than an ordinary one because it reads geometry (the candidate
   * elements' measured size) and then writes positions: an ordinary effect would let the browser
   * paint the off-screen measuring pass first, and every label would visibly snap into place a
   * frame later.
   *
   * <p>Two-pass measurement, the same technique the since-deleted {@code WindowRowFieldMap} uses for its chips: the
   * render below always emits a candidate for every anchor in {@code frames}, off-screen and
   * hidden until this effect has measured and placed it. Unlike that component's OWN region labels
   * (seeded, never dropped), these are droppable — a name that cannot find clear air is absent
   * rather than stacked or shrunk.
   */
  useLayoutEffect(() => {
    const next = placeAllLabels(frames, labelNodeRefs.current);
    // A setState in an effect, and it is the case the rule's own escape hatch is for: this is a
    // MEASUREMENT, not a derivation — a label's size is its text in a font the browser may still be
    // swapping, so it cannot be known from props alone. Bounded by `frames` being the only
    // dependency: this write changes `labelPlacements`, never `frames`, so it cannot loop.
    setLabelPlacements(next);
  }, [frames]);

  /**
   * The card whose well the canvas hook's gate measures.
   *
   * <p>⚠️ Taken from the MATRIX, not from {@code cards[0]}. The two can differ:
   * {@code buildWindowMatrix} places only the target types the grid has a row for, so a card it
   * dropped would register no canvas — and the gate would then wait on a ref that never arrives,
   * spend its thirty-frame budget and leave <em>every</em> canvas blank while every word on every
   * card rendered correctly. Unreachable while {@code TargetType} has two constants; the point is
   * that the gate's key and the grid's placement are now two decisions and must not be two answers.
   *
   * <p>⚠️ And never an AWAY card: it mounts no canvas (see {@code renderCard}), so a key that named one would
   * wait on a ref that never arrives, spend the thirty-frame budget and leave <em>every</em> heat map blank.
   *
   * <p>⚠️ And never a card inside a FOLDED quiet day: its body is {@code hidden}, so its well measures 0, the gate
   * reads TOO_SMALL for the whole thirty-frame budget, gives up, and {@code paint} never runs. Production 2026-11-28:
   * today folded as a quiet day and every thumbnail stayed black. A fold that opens changes this key (and
   * {@code measureAndPaint}'s identity), which re-runs the hook's paint effect.
   */
  const measureKey = useMemo(
    () => firstPlacedKey(matrix, quietDates, quietOpen),
    [matrix, quietDates, quietOpen],
  );

  return {
    frames, labelPlacements, registerLabelNode, paint, measureKey,
  };
}
