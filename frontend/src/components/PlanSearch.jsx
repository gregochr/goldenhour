import React, {
  useCallback, useEffect, useRef, useState, useSyncExternalStore,
} from 'react';
import PropTypes from 'prop-types';
import Modal from './shared/Modal.jsx';
import SearchFoot from './search/SearchFoot.jsx';
import SearchResults from './search/SearchResults.jsx';
import { useSearchCursor } from '../hooks/useSearchCursor.js';
import { useSearchGroups } from '../hooks/useSearchGroups.js';
import { PHONE_QUERY } from '../utils/phoneLayout.js';

/** The tick line counts as scrolled out of view once its bottom edge is above this line (CSS px from the viewport top). */
const OFF_SCREEN_BELOW = 8;

/** Where the panel sits when the tick line is out of view: just inside the top edge of the viewport. */
const OFF_SCREEN_TOP = 8;

/**
 * The tick line's box in viewport coordinates, kept fresh — or null when it cannot be measured.
 *
 * <h2>Why the panel is placed rather than centred</h2>
 *
 * <p>The design replaces the masthead's tick line with the search field and hangs the dropdown off
 * the masthead's bottom edge. A14 kept this inside the shared {@code Modal} (which already solves
 * focus, Escape and scroll) and asked for the anchored LOOK — so the panel is positioned exactly
 * over the tick line and covers it. Every {@code Modal} is Tailwind's {@code z-50} and the masthead
 * is 45, so covering is what the stacking order already does; nothing has to be hidden underneath,
 * which is what keeps this to a position rather than a second piece of state in the shell. (That 45
 * is a stacking context rather than a stick since the anchoring fix — the masthead no longer pins,
 * but it still has to clamp the admin health panel's {@code z-index: 9999}. See `index.css`'s
 * `.wf-mast`.)
 *
 * <p>Measured through {@code useSyncExternalStore} rather than into state from an effect: the
 * viewport is an external store, and reading it during render is what makes the panel's first paint
 * the anchored one. Measured rather than derived from a published height: what is wanted is the tick
 * line's top in viewport coordinates, which differs from the masthead's height by the page's own
 * scroll offset and by the band's padding. Re-read on scroll and resize because a page scrolled
 * behind an open dialog carries the tick line with it and a panel that did not follow would float
 * over the matrix. ⚠️ It carries it the WHOLE way now, off the top of the viewport included: this
 * doc used to say the sticky masthead's edge moved "exactly once, from its resting position to the
 * top of the viewport", which was never true — that stick was trapped in a containing block ~46px
 * taller than the band (`index.css`'s `.wf-mast`), and the rule has since gone. Nothing locks page
 * scroll behind an open {@code Modal}, so an open panel can still be scrolled out of view; that is
 * a pre-existing edge this correction records rather than introduces.
 *
 * <p><b>Null is the honest answer and it has a real caller.</b> jsdom measures every box as zero,
 * and so does a first paint before layout; a zero-width panel is not a dropdown. The component
 * falls back to the centred box the dialog shipped as, which is also what a build with no tick line
 * on screen should get.
 *
 * @returns {?{top: number, left: number, width: number}} the box, or null
 */
function useTickLineBox() {
  // The last box handed out. `useSyncExternalStore` compares snapshots with `Object.is`, so a fresh
  // object per read would loop forever; this returns the SAME object until a number actually moves.
  const cache = useRef(null);

  const subscribe = useCallback((notify) => {
    window.addEventListener('resize', notify);
    // `capture`, because the page's own scroller may not be `window` — a scroll event from a nested
    // container bubbles to the document in the capture phase whatever its target.
    window.addEventListener('scroll', notify, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', notify);
      window.removeEventListener('scroll', notify, { capture: true });
    };
  }, []);

  const getSnapshot = useCallback(() => {
    // ⚠️ The CLASS, not the testid. A `data-testid` is a test contract; making it the only coupling
    // between this dialog and the row it anchors to means a rename in a later sweep leaves the box
    // working, centred, with nothing failing — `null` is a legitimate return here, so the degrade
    // path would swallow the breakage. The anchor is the masthead's one row (Fell F5c: the tick line is gone): the
    // phone's `.wf-mast-row` or the wide `.wf-mast-wide`, always present whatever the postcode or origin state.
    const phone = typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches;
    const node = (phone ? document.querySelector('.wf-mast-row') : null) ?? document.querySelector('.wf-mast-wide');
    const rect = node?.getBoundingClientRect?.();
    if (!rect || rect.width <= 0) { cache.current = null; return null; }
    // The masthead is not sticky, so a reader scrolled far down (Further ahead is the bottom of the screen) has it
    // above the viewport, and a panel that followed it would open off-screen. Out of view, the panel sits at the top
    // of the viewport instead, over whatever is there (the Modal covers the sticky bars too).
    const outOfView = rect.bottom < OFF_SCREEN_BELOW;
    const next = {
      top: outOfView ? OFF_SCREEN_TOP : Math.round(rect.top), left: Math.round(rect.left), width: Math.round(rect.width),
    };
    const prev = cache.current;
    if (prev && prev.top === next.top && prev.left === next.left && prev.width === next.width) {
      return prev;
    }
    cache.current = next;
    return next;
  }, []);

  // A store rather than an effect, and not only to satisfy a lint rule: the snapshot is read during
  // render, so the panel's FIRST paint is already anchored. Measuring in an effect would show it
  // centred for one frame and then jump, which is the flash this whole placement exists to avoid.
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}

