import { clamp } from './heatGeometry.js';

/**
 * The PHONE card's placement maths (map-tab-v2-plan.md section 3 P9, `docs/design/map-tab-v2/map-tab-v2.js`'s
 * `calBand`/`anchorCal`), pure and DOM-free.
 *
 * <p>Moved out of `mapCallout.js` by the place-panel change (`docs/engineering/map-place-panel-plan.md`, K1):
 * on every width that is not the phone the place card is a docked panel (`MapPlacePanel`) and nothing here is
 * used. Only `MapCallout.jsx`, the phone's floating card, imports this module, so nothing shared carries code the
 * laptop does not run.
 */

/** The gap between the marker and the card, below the marker (bundle's own constant). */
export const CALLOUT_GAP = 22;

/** How close the card may sit to the frame's own edges, horizontally. */
export const CALLOUT_MARGIN = 8;

/** The band's own floor — never narrower than this (bundle: {@code Math.max(bot, top + 90)}). */
export const CALLOUT_MIN_BAND = 90;

/** How close the card's edges may sit to the top/bottom band boundary before flipping/clamping. */
const BAND_EDGE_PAD = 8;

/**
 * The vertical band the callout is free to occupy — the strip left clear by chrome bars, NOT the
 * whole map box (README §7's own {@code calBand}: clamping to the map box let the card land under a
 * phone's bottom bar). Only a bar spanning at least half the frame's width counts as a floor or
 * ceiling — a narrow chip beside the callout must never squeeze the band meant for actual bars like
 * the window control or the bottom sheet-rail.
 *
 * <h2>⚠️ A bar may opt OUT of the width test, and one does</h2>
 *
 * <p>The width rule is a proxy for "is this real chrome or an incidental box", and it gets the
 * counts footer wrong. <b>Measured on the running app at 375×633</b> (increment §1's own phone
 * check): the footer measured <b>184px — 48.9% of the frame</b>, just under the threshold, so it
 * was skipped, the band ran straight through it, and the callout painted over the counts line both
 * collapsed and expanded. The increment's check 1 and the bundle's check 4 both say the callout
 * never covers a control, and this is the control it covered.
 *
 * <p>⚠️ That 48.9% is a measurement of the string the footer printed at the time
 * ({@code "16 named · 16 rated of 18"}, since shortened to {@code "16 of 18 shown"} by the
 * plain-English copy pass, #748). The exact figure has therefore already moved — which is the
 * strongest argument for the opt-out over a lower threshold: a rule tuned to a percentage is a rule
 * that COPY can break, and this one cannot.
 *
 * <p>Lowering the threshold is the wrong fix — it would start counting Leaflet's own zoom+home
 * corner, which is small chrome in a corner the card rarely reaches and which SHOULD be skipped, and
 * the number would then be tuned against two opposing cases at once. So the footer opts out by name
 * instead ({@code always: true}, set at its one call site in `MapCallout`), which states the fact
 * the width test was standing in for: bottom-centred chrome the card must clear at any width. Every
 * other bar keeps the width rule unchanged.
 *
 * <h2>A bar with a real-but-degenerate rect never counts either</h2>
 *
 * <p>⚠️ The zero-size skip below reads {@code > 1}, not the more obvious {@code > 0} (tide-window-
 * plan.md §6 Q8, decided 2026-09-18): the counts footer's own {@code getBoundingClientRect()} used
 * to return a genuine {@code 0×0} while it was `display: none` on the phone with the tide strip
 * showing, which this skip already excluded. The Q8 fix replaced that `display: none` with a
 * visually-hidden `sr-only`-style clip (`position: absolute; width: 1px; height: 1px; overflow:
 * hidden`, kept in the accessibility tree on purpose) — so the footer's rect became a genuine,
 * non-zero {@code 1×1}, which would otherwise clear a bare {@code > 0} test and let a chip nobody
 * can see bind the callout's floor/ceiling (it already opts OUT of the width test via
 * {@code always: true}, below). {@code > 1} treats "1px or smaller in either dimension" as the same
 * kind of nothing a {@code 0×0} rect already was — real chrome is always many pixels in both
 * dimensions, so this only ever changes behaviour for a clipped, invisible element.
 *
 * @param {object} args
 * @param {number} args.frameWidth  the map container's width, px
 * @param {number} args.frameHeight the map container's height, px
 * @param {Array<{top: number, bottom: number, width: number, height: number, always: ?boolean}>}
 *        args.bars live chrome rects, already relative to the container's own top-left corner.
 *        {@code always} skips the width test for that bar alone
 * @param {?{left: number, right: number}} [args.cardSpan] the card's own horizontal span (container-
 *        relative): lets a bar flagged {@code overlapOnly} (with {@code left}/{@code right}) count even
 *        when narrower than half the frame, but only where the card would actually sit over it
 * @returns {{top: number, bot: number}} the band, in the same container-relative px space
 */
