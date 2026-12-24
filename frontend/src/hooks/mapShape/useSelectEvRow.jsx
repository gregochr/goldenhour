

/** Prototype: lifted from MapView by the shape codemod. */
export function useSelectEvRow({ mapScreen, rowWritersOut }) {
  const { applyEvRow } = rowWritersOut;
  /**
   * Picking a row from the window control — map-tab-v2-plan.md §3 P6's EV-ownership paragraph.
   *
   * <p><b>`onSelectDate` is forwarded only for a row `App` will accept</b>
   * (`utils/mapEvents.isForwardableRow`): its date must be one the forecast endpoint actually
   * returned (`forecastDates`, D-13's own domain) and must not be over — by the calendar for a solar
   * row, by the night test for a night row. `App`'s `effectiveDate` guard rejects anything else, so
   * forwarding it would silently do nothing there while this component moved on regardless — the two
   * would then show different nights with nothing telling either of them so. A row that fails the
   * test keeps `localNightDate` instead, which every reader above that needs "the current night"
   * (the astro/aurora fetch effects, the aurora viewline gate, `getContentProps`) already consults
   * through {@code nightDate} rather than the raw prop.
   *
   * <p>Filters reset only when the KIND actually changes — the same condition
   * {@code ForecastTypeSelector}'s own {@code onChange} above resets unconditionally on, since
   * every one of its presses IS a kind change. Stepping between two dates of the same kind (the
   * old {@code DateStrip}'s entire job) must not silently clear a star floor or the stand-down/
   * unknown toggles the reader only just set.
   */
  function selectEvRow(row, options) {
    // The reader's own press: it overtakes any Ask choice made before it.
    mapScreen?.overtakeAsk?.();
    applyEvRow(row, options);
  }

  return { selectEvRow };
}