/**
 * The panel's placement over the masthead row, or none, which leaves it centred.
 *
 * @param {?{top: number, left: number, width: number}} anchor the measured row
 * @returns {(object|undefined)} the inline style
 */
function panelStyle(anchor) {
  if (!anchor) return undefined;
  return {
    top: `${anchor.top}px`,
    left: `${anchor.left}px`,
    width: `${anchor.width}px`,
    // From the panel's own top rather than a viewport fraction: the anchor moves with page
    // scroll (the masthead does not pin — see this file's header), and a `calc` in the
    // stylesheet could not see where it landed.
    // ⚠️ ONE arithmetic term, summed here rather than left as `- ${top}px - 16px`: jsdom's
    // CSS serializer re-orders a two-subtraction calc into `- 16px + 96px`, which is a
    // different number — so a multi-term form is untestable in this suite and only looks
    // fine. 16 is `Modal`'s own overlay padding (`p-4`), kept off the bottom edge.
    // `--safe-b` rather than a second numeric term: a `var()` cannot be folded, so the
    // serializer re-ordering this comment warns about does not reach it. Without it
    // the panel may run to 16px above the PHYSICAL bottom edge, which
    // `viewport-fit=cover` has just moved into the home-indicator zone.
    maxHeight: `calc(100dvh - ${anchor.top + 16}px - var(--safe-b))`,
  };
}

/**
 * One box over four kinds of thing — windows, regions to plan from, areas, and locations (plan §4.8, F2).
 *
 * <h2>A dialog, and the same one on both viewports</h2>
 *
 * <p>{@code Modal} already moves focus in and hands it back, and opts into Escape per caller —
 * this one opts in, because the box holds nothing a reader would lose. The design's phone variant
 * is a bottom sheet; this ships the dialog at both widths and lets the stylesheet pin it to the
 * top of the viewport on a phone, because the one thing a search box must do on a touch device is
 * stay above the keyboard, and a bottom sheet is precisely where the keyboard appears.
 *
 * <h2>Keyboard</h2>
 *
 * <p>{@code ↑↓} move, {@code enter} opens, {@code esc} closes — the design's own three. The cursor
 * runs over one flat list across group boundaries and skips rows that cannot be chosen (a region
 * with no base town, or the one you are already planning from), so it can never rest on a row that
 * does nothing. The listbox pattern is spelled out on the input rather than implied: the box owns
 * {@code role="combobox"}, {@code aria-expanded}, {@code aria-controls} and
 * {@code aria-activedescendant}, so the active row is announced without focus ever leaving the
 * field — which is what lets typing and moving happen in the same gesture.
 *
 * <h2>What is deliberately absent</h2>
 *
 * <p>No "Recent locations" resting group (§9.11): no recency store exists and none is planned, so
 * the resting list is windows only — every row of which is already on screen behind the dialog,
 * making the list a shortcut rather than a catalogue. Regions are absent at rest on the design's
 * own reasoning (the map is the region picker) and match the moment they are typed. And a region
 * with no base is <b>shown and disabled</b> with the reason on it, rather than hidden: hiding it
 * would make the search look broken for a region the reader can see on the map.
 *
 * @param {object}   props
 * @param {Array}    props.windows      heat strip descriptors, the resting list
 * @param {Array}    props.regions      region records from {@code GET /api/regions}
 * @param {Array}    props.locations    heat spots
 * @param {*}        [props.originId]   the current origin's region id
 * @param {string}   [props.initialQuery] the box's opening text — the beyond line pre-fills it
 * @param {Function} props.onClose      dismisses the dialog
 * @param {Function} props.onPickWindow opens a window's card, by key
 * @param {Function} props.onPickRegion moves the origin to a region record
 * @param {?Array}   [props.areas]     the area directory, fetched lazily when Find opens (absent until it lands)
 * @param {?Map}     [props.areaOutlook] the reader's outlook by area id, for each area row's figure
 * @param {Function} [props.onPickArea] an area was chosen: the shell opens its sheet, or the Map flies to it
 * @param {Function} [props.onPickLocation] a location result was chosen; the shell opens the map on
 *        that place's card. The component itself is agnostic — it hands back the spot. With no handler (there is no
 *        map to open) location rows are not listed.
 * @param {?Map}     [props.reachById] the reach map the page plans from, for a location's drive
 * @param {?object}  [props.scoreIndex] id-first ratings, for a location's best window
 * @param {?Array}   [props.scopeRegionNames] the plan's regions, for the "outside" clause
 * @param {?object}  [props.origin]    the origin descriptor, for that clause's wording
 * @param {boolean}  [props.stacked]   the guide's dialog is over this one (G2): inert, no
 *        {@code aria-modal}, and Escape withheld, as {@code Modal}'s stacked protocol requires
 * @param {'screen'|'map'} [props.context] where Find is open (one-screen-plan.md D13): on the screen, or in the map
 *        view; only the map words its rows differently — see {@code buildSearchGroups}
 */