export function calloutBand({
  frameWidth, frameHeight, bars, cardSpan = null,
}) {
  let top = BAND_EDGE_PAD;
  let bot = frameHeight - BAND_EDGE_PAD;
  for (const bar of Array.isArray(bars) ? bars : []) {
    if (!bar || !(bar.width > 1) || !(bar.height > 1)) continue;
    if (!bar.always && bar.width < frameWidth * 0.5) {
      // A narrow bar flagged `overlapOnly` (the four-day topic strip, hot-topics-by-day M2) is a floor
      // exactly when the card's own horizontal span meets it: the width test would otherwise let a
      // 440px strip on a 1280px frame sit under a card that is placed right over it.
      const meets = bar.overlapOnly === true && cardSpan != null
        && Number.isFinite(bar.left) && Number.isFinite(bar.right)
        && bar.left < cardSpan.right && bar.right > cardSpan.left;
      if (!meets) continue;
    }
    if (bar.bottom < frameHeight * 0.5) {
      top = Math.max(top, bar.bottom + BAND_EDGE_PAD);
    } else {
      bot = Math.min(bot, bar.top - BAND_EDGE_PAD);
    }
  }
  return { top, bot: Math.max(bot, top + CALLOUT_MIN_BAND) };
}

/**
 * Where the card lands, recomputed every paint so the callout travels with its point through pan
 * and zoom (README §7). Prefers below the marker; flips above when it would overflow the band;
 * clamps horizontally to {@link CALLOUT_MARGIN}.
 *
 * <p>⚠️ It no longer places a tail: the card's 11px pointer was removed on 2026-09-05 at the
 * owner's request (map-tab-v2-plan.md §4.30), and the {@code tailLeft} this returned went with it —
 * a coordinate with no renderer is the write-only shape this codebase deletes on sight.
 *
 * <p>{@code below} is deliberately NOT treated the same way, though the tail span was its only
 * production reader and {@code MapCallout} now takes {@code left}/{@code top} alone. It is not a
 * derived coordinate for a deleted element: it is this function's own flip DECISION, which it makes
 * regardless in order to choose {@code top}, and returning it is what lets a test say "it flipped"
 * rather than compare two pixel values that can coincide. Kept as the readable expression of that
 * branch, not as a value anything paints.
 *
 * @param {object} args
 * @param {{x: number, y: number}} args.point   the marker's own container-relative pixel position
 * @param {number} args.cardWidth   the card's own measured width, px
 * @param {number} args.cardHeight  the card's own measured height, px
 * @param {number} args.frameWidth  the map container's width, px
 * @param {{top: number, bot: number}} args.band from {@link calloutBand}
 * @param {number} [args.gap]    vertical gap between the marker and the card
 * @param {number} [args.margin] horizontal clamp margin
 * @returns {{left: number, top: number, below: boolean}}
 */
export function anchorCallout({
  point, cardWidth, cardHeight, frameWidth, band, gap = CALLOUT_GAP, margin = CALLOUT_MARGIN,
}) {
  let below = point.y + gap + cardHeight <= band.bot;
  let top = below ? point.y + gap : point.y - gap - cardHeight;
  if (!below && top < band.top) {
    below = true;
    top = point.y + gap;
  }
  top = clamp(top, band.top, Math.max(band.top, band.bot - cardHeight));
  const left = clamp(point.x - cardWidth / 2, margin, Math.max(margin, frameWidth - cardWidth - margin));
  return { left, top, below };
}
