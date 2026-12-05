package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.model.TideRunDay;
import com.gregochr.goldenhour.service.TideDayExtremes.DayTides;
import com.gregochr.goldenhour.service.TideDayExtremes.Point;

import java.time.LocalDate;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Tallies, per date, how much of the coastal roster shares a run day's alignment.
 *
 * <p>Split from {@link TideRunBuilder} because the tally has its own reason to exist: it is the
 * run's roster-wide, astronomical counterpart to the single representative's row, and only needs the
 * solar clock and the already-fetched extremes.
 */
final class TideRosterAlignment {

    private final SolarService solarService;

    /**
     * Constructs a tally.
     *
     * @param solarService supplies each location's sunrise and sunset
     */
    TideRosterAlignment(SolarService solarService) {
        this.solarService = solarService;
    }

    /**
     * Counts, per date, how much of the coastal roster shares the day's alignment.
     *
     * <p><b>Why this exists.</b> The chart is drawn for one representative coastline, and the pill's
     * headline used to pair that single-location claim with the roster's size — reading as though
     * all 61 locations aligned when the geometry stated was one. The count here lets the headline
     * name its own scope.
     *
     * <p><b>It is not a database read.</b> An earlier version of the headline counted
     * {@code forecast_evaluation.tide_aligned} rows, which fails twice over: that flag asks whether
     * the tide <em>state</em> matched each location's configured {@link com.gregochr.goldenhour
     * .entity.TideType} preference — a different question, preference-weighted rather than
     * astronomical — and it is written only by the synchronous engine, which in practice has stopped
     * writing. Every extreme needed here is already in {@code byLocation}; only the per-location
     * solar times are new, and those are arithmetic.
     *
     * <p><b>The rule is identical to the representative's</b>, deliberately: the extremum nearest a
     * solar event, if it lands inside the window. That makes the representative a member of its own
     * tally, so an aligned chart can never print above a zero. It is also why this takes no
     * {@code king} flag — the question is the same one on either kind of run.
     *
     * <p><b>It stays astronomical.</b> Weighting it by each location's
     * {@link com.gregochr.goldenhour.entity.TideType} would ask whether the water matched a stored
     * preference, which is a different question from the one the badge above it asks, and one the
     * badge cannot answer for a location whose preference is unset.
     *
     * @param coastalLocations the roster to measure
     * @param byLocation       every location's stored extremes, already fetched
     * @param dates            the dates the run draws
     * @return the tally per date
     */
    Map<LocalDate, TideRunDay.RosterAlignment> tally(
            List<LocationEntity> coastalLocations,
            Map<Long, List<TideExtremeEntity>> byLocation,
            Collection<LocalDate> dates) {
        Map<LocalDate, TideRunDay.RosterAlignment> out = new LinkedHashMap<>();
        for (LocalDate date : dates) {
            int sunriseAligned = 0;
            int sunsetAligned = 0;
            int measured = 0;
            for (LocationEntity location : coastalLocations) {
                if (location.getId() == null) {
                    continue;
                }
                DayTides day = TideDayExtremes.dayTides(byLocation.get(location.getId()), date);
                if (day == null) {
                    continue;
                }
                measured++;
                int sunriseMinutes = TideWording.londonMinutesOfDay(
                        solarService.sunriseUtc(location.getLat(), location.getLon(), date));
                int sunsetMinutes = TideWording.londonMinutesOfDay(
                        solarService.sunsetUtc(location.getLat(), location.getLon(), date));
                Point named = TideSolarAlignment.waterInTheLight(
                        day, sunriseMinutes, sunsetMinutes);
                if (named == null) {
                    continue;
                }
                if ("sunrise".equals(TideSolarAlignment.solarWord(
                        named.minutes(), sunriseMinutes, sunsetMinutes))) {
                    sunriseAligned++;
                } else {
                    sunsetAligned++;
                }
            }
            out.put(date, new TideRunDay.RosterAlignment(sunriseAligned, sunsetAligned, measured));
        }
        return out;
    }
}
