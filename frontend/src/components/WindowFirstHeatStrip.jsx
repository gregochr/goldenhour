import React, {
  useEffect, useId, useLayoutEffect, useRef, useState,
} from 'react';
import PropTypes from 'prop-types';
import { useHeatCanvas } from '../hooks/useHeatCanvas.js';
import { useHeatThumbFrames } from '../hooks/useHeatThumbFrames.js';
import { useHeatStripModel } from '../hooks/useHeatStripModel.js';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { useFavourites } from '../context/FavouritesContext.jsx';
import { MATRIX_ROW } from '../utils/windowFirstMatrix.js';
import { isFoldedQuiet, topicLaneCount } from '../utils/quietDays.js';
import {
  goneSunrise, laneActions, quietBodyId, warningFooterFor,
} from '../utils/heatStripModel.js';
import { withStripDefaults } from '../utils/heatStripProps.js';
import WindowGlanceLanes from './WindowGlanceLanes.jsx';
import { useWarnings } from '../context/WarningsContext.jsx';
import { buildWatchedLanes } from '../utils/watchedDates.js';
import { prefersReducedMotion } from '../utils/askCamera.js';
import { heatCardView } from '../utils/heatCardView.js';
import HeatThumbLabels from './heatstrip/HeatThumbLabels.jsx';
import HeatCardBody from './heatstrip/HeatCardBody.jsx';
import HeatQuietFold from './heatstrip/HeatQuietFold.jsx';
import HeatQuietCell from './heatstrip/HeatQuietCell.jsx';
import HeatEmptyCell from './heatstrip/HeatEmptyCell.jsx';
import HeatDayHeader from './heatstrip/HeatDayHeader.jsx';
import HeatCardsRow from './heatstrip/HeatCardsRow.jsx';
import HeatStripFoot from './heatstrip/HeatStripFoot.jsx';
import HeatStripChange from './heatstrip/HeatStripChange.jsx';
import HeatStripBeyond from './heatstrip/HeatStripBeyond.jsx';


// Re-exported so existing importers (MapView, the test suites) keep their import path.
export { bestReachLine } from '../utils/bestReachLine.js';
export { AREA_FULL, AREA_TINY, TINY_NAME_WIDTH } from '../utils/heatAreaLabel.js';
export { THUMB_ASPECT_MIN, THUMB_ASPECT_MAX, thumbAspect } from '../utils/heatStripModel.js';

/**
 * The strip's own measurement floor, handed to {@link useHeatCanvas}.
 *
 * <p><b>26, not 21, and the extra five pixels are the height gate.</b> {@code drawGeo} tests BOTH
 * dimensions ({@code !(w > 20) || !(h > 20)}) while this measures width alone, and the height is
 * {@code width × frameAspect} with the aspect floored at {@link THUMB_ASPECT_MIN}. At a width just
 * above the floor the measurement passes, the height lands at 20 or below, and {@code drawGeo}
 * declines with the retry budget already spent — a permanently blank canvas from a gate the retry
 * cannot see.
 *
 * <p>⚠️ <b>It is derived from the aspect floor and MOVED WITH IT.</b> At P2's floor of 0.85 it was
 * 25; the v3 clamp is 0.78, where 25 × 0.78 = 19.5 and the height gate fires. The derivation is
 * {@code ceil(20 / aspectFloor)} = {@code ceil(25.64)} = <b>26</b> — and it works because the hook's
 * own test is STRICT ({@code !(width > minPx)}), so the smallest width that ever reaches
 * {@code drawGeo} is 27 and {@code round(27 × 0.78) = 21 > 20}. Anyone re-tuning
 * {@link THUMB_ASPECT_MIN} must re-derive this in the same edit.
 *
 * <p>Unreachable at any supported viewport (a 26px cell needs a ~120px container), so it closes a
 * latent mismatch rather than a live defect. The hook carries the general form of the rule as well
 * ({@code MIN_CANVAS_PX}); this constant is what makes it unreachable here, and is the boundary
 * this component's own tests pin.
 */
const MIN_THUMB_PX = 26;

