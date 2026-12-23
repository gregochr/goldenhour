import PropTypes from 'prop-types';

/** PropTypes of `WindowFirstShell` (`WindowFirstShell.jsx`): declarations only, no logic. */
export const shellPropTypes = {
  /**
   * The dates the reader holds a colour forecast for (`App`'s `allDates`), handed to the Coming up
   * tab so it can withhold a map door onto a date with nothing to draw. Null or absent means the
   * forecast is not known yet and nothing is withheld; an empty array is known-empty.
   */
  forecastDates: PropTypes.arrayOf(PropTypes.string),
  /**
   * The shell→App channel for the screen in force: {@code 'plan'} (the screen), {@code 'map'} (the map view is open) or
   * {@code 'operations'}, fired on mount and on every change, and {@code null} on unmount. `App` cannot otherwise learn
   * it (the view's state is shell-internal), and it needs it to lift the session notice over the map view, to inert
   * the page's own banners behind it and to tell the guide which page to follow.
   */
  onScreenChange: PropTypes.func,
  onOpenSettings: PropTypes.func.isRequired,
  /**
   * Whether `App`'s settings dialog is open. The shell does not render that dialog, so this is the
   * only way it can hear one has opened by a route that bypasses its own controls — the Map tab's
   * ⌂ — and take its own dialogs down in the same commit. See the `settingsWasOpen` edge.
   */
  settingsOpen: PropTypes.bool,
  onSignOut: PropTypes.func.isRequired,
  contentDisabled: PropTypes.bool,
  onEvaluationScoresChange: PropTypes.func,
  /** Lifts `briefing.seasonalFeatures` to App. Optional-called, so
      every existing test renders without it. */
  onSeasonalFeaturesChange: PropTypes.func,
  locations: PropTypes.array,
  /** The Map pane. Absent means no map view and no door onto one. */
  mapPane: PropTypes.node,
  /**
   * Registers a "close my dialogs" callback with `App` (called with the closer, and with null on
   * unmount) - the aurora banner sits outside the shell and must be able to take a Map-hosted
   * four-day sheet down before it changes the window under it.
   */
  registerCloseDialogs: PropTypes.func,
  /**
   * Hands the Map a Find pick that is not a window (find-and-favourites-plan.md F1): `{kind: 'location', id,
   * name}` or `{kind: 'region', name}`. Absent when there is no Map pane to receive it.
   */
  onFindOnMap: PropTypes.func,
  /** Told whether Find is open, so the Map pane can close its menus while it is. */
  onFindOpenChange: PropTypes.func,
  /** `App`'s map handoff (`mapTabHandoff`); the shell reads only its `nonce`, to order it against Ask's picks. */
  mapHandoff: PropTypes.shape({ nonce: PropTypes.number }),
  /** The Map tab callout's four-day-sheet handoff (map-tab-v2-plan.md §3 P9) — `App.jsx`'s
   * `openLocationSheet`, `openFullMapTab`'s shape in reverse. `inPlan` is the destination: true
   * moves to the Plan tab (the callout's `Open in Plan` button), false/absent leaves the reader on
   * whichever tab asked, with the sheet over it (the prose's `Four days here ›`). `date`/
   * `targetType` seed the sheet's open window — see `useLocationSheetHandoff`'s own note. */
  locationSheetHandoff: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    name: PropTypes.string,
    regionName: PropTypes.string,
    inPlan: PropTypes.bool,
    date: PropTypes.string,
    targetType: PropTypes.string,
    nonce: PropTypes.number,
  }),
  /**
   * The map doors' shared entry (doors D2, `plan-to-map-doors-plan.md` §3) — `useMapHandoffs`'
   * `openMapTabFromPlan`, called by the shell's own `openMap` (which closes the layers first and merges in the live
   * lens values). Absent whenever there is nothing
   * to map (`AppMain`'s own `hasForecastData` gate) — no door renders without it: a control that opens
   * nothing is banned, so every producer's control is withheld with it.
   */
  onOpenMapTab: PropTypes.func,
  /**
   * The Operations pane. Absent means no Operations view and no ☰ menu row for it, and that is the admin gate in full:
   * the caller holds the role and withholds the pane, so nothing role-shaped reaches this component.
   */
  operationsPane: PropTypes.node,
  /** Whether the page's address says Operations is open (`#manage...`, read by `App`); shown only with the pane. */
  operationsOpen: PropTypes.bool,
  /** Opens Operations from the ☰ menu's row. Absent means the menu has no Operations row. */
  onOpenOperations: PropTypes.func,
  /** The "‹ PhotoCast" button's handler: leaves Operations for the screen. */
  onCloseOperations: PropTypes.func,
  /**
   * The masthead's status pill, on the same terms as {@code operationsPane}: absent means no pill,
   * which is how the admin gate reaches this arm without a role crossing into it.
   */
  healthPill: PropTypes.node,
  /**
   * The phone masthead's status dot and the ⋯ menu's status line (compact-chrome plan R1): the same
   * health reading as {@code healthPill}, on the same terms — absent means none, which is how the admin
   * gate reaches them without a role crossing in. The pill is not drawn on the phone; these are.
   */
  healthDot: PropTypes.node,
  healthStatusLine: PropTypes.node,
  /**
   * Today's light at home, for the masthead and the heat strip. Three states in one value — undefined while the answer
   * is outstanding, null once it has arrived with no home saved, the day otherwise. Deliberately
   * not shape-checked here: {@link MastheadToday} owns that contract, and restating it would give
   * one payload two definitions that can drift.
   */
  light: PropTypes.object,
  /**
   * Opens settings on the postcode field for the band's nudge; falls back to onOpenSettings. Called
   * with a function returning the element the dialog's close should restore focus to.
   */
  onSetPostcode: PropTypes.func,
  /**
   * The user's saved geocode, or null with no postcode saved — the same value {@code App} already
   * hands the Map pane, reused so the Plan surfaces' home marker (and, at G3, its reach rings) can
   * never name a different point (field-geography plan §2.1). Never a constant.
   */
  homeCoords: PropTypes.shape({
    lat: PropTypes.number,
    lon: PropTypes.number,
  }),
  /**
   * Registers {@code openMap} with `App` (called with an opener, and with null on unmount): the aurora banner is outside
   * the shell and asks it to show the map view after handing the map its own handoff.
   */
  registerOpenMap: PropTypes.func,
  /**
   * Whether the one-time "Your places appear here" hint is still due (screen-spec.md D8): the server's own
   * {@code placesHintDue}, read with the reader's settings. False while unknown. Handed to Your places.
   */
  placesHintDue: PropTypes.bool,
  /** Records the hint's dismissal (hides it at once and writes the flag). Absent in tests that do not render the hint. */
  onDismissPlacesHint: PropTypes.func,
  /** Told once the reader has saved a favourite while the hint was due, so the page's own flag drops with no write. */
  onSettlePlacesHint: PropTypes.func,
  /**
   * The map view to open at load (one-screen-plan.md D4): `{date, eventType, locationId}` from the page's own `#map/...`
   * address. Null means open nothing: every device opens on This week.
   */
  loadMapRoute: PropTypes.shape({
    date: PropTypes.string,
    eventType: PropTypes.string,
    locationId: PropTypes.number,
  }),
  /** Told once the shell has acted on (or dropped) {@code loadMapRoute}, so `App` can spend it. */
  onLoadMapRouteHandled: PropTypes.func,
};