export default function PlanSearch({
  windows, regions, locations, originId = null, initialQuery = '',
  onClose, onPickWindow, onPickRegion, onPickLocation, onPickArea,
  areas = null, areaOutlook = null,
  reachById = null, scoreIndex = null, scopeRegionNames = null, origin = null, stacked = false,
  context = 'screen',
}) {
  // Seeded once. The caller keys this component on the seed, so a new seed mounts a fresh box
  // rather than overwriting what the reader has since typed into an open one.
  const [query, setQuery] = useState(initialQuery);
  const inputRef = useRef(null);

  const { groups, rows } = useSearchGroups(query, {
    windows, regions, locations, originId, reachById, scoreIndex, scopeRegionNames, origin, context, areas,
    areaOutlook,
    // With no `onPickLocation` there is no map to open a place on.
    placeless: typeof onPickLocation !== 'function',
  });

  const choose = (row) => {
    if (!row || row.disabled) return;
    if (row.kind === 'window') onPickWindow?.(row.windowKey);
    else if (row.kind === 'region') onPickRegion?.(row.region);
    else if (row.kind === 'area') onPickArea?.(row.area);
    else if (row.kind === 'location') onPickLocation?.(row.spot);
    onClose();
  };

  const { selected, setSelected, onKeyDown, activeId } = useSearchCursor(query, rows, choose);

  // `Modal` puts focus on the dialog root; the field is where a reader has to be to type. Deferred
  // to an effect rather than `autoFocus` so it runs after the root's own focus call.
  useEffect(() => { inputRef.current?.focus?.(); }, []);

  const anchor = useTickLineBox();

  return (
    <Modal label="Search days, regions, areas and places" onClose={onClose} bare closeOnEscape={!stacked} stacked={stacked}
      data-testid="plan-search">
      <div
        className={`wf-search-panel${anchor ? ' wf-search-anchored' : ''}`}
        data-testid="plan-search-panel"
        role="presentation"
        data-anchored={anchor ? 'true' : 'false'}
        // Inline because these are three measurements, not three design values — the stylesheet
        // owns everything about the panel except WHERE the tick line it replaces happens to be.
        // `absolute` inside `Modal`'s `fixed inset-0` overlay, so the numbers are viewport
        // coordinates either way and the flex centring above is simply not consulted.
        // The three controls the panel covers are taken out of the tab order by the shell while
        // this is open — see `MastheadToday`'s `searchOpen`. Reported here because the covering
        // is this component's doing.
        style={panelStyle(anchor)}
      >
        <div className="wf-search-field">
          <span aria-hidden="true" className="wf-search-glyph">⌕</span>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-controls="plan-search-list"
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            aria-label="Search days, regions, areas and places"
            data-testid="plan-search-input"
            className="wf-search-input"
            placeholder="Search a day, a region, an area or a place…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
          />
        </div>

        <SearchResults groups={groups} rows={rows} selected={selected} onHover={setSelected} onChoose={choose} />

        <SearchFoot query={query} count={rows.length} />
      </div>
    </Modal>
  );
}

PlanSearch.propTypes = {
  windows: PropTypes.arrayOf(PropTypes.object),
  regions: PropTypes.arrayOf(PropTypes.object),
  locations: PropTypes.arrayOf(PropTypes.object),
  originId: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  initialQuery: PropTypes.string,
  stacked: PropTypes.bool,
  context: PropTypes.oneOf(['screen', 'map']),
  onClose: PropTypes.func.isRequired,
  onPickWindow: PropTypes.func,
  onPickRegion: PropTypes.func,
  onPickLocation: PropTypes.func,
  onPickArea: PropTypes.func,
  areas: PropTypes.arrayOf(PropTypes.object),
  areaOutlook: PropTypes.instanceOf(Map),
  reachById: PropTypes.instanceOf(Map),
  scoreIndex: PropTypes.shape({ byId: PropTypes.instanceOf(Map), byName: PropTypes.instanceOf(Map) }),
  scopeRegionNames: PropTypes.arrayOf(PropTypes.string),
  origin: PropTypes.shape({ name: PropTypes.string }),
};