/**
 * The Plan pane's matrix — the week as day columns, sunrise over sunset, and the plan itself.
 *
 * <h2>It is no longer an index into a list; it IS the plan</h2>
 *
 * <p>Plan-matrix §1. P2 shipped this as one row of six thumbnails labelling the window rows
 * beneath them. The v3 design turns the row into a <b>matrix</b> — a column per day, sunrise on
 * the upper row and sunset on the lower — and moves the verdict word, the pick, the topics and
 * the best place you could actually drive to onto the card faces themselves. Reading down a
 * column is one day; reading across a row compares the same light day to day.
 *
 * <p><b>The list below stays alive this phase.</b> Card click keeps P2's behaviour (open the
 * window's row and scroll to it), so {@code aria-expanded}/{@code aria-controls} still point at a
 * real element. M2 replaces both with a dialog and deletes the list.
 *
 * <h2>Placement is explicit, and that is what makes the phone free</h2>
 *
 * <p>{@code buildWindowMatrix} derives the columns from the data and every cell carries
 * {@code --c}/{@code --r}, so the stylesheet places rather than flows. The phone transposes the
 * identical markup into two columns under a spanning day header with no second render path — a
 * day holding one window keeps its half-width cell ({@code .solo} is only a marker) and the empty
 * cell beside it is shown with the same copy as desktop, so a lone, often weak, window is not
 * promoted to a full-width hero card.
 *
 * <h2>Every word on a card comes from the payload</h2>
 *
 * <p>Plan §3 rule 1, restated because the design breaks it and we do not: the bundle derives its
 * verdict word from a client threshold on a client average ({@code >= 3.7} / {@code >= 2.8}). Here
 * the word is {@code card.verdictLabel} and its colour is a LOOKUP on {@code card.verdict}
 * ({@code verdictWordTone}) — a comparison operator anywhere in this file's verdict path is a defect.
 * The picks are the served {@code BriefingWindow.pick}, so an away plan whose pick names a
 * scoped-out region legitimately shows no legend at all (D-5).
 *
 * <p><b>The word follows the tier, and is still a lookup</b> (reach-scoped-card-plan R2). Under a finite tier the
 * server serves each window's headline recomputed over the places in reach, and a card that wears it carries
 * {@code verdictScope}; the scope is printed under the verdict row and voiced straight after the word. The headline
 * used to ignore the tier by design, which left it describing the roster beside a Spread row that counted only what
 * was in reach. Nothing here compares a number to decide the word, before or after.
 *
 * <h2>The two client derivations, and why they are client-side</h2>
 *
 * <p>The spread histogram and the best-reachable line are measured over the card's <b>pool</b> —
 * origin-scoped, canopy-filtered, reach-gated, before the rating floor. Reach is per-user and must
 * never ride the shared, ETag-revalidated briefing payload (plan §3 rule 4), so "how many places
 * could I get to, and which is the best of them" has no servable answer on that contract. Both are
 * recorded as members of the per-user-derivation class in A10/A11, with a never-cached per-user
 * endpoint as their eventual exit (§8 O-4). They aggregate nothing the backend also answers: the
 * window's own {@code bestRating} is untouched and still describes the whole roster.
 *
 * <p><b>The floor is deliberately not applied to the pool</b> — the design's own reason is that an
 * average of things that already passed a 4-star filter always reads 4-something — so the
 * histogram's leading count exceeds the sum of its bars whenever an unrated spot is in reach. The
 * tooltip names that remainder rather than leaving the arithmetic open (A10).
 *
 * <h2>Topics are named in full, and filtered by exactly one rule</h2>
 *
 * <p>Every topic on a night is named on its card — the design's point is that a night carrying
 * three of them is the most interesting night of the week, so hiding two behind a {@code +2} had
 * it backwards. The only client judgement is the scope intersection in {@code windowFirstTopics.js}
 * (A8), which filters like the lens rather than re-deriving a served judgement, and which is
 * <b>exempt by type</b> for the whole-sky kinds — aurora and NLC serve populated {@code regions}
 * lists that mean Bortle coverage and where-it-is-clear, so an unexempted intersection would delete
 * aurora from every away plan while every naive test passed.
 *
 * <h2>Canvases are decorative; the card's own hidden sentence is the answer</h2>
 *
 * <p>Each card's accessible name is ONE visually-hidden sentence, and every visible string on it —
 * canvas included — is {@code aria-hidden}. That is not an {@code aria-label} in disguise: the
 * sentence is real text assembled from the same values the visible words are, in the same render,
 * so the two cannot drift, and WCAG 2.5.3 holds because it contains the visible time, the visible
 * verdict word, the visible best-reach words and the visible pick words verbatim.
 *
 * <p><b>It counts what is actually rendered</b> (plan §3 rule 15). When the card face grew, the
 * sentence grew with it: the pool count the histogram draws, the best-reach claim, and every topic
 * name. The histogram's per-band breakdown stays in its {@code title} alone — a five-clause
 * distribution inside a button name would make six cards unscannable, and the ranked list the card
 * opens carries every spot with its rating. The star glyph and the sun word's glyph forebear are
 * not spoken as glyphs: an icon is not a word, so 2.5.3 does not ask for them and the sentence
 * spells them out.
 *
 * <p>Relying on name-from-contents instead does not survive a browser — see the note at the render
 * site.
 *
 * <h2>An away window is not a button, and an unscored one is marked</h2>
 *
 * <p>An away cell has no row to open — the pipeline skips evaluation on a travel day — and §6 bans
 * a control with no visible effect, so it is a {@code <div>} (plan §3 rule 14). It keeps its cell,
 * because removing it would silently renumber the shape of the week, and it keeps its sun time,
 * which is almanac and true whether or not a forecast ran. It draws none of the card's derived rows
 * — there is no pool behind them.
 *
 * <p>An unscored window takes {@code drawGeo}'s whole-plate hatch (and no per-place layer), and the question is answered by
 * {@code card.bestRating} rather than by the point set. That distinction cost a production defect:
 * an empty point set is a fact about the JOIN behind the picture, while {@code bestRating} is the
 * payload's own "is anything in this window rated" — on 2026-08-19 the two disagreed for three of
 * the windows and a hatched plate reading "not scored" sat directly above a card reading
 * {@code best spot 5 stars}. One predicate, read by the plate, the per-place layer and the hidden
 * sentence. The footer no longer carries a conditional note for it: its standing swatches (hatch =
 * {@code not rated yet}, plain = {@code no places}) name the ground for every window.
 *
 * <h2>Movement is the change line's alone</h2>
 *
 * <p>P6's per-card delta chip is <b>deleted here</b> (deletion ledger, M1). The design's note is
 * that it earned nothing: a magnitude on a 55px tile with no room to name the region it belonged to
 * left the reader with a number attributable to nothing, while the change line under the footer
 * names the two biggest movers, their regions and the age of the run. That line is unchanged, and
 * its vocabulary is still {@code movement.js}' "moved at" family — never "since", for the reason
 * its own comment records.
 *
 * @param {object}   props
 * @param {Array}    props.cards      descriptors from {@code buildHeatStripCards}, chronological
 * @param {Map}      props.pointSets  window key to kernel points, from {@code buildHeatPointSets}
 * @param {?Map}     [props.stoodSets] window key to weather-stood points, from the provider's
 *                                    {@code heatStoodSets} — the "stood down" hatch (big-seas plan F4)
 * @param {?Map}     [props.unratedSets] window key to unrated points, from
 *                                    {@code buildUnratedPointSets} — the "not rated yet" hatch
 * @param {Array}    props.spots      the whole heat catalogue, for framing and the beyond line
 * @param {?Map}     [props.reachById] per-user reach, keyed by location id — framing only
 * @param {?Map}     [props.fieldReachById] the effective reach map (the one {@code card.pool} was gated
 *                                    with) — the field's within/beyond split only, never framing
 * @param {Array}    [props.hotTopics] the served {@code briefing.hotTopics}, for the scope filter
 *                                    and (at M2) the science notes. Absent simply means no topic is
 *                                    scope-filtered — see {@code windowFirstTopics.js}
 * @param {?{date: string, eventType: string}} [props.bestWindow] the week's best window (`weekBestOf`), which wears the ring
 * @param {?Map<string, number>} [props.highlightKeys] Ask PhotoCast's selected pick, as the window key
 *                                    its card carries mapped to the pick's rank (F5, plan §2.8 — a Map
 *                                    and not a Set because the rank is drawn on the card). Empty or
 *                                    absent highlights nothing, and so does a key whose card is not a
 *                                    control (an away cell) or is not among the rendered windows. The
 *                                    highlight never opens a window.
 * @param {string}   props.todayStr   today's ISO date in Europe/London, for the horizon fallback,
 *                                    the today column and the elapsed-morning cell
 * @param {?string}  [props.runAge]   the last forecast run's age, already formatted by the shell
 *                                    from {@code briefing.generatedAt}; only the change line prints it
 *                                    (the bare age moved to the This week `?` panel)
 * @param {?object}  [props.light]    today's light at HOME ({@code {sunrise}}), for the gone note's time
 * @param {Function} [props.onOpenWindow] `(key)` — a card press: opens the Map with that window selected
 * @param {?object}  [props.origin]   the away origin, or null for home — framing and scope
 * @param {Function} [props.onSearchRegion] opens search pre-filled with a region name
 * @param {Array}    [props.comingUpEntries] the served almanac entries, for a topic pill's jump
 * @param {Function} [props.onLaneEntryIds] `(Set<string>)` — the almanac entries the lanes drawn here carry the jump
 *                                    of, and the watched entries a lane here shows; Further ahead leaves them out so
 *                                    nothing shows twice (one-screen-plan.md D5, screen-spec.md D2). Called when the
 *                                    set changes
 * @param {Set<string>} [props.quietOpen] the quiet days (ISO dates) the reader has opened this session; a quiet day not in
 *                                    it is folded to one line (screen-spec.md D5). The shell owns it, so it survives a remount
 * @param {Function} [props.onQuietToggle] `(date)` — a quiet day's fold button was pressed
 * @param {Function} [props.onOpenWatched] `({window, focus, from})` — a watched date's lane was pressed: opens the map
 *                                    view on its window and best place. Absent: a watched lane is plain text
 * @param {boolean}  [props.picksLocked] true for a reader without best bets (LITE): the key row carries one
 *                                    Pro upsell door. The picks themselves are already absent from {@code cards}
 *                                    (the context nulls them), so nothing here hides a chip.
 * @param {?object}  [props.homeCoords] {@code {lat, lon}}, or null with no postcode saved — the
 *                                    thumbnail's home marker (field-geography plan §2). Never
 *                                    drawn under an away origin, even when set.
 */
