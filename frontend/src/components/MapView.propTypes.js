import PropTypes from 'prop-types';

/**
 * PropTypes of `MapView` (`MapView.jsx`): what each prop is. Declarations only; the defaults are in
 * `map/mapViewDefaults.js`.
 *
 * <p>With none of the Ask PhotoCast props (`ask*`, `onSelectAskPick`, `onAskContext`;
 * docs/engineering/ask-photocast-plan.md §2.7, F3 and F4) passed, the map draws exactly what it drew before they
 * existed. `panelShown` is the third of the phone's three.
 */
export const mapViewPropTypes = {
  locations: PropTypes.arrayOf(
    PropTypes.shape({
      name: PropTypes.string.isRequired,
      lat: PropTypes.number.isRequired,
      lon: PropTypes.number.isRequired,
      forecastsByDate: PropTypes.instanceOf(Map).isRequired,
      locationType: PropTypes.arrayOf(PropTypes.string),
    })
  ).isRequired,
  date: PropTypes.string,
  /** How many times something has chosen `date` (`useMapDateDomain`); with none, every move of it is a choice. */
  dateChoice: PropTypes.number,
  /**
   * Asks the parent to move the selected date. Used to land on the aurora night when aurora mode
   * is entered, and — since map-tab-v2-plan.md §3 P6 — by the window control whenever a picked EV
   * row's date is in {@code forecastDates}; the parent stays the owner of the date and may ignore
   * one not on the strip.
   */
  /**
   * Asks the parent to adopt a date: {@code (date, { isNight }) => void}.
   *
   * <p>⚠️ <b>The second argument is the selection's PROVENANCE and is not optional in practice.</b>
   * `App` clamps a past date away unless the selection NAMED A NIGHT, and it cannot infer that from
   * the value — in the small hours the night in progress and a stale solar pick are the same
   * string. The row writers and the aurora auto-jump (`hooks/useMapWindow.js`) and `MapView`'s High-water
   * expiry pass it. `leaveStaleWindow` does not, which is harmless: it only names a solar date of today or later. Any
   * call that can name another date must pass it. Omitting it then is silent: the date is simply refused and the map
   * stays where it was.
   */
  onSelectDate: PropTypes.func,
  /**
   * Every date `GET /api/forecast` returned (`WindowFirstMapPane`'s `dates`/App's `allDates`) —
   * the map's own full browsable domain, wider than the briefing's rendered horizon. Feeds two
   * things (map-tab-v2-plan.md §3 P6): `utils/mapEvents.js`'s D-13 beyond-briefing solar rows, and
   * the EV-ownership rule deciding whether a picked row's date may be forwarded via
   * `onSelectDate` at all.
   */
  forecastDates: PropTypes.arrayOf(PropTypes.string),
  /**
   * Every (date, targetType) with at least one forecast row and `date <= today`, as
   * `WindowFirstMapPane` builds them from `forecastsByDate` — `{date, targetType,
   * earliestEventTime}`, the earliest `solarEventTime` among the rows (UTC-naive). The input that
   * lets `utils/mapEvents.js` offer a window the briefing has withdrawn as a PAST row
   * (outcome-rating-plan.md §2 #2).
   */
  pastSolarWindows: PropTypes.arrayOf(PropTypes.shape({
    date: PropTypes.string.isRequired,
    targetType: PropTypes.oneOf(['SUNRISE', 'SUNSET']).isRequired,
    earliestEventTime: PropTypes.string,
  })),
  autoEventType: PropTypes.string,
  briefingScores: PropTypes.instanceOf(Map),
  seasonalFeatures: PropTypes.arrayOf(PropTypes.string),
  /**
   * Bumped by a caller whose map lives in a container that can change size while the map is not
   * looking — currently the Map pane, whose panel is `display: none` between visits.
   */
  resizeNonce: PropTypes.number,
  /**
   * Whether this map is on screen for the reader — false while the Map pane's panel is hidden
   * between visits (the pane reads it off its ResizeObserver's zero box), while the document is
   * hidden (a background browser tab), while the window is not focused (another app in front) — the
   * pane's `useSyncExternalStore` on `visibilitychange`, `focus` and `blur` — or while a dialog
   * foreign to the pane is open over it (a sheet, settings), read the same way
   * against the pane's own wrapper via `utils/mapForeignModal.js`'s `foreignModalOver`. Gates the
   * status region (`components/map/MapStatusAndDoors.jsx`), so a failure while the reader is elsewhere — including behind a
   * dialog they are looking at instead — is announced when they come back rather than to nobody.
   */
  paneVisible: PropTypes.bool,
  /**
   * The heat field's opt-in. Default `null`: with none there is no field and no toolbar
   * (`MapViewHeat.test.jsx` pins the default-off).
   */
  heat: PropTypes.shape({
    enabled: PropTypes.bool,
    hasHome: PropTypes.bool,
    /** The briefing body was shaped by the reader's sub-region picks (`Array.isArray(allowedLocationIds)`). */
    shaped: PropTypes.bool,
    /** The count of places the picks cover (the served `allowedLocationIds` length); null unshaped. */
    allowedCount: PropTypes.number,
    spots: PropTypes.array,
    areaSpots: PropTypes.array,
    pointsByKey: PropTypes.instanceOf(Map),
    windowStates: PropTypes.instanceOf(Map),
    tideByWindow: PropTypes.instanceOf(Map),
    windows: PropTypes.arrayOf(PropTypes.shape({
      key: PropTypes.string,
      date: PropTypes.string,
      targetType: PropTypes.string,
      label: PropTypes.string,
      time: PropTypes.string,
      /**
       * The window's served best rating — null means nothing in it is rated. For a `past` entry
       * it is the pane's client max over the PAINTED points (`mapEvents.pastWindowBest`).
       */
      bestRating: PropTypes.number,
      conf: PropTypes.number,
      /** map-tab-v2-plan.md §3 P6 — the resolved confidence tier `utils/mapEvents.js` reads. */
      confidenceTier: PropTypes.oneOf(['high', 'medium', 'low']),
      /** The window's served topic badges — the window control's dropdown reads these directly. */
      badges: PropTypes.array,
      /**
       * ⚠️ The three the map-landing increment added, and this shape was three behind its producer
       * until L7's completeness sweep — the same shape as the `isSolar` argument L5 passed to a
       * function that did not destructure it, which survived a whole phase.
       *
       * <p>`away` is whether the window is a TRAVEL day (L4); `pickKind` is the forecast's own
       * Best bet / Also good (L1); `pickRegion` is the region that pick NAMES (L6), carried WITH
       * the kind so a medallion whose subject is a region can test it — see `MapRegionPanel`.
       */
      away: PropTypes.bool,
      pickKind: PropTypes.oneOf(['best', 'also']),
      pickRegion: PropTypes.string,
      /**
       * outcome-rating-plan.md §2 #3 (O3c): the pane lists a PAST window here so the field can
       * paint it. `true` means the briefing does NOT serve it — `buildMapEvents`,
       * `solarRowPredicate` and `activeWindowPast` all ignore such an entry as a served window.
       */
      past: PropTypes.bool,
    })),
    areaBounds: PropTypes.arrayOf(PropTypes.arrayOf(PropTypes.number)),
    catalogueBounds: PropTypes.arrayOf(PropTypes.arrayOf(PropTypes.number)),
    /**
     * Drive minutes keyed by location id, measured from wherever the caller is planning from.
     * Present, it REPLACES the per-user home times outright — see `useMapReach`. Absent, this
     * component behaves exactly as it did before the field existed.
     */
    driveOverrideById: PropTypes.instanceOf(Map),
    /** What to call the framed area. Defaults to "My area"; an away origin names its base town. */
    areaLabel: PropTypes.string,
    /**
     * Region names beyond the {@code GLANCE_MINUTES} threshold, home-origin only (map-tab-v2-plan.md
     * §3 P7) — the counts footer's "Beyond {@code N}h: …" second line. `[]` when there is nothing
     * beyond, or when planning from an away origin (a single-region scope has nothing to be
     * "beyond").
     */
    beyondRegionNames: PropTypes.arrayOf(PropTypes.string),
  }),
  /**
   * `{ lat, lon }` of the user's saved home postcode, null when none is saved, or `undefined` while
   * that is not known — which draws the same nothing but must not reach `CentreOnHomeControl` as
   * null, whose prompt to set a postcode is a claim an unanswered read is no evidence for (hence no
   * default here). The RAW value — `MapView` derives its own origin-gated `homeGeo` from this for
   * the drawn home geography (D1); this prop itself is untouched by origin, and
   * `CentreOnHomeControl` deliberately keeps reading it directly (see its own O-D5 doc note).
   */
  homeCoords: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number }),
  /**
   * `{id, name, baseName}` of the origin in force, or null at home (D1, plan-to-map-doors-plan.md
   * §3). The pane passes the shared `WindowFirstBriefingContext`'s live value. Gates the HOME marker, the reach rings,
   * their labels and the legend's rings toggle onto home-only via the derived `homeGeo`; the ⌂
   * control stays present and reads raw `homeCoords` regardless (O-D5).
   */
  origin: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    name: PropTypes.string,
    baseName: PropTypes.string,
  }),
  /** Opens the settings dialog on the postcode field. */
  onOpenSettings: PropTypes.func,
  /**
   * The caller's persisted Map tab tide mode (map-mobile-sheet-plan.md M4, M5) — threaded here from `App.jsx`'s
   * `useReaderSettings` through `WindowFirstMapPane`, one hook instance. Feeds the Auto/Always/Off rule of
   * `tideCuesOn` and the Layers section's segment.
   */
  mapTideMode: PropTypes.oneOf(['auto', 'always', 'off']),
  /**
   * The serialised save action for `mapTideMode`, on the same route: the Layers segment's press handler calls it
   * (`handleTideModePress`). Never a second `useReaderSettings` call.
   */
  saveTideMode: PropTypes.func,
  /**
   * From `utils/locationSheet.buildScoreIndex` over `WindowFirstBriefingContext`'s `scoreRows` —
   * the selection callout's reason prose and "every window" strip (map-tab-v2-plan.md §3 P9).
   */
  scoreIndex: PropTypes.object,
  /**
   * The BRIEFING slot index (`utils/locationSheet.buildSlotIndex`, over the SAME `briefing.days` the
   * pane's other indexes read) — `MapCallout` reads only its served `displayVerdict`, as the fallback
   * behind `scoreIndex`'s for a slot the scores endpoint has no row for (unrated-verdict-plan.md U2,
   * Codex review of #1140, round 2). Unlike `scoreIndex` it needs no `scoresKnown` gate of its own:
   * it arrives with the briefing, and the callout still waits on `ratingKnown` before printing.
   */
  slotIndex: PropTypes.object,
  /** Whether the ratings response `scoreIndex` is built from has actually landed — an unfetched
   * response is not evidence that nothing was rated (the same rule `scoresLoaded` states everywhere
   * else it is read). It speaks for the SOLAR windows alone; a night's equivalent is derived in the
   * component (`ratingKnown`), because this flag says nothing about an astro or aurora request. */
  scoresKnown: PropTypes.bool,
  /** From `utils/mapCallout.buildRegionGlossIndex` — the callout's reason-prose fallback. */
  regionGlossIndex: PropTypes.object,
  /**
   * From `utils/regionsJump.buildRegionBestIndex` — the Regions jump list's per-window "best score"
   * join (map-tab-v2-plan.md §3 P11), the served `BriefingRegion.bestRating` keyed by
   * `date|targetType|regionName`.
   */
  regionBestIndex: PropTypes.instanceOf(Map),
  /**
   * The window verdict's per-region source (map-landing-plan.md §3 L1) — `date|targetType|
   * regionName` to that region's served record, from `utils/mapVerdict.buildRegionVerdictIndex`.
   */
  regionVerdictIndex: PropTypes.instanceOf(Map),
  /**
   * `date|targetType` to the window's served `shapedLeadRegion`, from
   * `utils/mapVerdict.buildShapedLeadIndex` — read only for a shaped body (sub-regions S5a).
   */
  shapedLeadIndex: PropTypes.instanceOf(Map),
  /**
   * From `utils/locationSheet.buildTideAlignmentIndex` (bundle rev 2's tide-chip tweak) — whether
   * this window's water lands on the light per location, read through `lookupForWindow` exactly
   * like `scoreIndex` — never `tideAligned`, a different question (see that function's doc).
   */
  tideAlignmentIndex: PropTypes.object,
  /**
   * From `utils/locationSheet.buildEclipseIndex` (L4) — a location's own lunar eclipse sight per
   * window, read through `lookupForWindow` exactly like `tideAlignmentIndex`: the callout's per-location eclipse line
   * (L7, `docs/engineering/lunar-eclipse-plan.md` §3 L7).
   */
  eclipseIndex: PropTypes.object,
  /**
   * The served {@code briefing.bigSeas}: one summary per qualifying day, absent when none does
   * (big-seas plan F1). Read by {@code BigSeasLine} and the week menu's big-seas wave via {@code buildMapEvents}.
   */
  bigSeas: PropTypes.arrayOf(PropTypes.object),
  /** The served nights ({@code useNights}): the Night sequence. Loading until something answers. */
  nights: PropTypes.shape({
    status: PropTypes.oneOf(['loading', 'ready', 'failed']),
    data: PropTypes.shape({ nights: PropTypes.arrayOf(PropTypes.object), currentNightEndsAt: PropTypes.string }),
    stamp: PropTypes.string,
    retry: PropTypes.func,
  }),
  /** The reader's night interests (Contract 3); null reads as events on, dark sky off. */
  interests: PropTypes.shape({ nightSkyEvents: PropTypes.bool, darkSkyNights: PropTypes.bool }),
  /**
   * The served {@code briefing.hotTopics}: what the topic chips and rings are made of
   * (hot-topics-by-day-plan M1). Absent when none is served.
   */
  hotTopics: PropTypes.arrayOf(PropTypes.object),
  /**
   * The per-user HOME reach map (`{driveMinutes, distanceMiles}`). Originally read ONLY for the
   * callout's straight-line miles fact; since D1 (plan-to-map-doors-plan.md) also the tab's home
   * source for `driveMinutesFor`'s minutes (see its doc in `hooks/useMapReach.js`), the Regions jump list and
   * `mapReachMeasured`.
   *
   * <p>Deliberately separate from `heat.driveOverrideById` (the AWAY origin's drive minutes): an away origin's map has
   * no `distanceMiles` at all (`utils/planOrigin.js`'s own rule — those miles are measured from home, and printing
   * them under an away drive would put two journeys on one line), so this prop is never consulted for MINUTES once
   * `driveOverride` is set. It stays the miles source regardless, since `driveOverride` never carries miles either.
   */
  reachById: PropTypes.instanceOf(Map),
   /**
   * A STRUCTURED landing payload (D2, `plan-to-map-doors-plan.md` §3 D2 task 1) — forwarded by
   * `WindowFirstMapPane` whenever `handoff` names a `source`. Applied by ONE nonce-keyed effect. Two sources ride it:
   *
   * <ul>
   *   <li>`{source: 'plan', eventType, date, region, minRating, limitMinutes, locationName, nonce}`
   *       — a DOOR onto the map view. Applies the lens, the scope and the camera; a named-spot or subject lens it
   *       applies is stated by the lens note above the map frame, which also lifts it.</li>
   *   <li>`{source: 'map', eventType, date, locationName, nonce}` — a door pressed while the map is
   *       already on screen (the aurora banner). Moves the window and the selection and
   *       nothing else: no lens, no scope, no camera reframe, no landing strip. ⚠️ It shares this
   *       channel deliberately — see the effect's own ⚠️ for the auto-selection race that made the
   *       hatch's per-field props the wrong home for it.</li>
   * </ul>
   */
  planHandoff: PropTypes.shape({
    source: PropTypes.string,
    eventType: PropTypes.string,
    date: PropTypes.string,
    region: PropTypes.string,
    minRating: PropTypes.number,
    limitMinutes: PropTypes.number,
    locationName: PropTypes.string,
    /** `'home-and-place'` on a window door only: frame home and `locationName` together instead of flying to it. */
    frame: PropTypes.oneOf(['home-and-place']),
    // Overlay convergence C1 - each ABSENT unless the door asked; see the planHandoff effects.
    // (The payload: source, eventType, date, region, minRating, limitMinutes, locationName, night,
    // focusNames, focusPoints, filterAction, darkSky, title, caption, nonce.)
    /** A night to select ({kind, date}); applied once its row exists. */
    night: PropTypes.shape({
      date: PropTypes.string, layer: PropTypes.string, kind: PropTypes.oneOf(['aurora', 'astro']),
    }),
    /** A temporary, named spot-set lens (the breadcrumb says so; `clear` removes it). */
    focusNames: PropTypes.arrayOf(PropTypes.string),
    /** A warning's places picked out on arrival (the warning lens, weather-warnings-plan.md section 16.6): ABSENT unless a warning door sent it. */
    warnFilter: PropTypes.shape({
      warningId: PropTypes.string.isRequired,
      regionId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    }),
    /** Pins to fit the camera to. */
    focusPoints: PropTypes.arrayOf(PropTypes.arrayOf(PropTypes.number)),
    /** A hot-topic type to select once its chip is on the landed window (a Coming up weather chip's door). */
    topicType: PropTypes.string,
    /** The subject filter and dark-sky toggle the door switches on (promoted from the legacy props). */
    filterAction: PropTypes.string,
    darkSky: PropTypes.bool,
    /** The breadcrumb's headline, printed `title · caption`. */
    title: PropTypes.string,
    caption: PropTypes.string,
    nonce: PropTypes.number,
  }),
  /**
   * A place or region picked in Find on this tab (find-and-favourites-plan.md F1), applied once per `nonce`
   * while the pane is on screen — see the effect beside the `askWindow` one. Its own channel, not `planHandoff`.
   */
  findPick: PropTypes.shape({
    kind: PropTypes.oneOf(['location', 'region', 'area']).isRequired,
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    /** An area pick's member location ids, resolved to the lens's names against the map's own roster. */
    ids: PropTypes.arrayOf(PropTypes.number),
    name: PropTypes.string.isRequired,
    nonce: PropTypes.number.isRequired,
  }),
  /** Whether Find is open: the map closes its menus while it is (they are not dialogs). */
  findOpen: PropTypes.bool,
  /** The Plan's window cards by {@code windowKey}: the source of the Best bet reason and the List (G1). */
  windowCardsByKey: PropTypes.instanceOf(Map),
  /** The reader's base light (home, or the away origin's) and whether it is loading; null on the standalone map. */
  baseLight: PropTypes.shape({ light: PropTypes.object, pending: PropTypes.bool }),
  /** The shell's List door; withheld, the Map draws no List control. */
  onOpenList: PropTypes.func,
  /**
   * The answer's picks, each already joined to the briefing by `utils/askModel.buildPickCards`: {@code rating} and
   * {@code verdict} are the PICK'S window's, not the active one's. They become the numbered chips and pins, and dim
   * everything else while any is on the map.
   */
  askPicks: PropTypes.arrayOf(PropTypes.shape({
    rank: PropTypes.number.isRequired,
    locationId: PropTypes.number,
    name: PropTypes.string.isRequired,
    date: PropTypes.string,
    eventType: PropTypes.string,
    shortWindow: PropTypes.string,
    rating: PropTypes.number,
    verdict: PropTypes.string,
    label: PropTypes.string,
  })),
  /** The chosen pick card's rank. */
  askSelectedRank: PropTypes.number,
  /** The chip's way of choosing a pick. */
  onSelectAskPick: PropTypes.func,
  /**
   * The window a chosen pick names and, when {@code callout} is true (a pick chip on the phone), the place whose
   * callout to open once it is followed. Its own channel and effect, NOT {@code planHandoff}: that one applies the
   * Plan lens (rating floor, reach tier, scope) and is one slot a second writer would clobber. This one sets the
   * window and nothing else (no lens, scope, camera or breadcrumb).
   */
  askWindow: PropTypes.shape({
    date: PropTypes.string.isRequired,
    eventType: PropTypes.string.isRequired,
    nonce: PropTypes.number.isRequired,
    callout: PropTypes.bool,
    locationId: PropTypes.number,
  }),
  /** The answer on screen, so the camera fits ONCE per answer. */
  askAnswerId: PropTypes.number,
  /** Called with what a question asked from here carries (region in scope, window on the pill), when it changes. */
  onAskContext: PropTypes.func,
  /**
   * The peek sheet draws the Ask button: Ask is on, locked (a live door to the upsell), or unreachable and shown
   * disabled; never while rewound. False draws the sheet as it was before Ask.
   */
  askOffered: PropTypes.bool,
  /** The Map's tide curve and per-location tide match are Pro (tide-pro-gate-plan.md): true for LITE. */
  tideLocked: PropTypes.bool,
  driveLocked: PropTypes.bool,
  /**
   * The Plan bar's shared reach lens (`hooks/useReachLens.js`'s return value), handed down by the pane
   * (reach-scoped-card-plan R3): the Map's drive tier IS this one. Absent (a standalone mount), the Map keeps a
   * local tier pinned to Any.
   */
  reachLens: PropTypes.shape({
    tier: PropTypes.shape({ id: PropTypes.string, limitMinutes: PropTypes.number }),
    selectTier: PropTypes.func,
  }),
  /** The provider's reader-level "are this origin's drives measured" answer; absent, derived from the reach map. */
  reachMeasured: PropTypes.bool,
  /**
   * The active drive tier's served per-region verdicts (`mapVerdict.buildReachVerdictIndex` plus `tierMinutes`), or
   * null when the pill is not reach-scoped (Any, Lite, unmeasured, version mismatch, a shaped body).
   */
  reachScope: PropTypes.shape({
    tierMinutes: PropTypes.number.isRequired,
    index: PropTypes.instanceOf(Map).isRequired,
    windowKeys: PropTypes.instanceOf(Set).isRequired,
  }),
  /**
   * `AskContext.phase`. Whether an answer is SETTLED decides whether the sheet draws its buttons or the minimised
   * line (the resting height is 74 either way), and a map touch leaves an answer still being fetched alone.
   */
  askPhase: PropTypes.oneOf(['empty', 'busy', 'answer', 'plan', 'cant', 'error']),
  /**
   * The shell is showing this pane's tab. Going false closes the Ask section (closed with nothing settled, minimised
   * with an answer), which `closeShellLayers` cannot do: the pane is mounted but hidden between visits and
   * `openMapMenu` is the map's own state.
   */
  panelShown: PropTypes.bool,
  /**
   * The reader's own outcome ratings (`hooks/useOutcomeRatings.js`'s return value) — handed to the
   * callout's rating block (outcome-rating-plan.md §2 #5). Also feeds `spot.myRating` in the label spots: the reader's
   * record for a place, set only while the window on screen is past, drawn as the corner badge (O4b; a per-user join,
   * not a derivation). Null when none are offered (a rewind). One memoised object from the pane, so the memo'd `MapView`
   * re-renders when a rating, a save or a read changes it and not otherwise.
   */
  outcomeRatings: PropTypes.shape({
    loaded: PropTypes.bool,
    /** True after the newest read settled FAILED (the counts and badge go silent; the block stays usable). */
    readFailed: PropTypes.bool,
    covers: PropTypes.func,
    /** Whether the server was asked about a date (range-based for every role) — what a count/badge needs. */
    wasRead: PropTypes.func,
    mine: PropTypes.instanceOf(Map),
    saving: PropTypes.instanceOf(Set),
    saveError: PropTypes.instanceOf(Set),
    rate: PropTypes.func,
    clearSaveError: PropTypes.func,
  }),
  /**
   * The reader's rated-location count per PAST window, EV row id to count ({@code utils/
   * outcomeRatingJoin.ratedCountByWindow}, built in the pane; outcome-rating-plan.md §2 #6, O4b).
   * An id absent from it is UNKNOWN (not yet read, a failed read, a rewind) and prints nothing; 0
   * prints {@code Not rated}. Forwarded to the window control and the phone peek sheet.
   */
  ratedCounts: PropTypes.instanceOf(Map),
  /** One more stored past day can be fetched (outcome-rating-plan.md §2 #2); false under a rewind and at T-4. */
  canLoadOlder: PropTypes.bool,
  /** The day {@code canLoadOlder} would fetch, YYYY-MM-DD. */
  olderDayDate: PropTypes.string,
  /** The most recently loaded older day when it returned no rows, YYYY-MM-DD, else null. */
  emptyOlderDayDate: PropTypes.string,
  /**
   * The older day being fetched now, YYYY-MM-DD, or null. Puts the control in its loading state and, on its way back
   * to null, lands the selection on the new day (`hooks/useOlderDayLanding.js`).
   */
  olderDayLoading: PropTypes.string,
  /** {@code (date) => void}: fetches that older day (`useForecasts.loadOlderDay`). */
  onLoadOlderDay: PropTypes.func,
};