export default function WindowFirstHeatStrip(props) {
  // The props with their defaults applied (utils/heatStripProps.js): only an `undefined` prop takes its default.
  const {
    cards, pointSets, unratedSets, stoodSets, spots, reachById, fieldReachById, hotTopics, todayStr, runAge, onOpenWindow,
    origin, onSearchRegion, homeCoords, highlightKeys, bestWindow,
    picksLocked, groundSets, picks,
    comingUpEntries, renderedEntryIds, openableKeys, forecastDates,
    onLaneEntryIds, onShowOnMap, onOpenLaneOnMap, onOpenWatched,
    quietOpen, onQuietToggle, light,
  } = withStripDefaults(props);
  // Your places (F4): the Glance best-spot line marks a place the reader bookmarked itself, and says so. A mark only.
  const favourites = useFavourites();
  // Met Office weather warnings (weather-warnings-plan.md W3): the polled served list the cards are matched against.
  const servedWarnings = useWarnings();
  // A body the server SHAPED by the reader's sub-region picks (S5b-1): `picks` is handed in only then. Never the
  // role.
  const shaped = picks != null;
  // Everything the strip derives from its props (hooks/useHeatStripModel.js), ahead of the first effect so every effect
  // reads the values it always did.
  const {
    framed, scopeNames, beyond, fitTo, frameAspect, movers, matrix, anySky, watched, decoratedLanes,
    lanesDrawn, cardWarnings, warningLanes, quietDates, laneEntryKey, derived, unscored, stoodInFrame, plateHatched,
    unratedFor,
  } = useHeatStripModel({
    cards, spots, reachById, origin, todayStr, hotTopics, comingUpEntries, renderedEntryIds, openableKeys,
    forecastDates, onShowOnMap, onOpenLaneOnMap, onOpenWatched, favourites, servedWarnings, shaped, groundSets,
    stoodSets, unratedSets,
  });
  // Where a date about to be watched will live, for the toast: its day's lane when its plan has a window in the strip.
  const { registerWatchHome } = favourites;
  useEffect(() => registerWatchHome?.((key) => {
    if (!lanesDrawn) return null;
    const [lane] = buildWatchedLanes({
      dates: [{ key }], entries: comingUpEntries, windows: cards, hotTopics, todayStr,
    });
    if (!lane || !matrix.days.some((day) => day.date === lane.date)) return null;
    const dow = lane.plan?.dow ?? cards.find((card) => card.date === lane.date)?.dow;
    return dow ? { dow } : null;
  }), [registerWatchHome, lanesDrawn, comingUpEntries, cards, hotTopics, todayStr, matrix]);
  const {
    tapWatched, tapTopic, tapWarning, laneRoute,
  } = laneActions({ onOpenWatched, onShowOnMap, onOpenLaneOnMap });
  const firstMatrixDate = matrix.days[0]?.date ?? null;
  /** The source line for the whole lane grid (desktop), or for one day's cell (phone: the stale line on day one only). */
  const footerFor = (dayDate) => warningFooterFor(servedWarnings, warningLanes, firstMatrixDate, dayDate);
  // Quiet days (screen-spec.md D5): the fold's ids hang off one prefix.
  const foldBase = useId();
  useEffect(() => {
    onLaneEntryIds?.(new Set(laneEntryKey === '' ? [] : laneEntryKey.split('\n')));
    // A strip that goes (a viewport flip, the Plan pane unmounting) leaves no lanes behind.
    return () => onLaneEntryIds?.(new Set());
  }, [laneEntryKey, onLaneEntryIds]);
  // The thumbnails' painting, their per-card frames and the label placement pass (hooks/useHeatThumbFrames.js).
  const {
    frames, labelPlacements, registerLabelNode, paint, measureKey,
  } = useHeatThumbFrames({
    cards, pointSets, stoodSets, fieldReachById, plateHatched, unratedFor, fitTo, todayStr, frameAspect,
    framed, scopeNames, origin, homeCoords, shaped, groundSets, matrix, quietDates, quietOpen,
  });

  const {
    attachFrame, canvasRef, geoFailed, repaintNow,
  } = useHeatCanvas({
    enabled: cards.some((card) => !card.away),
    // The first PLACED card's well is the GATE's measured box — see `paint` for why it is no longer
    // the width every canvas is drawn at.
    measureKey,
    aspect: frameAspect,
    minPx: MIN_THUMB_PX,
    paint,
  });

  // The row-rails restructure (matrix-axis plan §6, D3): one structure for a tablet/desktop reader
  // (day tiles + two rails, both sticky), the phone's own single day-major grid for the other. The
  // same 639px query the phone CSS block already keys on, so the JS branch and the CSS flip
  // together — see `useIsMobile`'s own doc.
  const isMobile = useIsMobile();

  /**
   * `.wf-dhrow`'s own rendered height, published as `--wf-dh-h` for the two rails' sticky `top`
   * calc (matrix-axis plan D11(b)) — the day-tile row sits ABOVE both rails, so each rail has to
   * know how tall it is to pin directly beneath it.
   *
   * <p>A STATE-carrying callback ref, not a plain {@code useRef}: the node exists only in the
   * desktop branch and arrives and leaves on every viewport flip, and a plain ref plus an effect
   * with an empty dependency array would run once against whatever was mounted at that moment and
   * never again — the exact defect `plan-matrix-plan.md`'s M3 already recorded against a
   * conditionally-mounted sentinel. Depending on the NODE itself is what makes the effect re-run on
   * arrival and on departure.
   */
  const [dhrowNode, setDhrowNode] = useState(null);

  useEffect(() => {
    if (!dhrowNode || typeof ResizeObserver === 'undefined') return undefined;
    // The property lands on the SECTION, the common ancestor of the tile row and both rails' sticky
    // `top` calcs — the same reasoning `useLensReserve` already applies to `--wf-lens-h`.
    const section = dhrowNode.closest('.wf-hstrip-block');
    if (!section) return undefined;
    // Synchronous measure on attach (the `useLensReserve` shape) — the observer covers everything
    // after. A resize/RO write while the pane is `hidden` (a background tab) is inert and simply
    // self-corrects on return; that is not the forbidden zero FALLBACK, which is a literal baked
    // into the stylesheet rather than a real, if stale, measurement.
    const write = () => {
      section.style.setProperty('--wf-dh-h', `${Math.round(dhrowNode.getBoundingClientRect().height)}px`);
    };
    write();
    const observer = new ResizeObserver(write);
    observer.observe(dhrowNode);
    return () => {
      observer.disconnect();
      section.style.removeProperty('--wf-dh-h');
    };
  }, [dhrowNode]);

  /**
   * Forces a repaint on the branch flip itself, rather than depending on the resize/RO events that
   * ordinarily accompany a viewport crossing (the risk §2 already names, and its own sanctioned
   * fix — "bumping the observer nonce on branch change" — rather than a rewrite of the hook).
   *
   * <p>{@code useHeatCanvas}'s paint effect re-runs only on ITS OWN nonces (a resize/RO observation,
   * or the vendored coastline resolving) — neither of which {@code isMobile} toggling is guaranteed
   * to produce. An ordinary drag across 639px keeps firing further resize events after the branch
   * swaps, which self-correct it; but a single, discrete jump (a window-manager snap, the last
   * settled resize of a gesture landing exactly at the boundary) can leave the freshly-mounted
   * canvases of the NEW branch blank — {@code attachFrame} re-seeds `lastSizeRef` to the new
   * container's current box on attach, so even that container's first `ResizeObserver` callback
   * reads as "unchanged" and skips the repaint it would otherwise deliver.
   *
   * <p>Skipped on the FIRST commit: the hook's own mount effect already paints the initial branch,
   * and calling {@code repaintNow} again immediately would be the doubled first paint this file's
   * other guards (`alreadyLoaded`, the seeded `lastSizeRef`) exist to avoid.
   */
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    repaintNow();
  }, [isMobile, repaintNow]);

  // Opening a fold (or a day ceasing to be quiet) gives its hidden cards a layout box for the first time: repaint them,
  // since the hook's own repaint triggers compare only the frame's width. Not on the first commit (the mount paints).
  const quietKey = [...quietDates].sort((a, b) => a.localeCompare(b)).join('|');
  const quietPaintedRef = useRef(false);
  useLayoutEffect(() => {
    if (!quietPaintedRef.current) {
      quietPaintedRef.current = true;
      return;
    }
    repaintNow();
  }, [quietOpen, quietKey, repaintNow]);

  // Focus never drops to the body (plan 1): if the element the reader had focus on has gone, or sits inside a body that
  // is now hidden, it moves to its day's fold button; if that has vanished (the day stopped being quiet), to the day's
  // first card.
  const lastFocusRef = useRef(null);
  useLayoutEffect(() => {
    const last = lastFocusRef.current;
    if (!last) return;
    const gone = !last.el.isConnected;
    if (!gone && !last.el.closest('[hidden]')) return;
    const root = stripRef.current;
    const date = last.date;
    const target = root?.querySelector(`[data-testid="wf-quiet-fold"][data-date="${date}"]`)
      ?? root?.querySelector(`[data-testid="wf-heat-card"][data-date="${date}"] .wf-hc-hit`);
    if (target) {
      target.focus({ preventScroll: true });
      lastFocusRef.current = { el: target, date };
    }
  }, [quietOpen, quietKey]);

  /**
   * Ask PhotoCast's highlight, scrolled into view when it ARRIVES or MOVES (F5, plan §2.8) — never on
   * an unrelated re-render, which is why the effect keys on the highlight's own signature and not on
   * the cards. {@code block: 'nearest'} moves the page only as far as the card needs (the lens bar's
   * {@code scroll-margin-top} is what keeps it from landing under the sticky bar), and a reader who
   * asked the system for less motion gets none. {@code scrollIntoView} is guarded because jsdom has no
   * layout and no such method.
   */
  const stripRef = useRef(null);
  const highlightSignature = highlightKeys && highlightKeys.size > 0
    ? [...highlightKeys].map(([key, rank]) => `${key}#${rank}`).join('|')
    : '';
  useEffect(() => {
    if (!highlightSignature) return;
    const node = stripRef.current?.querySelector('[data-ask-highlight="true"]');
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({
        block: 'nearest', inline: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    }
  }, [highlightSignature]);

  // Nothing to index. The matrix is a picture of the field, so with no catalogue joined — a scores
  // fetch that failed, a session with no roster — it withdraws entirely rather than drawing six
  // empty coastlines under a header claiming to summarise them. The window rows are untouched.
  if (cards.length === 0 || spots.length === 0) return null;

  /**
   * The per-render values {@link heatCardView} reads — plain data and read-only lookups, no refs and no setters.
   * Built once per render, after the early return, and shared by every card.
   */
  const cardCtx = {
    unscored,
    highlightKeys,
    bestWindow,
    derived,
    stoodInFrame,
    shaped,
    groundSets,
    unratedSets,
    cardWarnings,
    isStarred: (locationId) => favourites.status === 'ready' && favourites.isPlaceStarred(locationId),
  };

  /**
   * One card, as a cell of the matrix.
   *
   * <p>A local closure rather than a component: it reads the canvas ref factory, the label placement pass's results
   * and the open handler off this render, and hoisting it would mean threading every one of them through a prop list
   * for an element with exactly one call site. It is a thin orchestrator: {@link heatCardView} derives everything the
   * card says (Ask rank, not-scored words, the accessible name, the class list), the parts under
   * `heatstrip/` draw the self-contained blocks, and what stays here is the cell's own element, its handlers and its
   * canvas well.
   *
   * @param {object} card   the thumbnail descriptor
   * @param {number} column the grid column, 1-based
   * @param {number} row    the grid row — {@code MATRIX_ROW.sunrise} or {@code .sunset}
   * @param {boolean} solo  whether this card's day holds only one window
   */
  const renderCard = (card, column, row, solo) => {
    const view = heatCardView(card, cardCtx, solo);
    const {
      askRank, notScored, accessibleName, nameId, className,
    } = view;
    // The thumbnail overlay's geometry for this card, and its placement once measured. `measured`
    // is false on the very first render after a paint — before the layout effect has had a chance
    // to run — which is exactly when the candidates below must render off-screen for measurement
    // rather than at a stale or absent position.
    const geoFrame = frames.get(card.key) ?? null;
    const placement = labelPlacements.get(card.key);
    const measured = Boolean(placement && placement.frame === geoFrame);
    const place = { '--c': column, '--r': row };
    // ⚠️ No canvas for an AWAY card, in either layout: it has no ratings to paint, and a canvas merely hidden
    // would still be in the measuring pass (a hidden one measures 0).
    // The well carries the frame's aspect (the same number the painter is given) so the canvas has its final height
    // before the coastline arrives and nothing below moves when it paints (`.wf-hc-cv canvas` in index.css).
    const well = !geoFailed && !card.away && (
      <span data-testid="wf-heat-well" className="wf-hc-cv" style={{ '--wf-thumb-aspect': frameAspect }}>
        <canvas
          aria-hidden="true"
          data-testid="wf-heat-canvas"
          ref={canvasRef(card.key)}
        />
        <HeatThumbLabels
          cardKey={card.key}
          geoFrame={geoFrame}
          placement={placement}
          measured={measured}
          registerLabelNode={registerLabelNode}
        />
      </span>
    );
    const body = <HeatCardBody card={card} view={view} anySky={anySky} well={well} />;
    // An away window has no row to open — see the class comment. It keeps its cell and its sun
    // time and simply is not a control.
    return card.away ? (
      <div
        key={card.key}
        data-testid="wf-heat-card"
        data-date={card.date}
        data-away="true"
        className={`${className} wf-hc-away`}
        style={place}
      >
        {body}
      </div>
    ) : (
      // ⚠️ A `div` holding a stretched button, not a `<button>` holding the visible spans (WCAG 2.5.3, axe
      // `label-content-name-mismatch`, a11y-heat-card-plan.md). axe counts an `aria-hidden` child as visible
      // text and joins the siblings with no separator, then wants that run INSIDE the name; the card's visible
      // text (sun word, time, verdict, region labels, the Spread numbers, the pick legend) is in no sentence a
      // person would want read aloud. The rule only applies to a control that HAS visible text, so the control
      // is now a transparent button whose only content is the sentence, and the visible card is its sibling
      // text. A reader hears exactly what they did.
      //
      // The pointer and the keyboard take different routes, on purpose (plan A1). `.wf-hc-hit` is
      // `pointer-events: none`, so a pointer lands on the CARD: its `title` tooltips, the pick legend's overhang
      // and `cursor: pointer` all stay as they were. The keyboard and assistive tech activate the focused
      // button, whose `click` bubbles up to this `onClick` (once, because no pointer ever targets the button).
      // A pointer click focuses the button first: a `div` takes no focus, and without it `activeElement` would
      // be `<body>` when the window sheet opens, so focus restore and Back would return there.
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- the keyboard and AT path is the inner `.wf-hc-hit` button; the div's click only serves the pointer
      <div
        key={card.key}
        data-testid="wf-heat-card"
        data-date={card.date}
        data-control="true"
        // The same attribute name the region band's swatch uses for the same state, so the two
        // unscored marks on the Plan screen are one convention rather than two. It drives no
        // colour here: the mark is the canvas hatch, and dimming the verdict word instead would
        // put "Poor" — measured to AA in `index.css`, and the one word a reader most needs at a
        // glance — back under the floor that measurement set.
        data-unscored={notScored ? 'true' : undefined}
        // Ask PhotoCast's selected pick (F5): a highlight only, it never opens a window.
        data-ask-highlight={askRank !== null ? 'true' : undefined}
        className={className}
        style={place}
        onClick={(event) => {
          event.currentTarget.querySelector('.wf-hc-hit')?.focus({ preventScroll: true });
          onOpenWindow?.(card.key);
        }}
      >
        {/* ⚠️ A plain button: since G2a a card opens the Map tab with its window selected (no dialog, no
            disclosure), so neither `aria-haspopup` nor `aria-expanded` applies; its name opens with
            "Open <window> on the map".

            `aria-labelledby` at the visually-hidden sentence, rather than leaving
            name-from-contents to find it. Both routes end at the same string, but this one is
            explicit: every accessible-name implementation honours an IDREF, whereas
            name-from-contents has to walk into a clipped 1px box — and a tree dump of the running
            app showed these buttons with NO computed name while every sibling control that uses an
            IDREF or a label was named. Still not an `aria-label`: the label is real text in the
            document, built from the same values the visible words are, so it cannot drift and WCAG
            2.5.3's label-in-name holds by construction.

            ⚠️ FIRST in the card, and the position is load-bearing. It is an absolutely positioned box over the
            whole card, and one placed AFTER the canvas well paints above it, which makes the engine promote it
            to its own compositing layer over the canvas: measured in Chromium, that alone shifted the heat
            field's pixels by one level on ~40,000 of them. First, it paints below the positioned canvas well
            and the pick legend (tree order within the z-index: auto layer) and above only the unpositioned
            text, so nothing is promoted and the card renders pixel-for-pixel as it did. The focus ring it
            draws sits outside the card and is hidden behind the legend where they cross, as the card's own
            ring always was. */}
        <button
          type="button"
          className="wf-hc-hit"
          data-testid="wf-heat-card-button"
          aria-labelledby={nameId}
        >
          <span id={nameId} className="sr-only">{accessibleName}</span>
        </button>
        {body}
      </div>
    );
  };

  // The goings of a lane's presses and the lanes' shared props: one list, spread into both lane grids.
  const laneProps = {
    lanes: decoratedLanes,
    onTap: tapTopic,
    canTap: laneRoute,
    warningLanes,
    onWarningTap: tapWarning,
    watchedLanes: watched.added,
    onWatchedTap: tapWatched,
  };
  const goneAt = goneSunrise(origin, light);
  /** One slot of a day: its card, or the hole the matrix explains. */
  const renderSlot = (day, column, slot) => {
    const am = slot === 'am';
    const row = am ? MATRIX_ROW.sunrise : MATRIX_ROW.sunset;
    const card = am ? day.am : day.pm;
    return card
      ? renderCard(card, column, row, day.solo)
      : (
        <HeatEmptyCell
          key={`${day.date}:${slot}`}
          copy={am ? day.amEmpty : day.pmEmpty}
          column={column}
          row={row}
          goneSunrise={goneAt}
        />
      );
  };
  /** A day's cell in one of the desktop's two card rows. */
  const renderDeskCell = (day, index, slot) => (
    <HeatQuietCell
      key={`${day.date}:${slot}:cell`}
      day={day}
      column={index + 1}
      slot={slot}
      foldBase={foldBase}
      quietDates={quietDates}
      quietOpen={quietOpen}
      onToggle={onQuietToggle}
    >
      {renderSlot(day, index + 1, slot)}
    </HeatQuietCell>
  );
  /** A day on the phone's day-major grid: its header (or fold) and its body. */
  const renderPhoneDay = (day, index) => {
    const column = index + 1;
    // The body wrapper is drawn for EVERY day, `hidden` only while a quiet day is folded, so its cards never
    // re-parent or remount when the day's quiet state changes. A quiet day's fold replaces the day header.
    const quiet = quietDates.has(day.date);
    return (
      <React.Fragment key={day.date}>
        {quiet ? (
          <HeatQuietFold
            key={`${day.date}:fold`}
            day={day}
            controls={quietBodyId(foldBase, day.date)}
            open={quietOpen.has(day.date)}
            topics={topicLaneCount(day.date, decoratedLanes)}
            onToggle={onQuietToggle}
          />
        ) : <HeatDayHeader key={day.date} day={day} column={column} />}
        <div
          id={quietBodyId(foldBase, day.date)}
          className="wf-day-body"
          data-date={day.date}
          data-testid={quiet ? 'wf-quiet-body' : undefined}
          hidden={isFoldedQuiet(day.date, quietDates, quietOpen)}
        >
          {/* That day's lanes flow straight after its own day's header, spanning the row (the phone grid
              has no sticky header to protect, so this is the cleanest place; they are NEVER inside
              the day header, which the sticky, measured desktop `.wf-dhrow` shares). */}
          <WindowGlanceLanes
            key={`${day.date}:lanes`}
            {...laneProps}
            date={day.date}
            warningFooter={footerFor(day.date)}
          />
          {renderSlot(day, column, 'am')}
          {renderSlot(day, column, 'pm')}
        </div>
      </React.Fragment>
    );
  };

  // A plain `<section>`, deliberately without an `aria-label`: a NAMED section becomes a `region`
  // landmark, and this would be the arm's only one — a landmark inside a tabpanel whose name
  // matches no visible text, announced ahead of buttons that each name themselves. The grouping
  // the matrix needs is visual, and the buttons carry the words.
  return (
    <section
      ref={stripRef}
      data-testid="wf-heat-strip"
      className="wf-hstrip-block"
      onFocus={(event) => {
        const el = event.target;
        lastFocusRef.current = { el, date: el.closest?.('[data-date]')?.dataset.date ?? null };
      }}
      onBlur={(event) => {
        // Focus that went to a real element OUTSIDE the strip is not ours to bring back; a null target is ambiguous
        // (the focused element was removed), so it is kept.
        const next = event.relatedTarget;
        if (next && !event.currentTarget.contains(next)) lastFocusRef.current = null;
      }}
    >
      {/* ⚠️ Two structures from one matrix, never both mounted at once (matrix-axis plan D3). A
          desktop reader gets sticky day tiles plus two row-scoped rails, which needs `.wf-dhrow` and
          `.wf-hrow` to contain rail + cards together — a rail can only pin over its own row's cards
          if its containing block wraps both, and a single grid confines a sticky item to its own row
          track. A phone reader keeps today's exact single-grid, day-major markup unchanged, because
          rendering both and hiding one would double the heat-field canvases and burn a hidden one's
          measurement retry budget at `clientWidth` 0. */}
      {isMobile ? (
        <div
          ref={attachFrame}
          data-testid="wf-heat-grid"
          className="wf-hstrip"
          style={{ '--dc': matrix.columns }}
        >
          {matrix.days.map(renderPhoneDay)}
        </div>
      ) : (
        <div
          ref={attachFrame}
          data-testid="wf-heat-grid"
          className="wf-hstrip wf-hstrip-rows"
          style={{ '--dc': matrix.columns }}
        >
          <div ref={setDhrowNode} data-testid="wf-heat-dhrow" className="wf-dhrow">
            {matrix.days.map((day, index) => <HeatDayHeader key={day.date} day={day} column={index + 1} />)}
          </div>
          {/* A NON-sticky grid between the pinned date chips and the cards: inside `.wf-dhrow` the lanes would
              pin a taller band over the cards (see `.wf-lanes`). One track per matrix column, away ones included. */}
          <WindowGlanceLanes {...laneProps} warningFooter={footerFor(null)} />
          <HeatCardsRow am>
            {matrix.days.map((day, index) => renderDeskCell(day, index, 'am'))}
          </HeatCardsRow>
          <HeatCardsRow am={false}>
            {matrix.days.map((day, index) => renderDeskCell(day, index, 'pm'))}
          </HeatCardsRow>
        </div>
      )}

      <HeatStripFoot picksLocked={picksLocked} picks={picks} />
      <HeatStripChange movers={movers} runAge={runAge} />
      <HeatStripBeyond beyond={beyond} onSearchRegion={onSearchRegion} />
    </section>
  );
}

WindowFirstHeatStrip.propTypes = {
  /** The served almanac entries, for a topic pill's jump into Coming up. */
  comingUpEntries: PropTypes.array,
  /** Ids of the entries Coming up lists under its All filter; a pill never jumps to any other. */
  renderedEntryIds: PropTypes.oneOfType([
    PropTypes.instanceOf(Set), PropTypes.arrayOf(PropTypes.string),
  ]),
  /** The `date:TYPE` keys of the windows the Plan matrix has a card for — the only windows a pill can open. */
  openableKeys: PropTypes.instanceOf(Set),
  /** The dates the reader holds a colour forecast for; null is "not known", an array (even empty) is known. */
  forecastDates: PropTypes.arrayOf(PropTypes.string),
  /** `(Set<string>)` — the entries the drawn lanes carry the jump of; see the prop's doc above. */
  onLaneEntryIds: PropTypes.func,
  /** `({window, focus, from})` — a watched date's lane: opens the map view on its window and best place. */
  onOpenWatched: PropTypes.func,
  /** The quiet days (ISO dates) the reader has opened; a quiet day not in it is folded. */
  quietOpen: PropTypes.instanceOf(Set),
  /** `(date)` — a quiet day's fold button was pressed. */
  onQuietToggle: PropTypes.func,
  /** `({kind:'event', date, eventType, topicType})` — the Map door of a weather pill. Absent: no Map door. */
  onShowOnMap: PropTypes.func,
  /** `(windowKey, topicType)` — opens the Map on that window, with the topic selected when one is named. */
  onOpenLaneOnMap: PropTypes.func,
  /**
   * Today's light at the reader's HOME (the shell's own `light` prop), read only for the gone note's sunrise time.
   * Undefined/null while unanswered or with no home saved.
   */
  light: PropTypes.shape({ sunrise: PropTypes.string }),
  /** True for a reader without best bets: draws the key row's one Pro door. */
  picksLocked: PropTypes.bool,
  cards: PropTypes.arrayOf(PropTypes.shape({
    key: PropTypes.string.isRequired,
    date: PropTypes.string.isRequired,
    targetType: PropTypes.string,
    dow: PropTypes.string,
    sunrise: PropTypes.bool,
    label: PropTypes.string,
    time: PropTypes.string,
    verdict: PropTypes.string,
    verdictLabel: PropTypes.string,
    bestRating: PropTypes.number,
    /** The served pick's kind — `best`, `also`, or null. Never re-derived here (plan §3 rule 1). */
    pickKind: PropTypes.oneOf(['best', 'also']),
    away: PropTypes.bool,
    confidence: PropTypes.string,
    movement: PropTypes.shape({
      regionName: PropTypes.string,
      delta: PropTypes.number,
    }),
    /** The reach-gated, pre-floor spot pool the spread and the best-reach line are measured over. */
    pool: PropTypes.array,
    /** True when the neighbour guard skipped an outlier and nothing clears the named floor. */
    bestReachWithheld: PropTypes.bool,
    /** That pool's best non-outlier spot, or null when nothing in it is rated — see {@link bestReachLine}. */
    bestReach: PropTypes.shape({
      locationName: PropTypes.string,
      regionName: PropTypes.string,
      rating: PropTypes.number,
      driveMinutes: PropTypes.number,
      solarEventTime: PropTypes.string,
      /** The preference-axis match, read by {@link bestReachLine} — `=== true` for a match. */
      tideAligned: PropTypes.bool,
      tideGood: PropTypes.bool,
      /** The served state at the light this window — the glyph's own letter reads this on a
       * match (tide-window-plan.md §4 #21). */
      tideState: PropTypes.oneOf(['HIGH', 'MID', 'LOW']),
    }),
    /** The window's badges BEFORE row promotion — the matrix names every topic on the night. */
    badges: PropTypes.array,
    /** The window's leading region, for the thumbnail's brightened area name. Null when unrated. */
    hotRegionName: PropTypes.string,
    /** The served mean of the window's top region (the Order control's key). Not printed directly. */
    topMeanRating: PropTypes.number,
    /**
     * The mean the card may print beside its verdict word: `topMeanRating` only when the top region
     * is verdict-eligible, else null. Read by the face, the spoken sentence and the H2 "beyond the
     * tier" line, all of which claim a RATING stands behind the word.
     */
    verdictMean: PropTypes.number,
    blankedReason: PropTypes.oneOf(['STOOD_DOWN', 'FOG', 'NOT_ATTEMPTED', 'CHANGEABLE', 'FAILED']),
    /** The served sky behind a weather stand-down, which the Best row's rest line reads. */
    blankedSky: PropTypes.string,
    /**
     * Present only while the card wears the tier's headline (reach-scoped-card-plan R2): the tier the word, mean,
     * confidence and pick are about. Printed as {@link verdictScopeText} under the verdict row and voiced in the
     * sentence.
     */
    verdictScope: PropTypes.shape({ tierMinutes: PropTypes.number }),
    /** With `verdictScope`: the served region-wide word, which H2's "beyond the tier" title names. */
    regionVerdict: PropTypes.string,
    /** With `verdictScope`: the served region-wide printable mean; non-null exactly when H2 may fire. */
    regionVerdictMean: PropTypes.number,
    /** The active reach tier's threshold in minutes; null under "Any" (H2). */
    reachLimitMinutes: PropTypes.number,
    reachUnroutableRemoved: PropTypes.number,
    reachFarRemoved: PropTypes.number,
    reachTotal: PropTypes.number,
    reachOriginName: PropTypes.string,
    /** Whether a drive time exists for the tier to have gated on (H2 requires it). */
    reachMeasured: PropTypes.bool,
    /** Present (true) only on a body the server shaped by the reader's sub-regions (S5b-1): the pool holds their places only. */
    picksScoped: PropTypes.bool,
    /** With `picksScoped`: whether an empty pool may say so (a pick in scope, and no rated wood dropped). */
    emptyPicksRow: PropTypes.bool,
    /** The places of the window outside the reader's sub-regions; only on a shaped body's card. */
    outsideCount: PropTypes.number,
  })).isRequired,
  /**
   * Each window's two grounds on a body shaped by the reader's sub-regions (S5b-1), keyed by window key: the places
   * outside the picks, every other place, the allowed places nobody has rated, and whether any is rated
   * ({@code pickScope.buildGroundSets}). Absent or empty for every other reader.
   */
  groundSets: PropTypes.instanceOf(Map),
  /**
   * Present ONLY for a body the server shaped by the reader's sub-regions: {@code allowed} the places the picks
   * cover (the served {@code allowedLocationIds}), {@code total} the roster. Null (every Pro, Admin and flag-off
   * reader) draws exactly what it always did.
   */
  picks: PropTypes.shape({
    allowed: PropTypes.number.isRequired,
    total: PropTypes.number.isRequired,
  }),
  pointSets: PropTypes.instanceOf(Map),
  unratedSets: PropTypes.instanceOf(Map),
  stoodSets: PropTypes.instanceOf(Map),
  spots: PropTypes.array.isRequired,
  reachById: PropTypes.instanceOf(Map),
  /** The effective reach map, for the field's reach split only. Absent means no split. */
  fieldReachById: PropTypes.instanceOf(Map),
  /** The served hot topics, for the scope filter. Absent means nothing is scope-filtered. */
  hotTopics: PropTypes.array,
  bestWindow: PropTypes.shape({ date: PropTypes.string, eventType: PropTypes.string }),
  highlightKeys: PropTypes.instanceOf(Map),
  todayStr: PropTypes.string,
  runAge: PropTypes.string,
  onOpenWindow: PropTypes.func,
  /**
   * The away origin ({@code {name, baseName}}), or null for home. Framing only — it never reaches
   * the kernel's point set.
   */
  origin: PropTypes.shape({
    name: PropTypes.string.isRequired,
    baseName: PropTypes.string.isRequired,
  }),
  /** Opens search pre-filled with a region name. Omit and the beyond line renders without its link. */
  onSearchRegion: PropTypes.func,
  /**
   * The user's saved geocode, or null with no postcode saved — never a constant (field-geography
   * plan §2.1). Drawn only when {@code origin} is also null.
   */
  homeCoords: PropTypes.shape({
    lat: PropTypes.number,
    lon: PropTypes.number,
  }),
};
