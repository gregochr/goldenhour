package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.model.TideRunDay;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.repository.MarineWaveRepository;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.service.TideDayExtremes.DayTides;
import com.gregochr.goldenhour.service.TideRunDayAssembler.RunFrame;
import com.gregochr.goldenhour.service.TideSolarAlignment.DayGeometry;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalDouble;

/**
 * Builds the per-day {@link TideRunDay} rows behind a spring or king tide pill's 24-hour chart.
 *
 * <p>A spring tide is a multi-day <em>run</em>, not a set of unrelated days, and the one question it
 * has to answer is <em>does a useful water land near a solar event?</em> Answering that needs tide
 * clock times and solar clock times side by side, which is what this builder assembles: the day's
 * extrema, its sunrise and sunset, its range against the location's own mean, the sea state, and a
 * plain-language {@link TideRunDay#verdict()} stating the alignment in words.
 *
 * <h2>The run is framed by the water that lands in the light, not by its lunar label</h2>
 *
 * <p>This used to hard-code the answer — {@code useful = king ? HIGH : LOW} — so every spring run was
 * framed around low water and every king run around high. That is a claim about what a reader came
 * to photograph, decided by the moon. It is wrong for most of this roster: a spring tide's gift is a
 * big <em>range</em>, which lifts high water exactly as far as it drops low water, and most coastal
 * locations here are configured to shoot the high one.
 *
 * <p>So there is no "useful" water any more. Each day names the extremum sitting nearest a solar
 * event, and calls itself aligned when that water is inside {@link #ALIGNED_WINDOW_MINUTES}. <b>One
 * point drives everything the row says</b> — {@link TideRunDay#verdict()},
 * {@link TideRunDay#aligned()}, {@link TideRunDay#alignedEvent()},
 * the sea-state sample and the editorial {@link TideRunDay#phrase()} — so the row can no longer
 * contradict itself. It used to, repeatedly:
 * two candidate waters and two thresholds produced a headline denying an alignment the line beneath
 * it had just stated, and each fix bolted on another rule keyed to a different point. That
 * contradiction is now structurally impossible rather than defended by rules.
 *
 * <p>The editorial phrase follows the <b>water</b>, which is what it was always describing —
 * {@link #LOW_WATER_PHRASE} is about a bared foreground, {@link #HIGH_WATER_PHRASE} about a
 * submerged one. They read as run-type phrases only because the run type had already picked the
 * water.
 *
 * <p>The tally in {@link TideRosterAlignment#tally} stays <b>astronomical</b>, applying the same rule at every
 * location's own sunrise and sunset. It deliberately does not consult each location's
 * {@link com.gregochr.goldenhour.entity.TideType} preference: a preference-weighted count answers a
 * different question from the badge above it, and that mismatch is what once printed "no tide
 * alignments" over a chart drawing one.
 *
 * <h2>One location for the whole run</h2>
 *
 * <p>The run is drawn for a <b>single representative coastal location</b>, chosen once — the
 * configured {@code photocast.tide-run.preferred-anchor} when it is in the run and drawable,
 * otherwise the biggest single-day range anywhere in the run. Choosing per day would let the
 * curve jump between coastlines mid-run, so a reader comparing Tuesday to Thursday would be
 * comparing two different places. The chosen location is carried on every row and named in the
 * card's footer, because alignment genuinely differs across a coastline a topic may span —
 * naming it is the honest form of that caveat.
 *
 * <p>The anchor exists because biggest-range is not neutral across a long roster: range grows
 * southward on this coast, so the maximum reliably lands at the southern end and anchors every
 * run to the same distant place. See {@code selectRepresentative} for the full reasoning.
 *
 * <h2>Days with no derivable range are dropped, not faked</h2>
 *
 * <p>A day needs at least one high and one low water at the representative location to have a
 * range or a curve. A day missing either is left out of the run entirely and its pill falls back to
 * the generic fact chips, rather than rendering a chart from half a tide.
 */
@Component
public class TideRunBuilder {

    /** The run chip text for an ordinary spring run. */
    public static final String SPRING_RUN_LABEL = "SPRING RUN";

    /** The run chip text for a perigean (king) run. */
    public static final String KING_RUN_LABEL = "KING RUN";

    /**
     * The draw when <b>low</b> water is the one that lands in the light — a big range bares ground
     * that is normally covered. Keyed to the water, not to the run: a spring run whose high water is
     * the one in the light has nothing to say about an exposed foreground.
     */
    public static final String LOW_WATER_PHRASE = "low water bares the foreground";

    /**
     * The draw when <b>high</b> water is the one that lands in the light — the same tide, a
     * different picture. Keyed to the water for the reason given on {@link #LOW_WATER_PHRASE}.
     */
    public static final String HIGH_WATER_PHRASE =
            "causeways & foreshore submerged — shoot reflections";

    /**
     * Within this many minutes of a solar event, a water counts as landing in the light.
     *
     * <p>The <b>only</b> threshold in this class, deliberately. There used to be a second one at 30
     * minutes, and the two answered the same question — <em>is this water near a solar event?</em> —
     * with the stricter of them guarding the more useful sentence. A high water 58 minutes after
     * sunrise fell between them and was discarded in favour of a low water five hours out, in the
     * dark. The wording that second threshold existed for ("at sunrise" rather than "0m after
     * sunrise") belongs to {@link TideWording#offsetPhrase}, which applies it to every form here.
     */
    static final long ALIGNED_WINDOW_MINUTES = 60;

    private final TideExtremeRepository tideExtremeRepository;
    private final TideService tideService;
    private final SolarService solarService;

    /**
     * This builder's own representative selector.
     *
     * <p>Constructed here rather than injected because it carries warn-once state: sharing one
     * instance with the Plan tab's window rollup would warn for whichever caller ran first and stay
     * silent for the other. See {@link TideRepresentativeSelector}.
     */
    private final TideRepresentativeSelector representativeSelector;

    /** Assembles each day's row; constructed here because it is only this builder's own step. */
    private final TideRunDayAssembler dayAssembler;

    /** Tallies the roster's alignment per date; constructed here for the same reason. */
    private final TideRosterAlignment rosterAlignment;

    /**
     * Constructs a {@code TideRunBuilder}.
     *
     * @param tideExtremeRepository stored tide extrema (a DB-only read — never an API call, so this
     *                              is safe to call from a hot-topic strategy)
     * @param marineWaveRepository  the shared sea-state carrier
     * @param tideService           supplies each location's historical range statistics
     * @param solarService          supplies the day's sunrise and sunset
     * @param preferredAnchor       location name the run should be drawn for when it is in the
     *                              run and drawable; blank restores pure biggest-range selection
     */
    public TideRunBuilder(TideExtremeRepository tideExtremeRepository,
            MarineWaveRepository marineWaveRepository,
            TideService tideService,
            SolarService solarService,
            @Value("${photocast.tide-run.preferred-anchor:}") String preferredAnchor) {
        this.tideExtremeRepository = tideExtremeRepository;
        this.tideService = tideService;
        this.solarService = solarService;
        this.dayAssembler = new TideRunDayAssembler(marineWaveRepository);
        this.rosterAlignment = new TideRosterAlignment(solarService);
        this.representativeSelector = new TideRepresentativeSelector(preferredAnchor);
    }

    /**
     * Builds the run rows for the given dates, or an empty list when no run can be drawn.
     *
     * @param dates            the run's dates, ascending; one topic exists per date
     * @param coastalLocations the enabled coastal locations to choose a representative from
     * @param king             true for a perigean (king) run, false for an ordinary spring run
     * @return the run days keyed by date — a date is absent when its tide could not be derived
     */
    public Map<LocalDate, TideRunDay> build(List<LocalDate> dates,
            List<LocationEntity> coastalLocations, boolean king) {
        return buildWithEventWaters(dates, coastalLocations, king).days();
    }

    /**
     * The high water at each solar event on one day of a run, at the run's representative.
     *
     * <p>Deliberately <b>not</b> a field of {@link TideRunDay}: that record is {@code HotTopic.tideRun},
     * persisted in {@code daily_briefing_cache} and compared by value on every serve, so growing it
     * would touch every constructor site and invite the "recomputed live" trap. Only the Coming up
     * almanac source reads this.
     *
     * @param sunrise the high water nearest sunrise that day, or null when the day has no high water
     * @param sunset  the high water nearest sunset that day, or null when the day has no high water
     */
    public record EventWaters(EventWater sunrise, EventWater sunset) {
    }

    /**
     * One day's high water nearest one solar event.
     *
     * <p>"Nearest" means nearest <em>within that Europe/London civil day</em> — a summer 04:30
     * sunrise's true nearest high water may be the previous evening's, which belongs to the previous
     * day's row. Accepted and stated here rather than reached for across midnight.
     *
     * @param minutes    the high water, minutes past local midnight
     * @param gapMinutes minutes from the event to the water — positive when the water comes after
     *                   the event; never wrapped across midnight
     * @param aligned    true when {@code |gapMinutes|} is within {@link #ALIGNED_WINDOW_MINUTES}
     */
    public record EventWater(int minutes, long gapMinutes, boolean aligned) {
    }

    /**
     * A run built with its per-event high waters, both from the same extremes fetch and the same
     * per-day geometry pass.
     *
     * @param days        the run days keyed by date, exactly as {@link #build} returns them
     * @param eventWaters each derivable day's high water at sunrise and at sunset, keyed by date
     */
    public record RunBuild(Map<LocalDate, TideRunDay> days, Map<LocalDate, EventWaters> eventWaters) {

        /** An empty build — no day could be derived. */
        static RunBuild empty() {
            return new RunBuild(Map.of(), Map.of());
        }
    }

    /**
     * Builds the run rows and, from the same fetch, each day's high water at sunrise and at sunset.
     *
     * <p>{@link #build} delegates here, so its callers are unchanged. The event waters are a separate
     * output because {@link TideRunDay} is persisted and compared by value (see {@link EventWaters}).
     *
     * @param dates            the run's dates, ascending; one topic exists per date
     * @param coastalLocations the enabled coastal locations to choose a representative from
     * @param king             true for a perigean (king) run, false for an ordinary spring run
     * @return the run days and event waters keyed by date — a date is absent when its tide could not
     *         be derived
     */
    public RunBuild buildWithEventWaters(List<LocalDate> dates,
            List<LocationEntity> coastalLocations, boolean king) {
        Optional<Selection> chosen = chooseRepresentative(dates, coastalLocations);
        if (chosen.isEmpty()) {
            return RunBuild.empty();
        }
        Selection selection = chosen.get();
        LocationEntity representative = selection.representative();

        Map<LocalDate, DayTides> perDay = dayTidesByDate(
                selection.byLocation().get(representative.getId()), selection.ordered());
        if (perDay.isEmpty()) {
            return RunBuild.empty();
        }

        double peakRange = perDay.values().stream()
                .mapToDouble(DayTides::range).max().orElse(Double.NaN);
        TideStats stats = tideService.getTideStats(representative.getId()).orElse(null);

        Map<LocalDate, TideRunDay.RosterAlignment> roster =
                rosterAlignment.tally(coastalLocations, selection.byLocation(), perDay.keySet());

        // Each day's solar times and the water its row is about, computed once for the run.
        Map<LocalDate, DayGeometry> geometry = geometryByDate(representative, perDay);

        RunFrame frame = new RunFrame(representative, perDay.size(), peakRange, stats, king);
        return new RunBuild(buildRows(frame, perDay, geometry, roster),
                eventWatersByDate(perDay, geometry));
    }

    /**
     * A run's inputs once its representative has been chosen: the dates in order, every location's
     * extremes, and the location the run is drawn for.
     *
     * @param ordered        the run's dates, ascending and distinct
     * @param byLocation     every coastal location's stored extremes, keyed by location id
     * @param representative the location the run is drawn for
     */
    private record Selection(List<LocalDate> ordered, Map<Long, List<TideExtremeEntity>> byLocation,
            LocationEntity representative) {
    }

    /**
     * Orders the dates, fetches the extremes and chooses the run's representative — the three steps
     * {@link #buildWithEventWaters} and {@link #peakRange} both begin with.
     *
     * @return the selection, or empty on null or empty input, when no location has any extremes, or
     *         when no representative can be drawn
     */
    private Optional<Selection> chooseRepresentative(List<LocalDate> dates,
            List<LocationEntity> coastalLocations) {
        if (dates == null || dates.isEmpty() || coastalLocations == null
                || coastalLocations.isEmpty()) {
            return Optional.empty();
        }
        List<LocalDate> ordered = dates.stream().sorted().distinct().toList();
        Map<Long, List<TideExtremeEntity>> byLocation = fetchExtremes(coastalLocations, ordered);
        if (byLocation.isEmpty()) {
            return Optional.empty();
        }
        LocationEntity representative = representativeSelector.select(
                coastalLocations, byLocation, ordered, TideDayExtremes::rangeOn);
        if (representative == null) {
            return Optional.empty();
        }
        return Optional.of(new Selection(ordered, byLocation, representative));
    }

    /** Each drawable date's extrema at one location, in the order the dates are given. */
    private static Map<LocalDate, DayTides> dayTidesByDate(List<TideExtremeEntity> extremes,
            List<LocalDate> ordered) {
        Map<LocalDate, DayTides> perDay = new LinkedHashMap<>();
        for (LocalDate date : ordered) {
            DayTides day = TideDayExtremes.dayTides(extremes, date);
            if (day != null) {
                perDay.put(date, day);
            }
        }
        return perDay;
    }

    /** Each day's solar times and the water its row is about, in the run's date order. */
    private Map<LocalDate, DayGeometry> geometryByDate(LocationEntity representative,
            Map<LocalDate, DayTides> perDay) {
        Map<LocalDate, DayGeometry> geometry = new LinkedHashMap<>();
        for (Map.Entry<LocalDate, DayTides> entry : perDay.entrySet()) {
            geometry.put(entry.getKey(),
                    geometryOf(representative, entry.getKey(), entry.getValue()));
        }
        return geometry;
    }

    /** One row per drawable day, numbered from one in the run's date order. */
    private Map<LocalDate, TideRunDay> buildRows(RunFrame frame, Map<LocalDate, DayTides> perDay,
            Map<LocalDate, DayGeometry> geometry,
            Map<LocalDate, TideRunDay.RosterAlignment> roster) {
        Map<LocalDate, TideRunDay> result = new LinkedHashMap<>();
        int dayNumber = 1;
        for (Map.Entry<LocalDate, DayTides> entry : perDay.entrySet()) {
            result.put(entry.getKey(), dayAssembler.assemble(frame, entry.getKey(), entry.getValue(),
                    geometry.get(entry.getKey()), dayNumber++, roster.get(entry.getKey())));
        }
        return result;
    }

    /** Each day's high water at sunrise and at sunset, in the run's date order. */
    private static Map<LocalDate, EventWaters> eventWatersByDate(Map<LocalDate, DayTides> perDay,
            Map<LocalDate, DayGeometry> geometry) {
        Map<LocalDate, EventWaters> eventWaters = new LinkedHashMap<>();
        for (Map.Entry<LocalDate, DayTides> entry : perDay.entrySet()) {
            DayGeometry geo = geometry.get(entry.getKey());
            eventWaters.put(entry.getKey(), new EventWaters(
                    TideSolarAlignment.highWaterAt(entry.getValue().points(), geo.sunriseMinutes()),
                    TideSolarAlignment.highWaterAt(entry.getValue().points(), geo.sunsetMinutes())));
        }
        return eventWaters;
    }

    /**
     * A run's chosen representative location and its own peak range, in metres.
     *
     * <p>Exists alongside {@link #build} because {@link TideRunDay#range()} is a formatted display
     * string ({@code "3.6 m"}), and the "Coming up" surprise model (plan D4) needs the raw number
     * to compare a run's peak against a historical distribution.
     *
     * @param representative the coastal location the run's figures were drawn for
     * @param rangeMetres    the run's biggest single-day range in metres
     */
    public record RunPeak(LocationEntity representative, double rangeMetres) {
    }

    /**
     * The run's representative location and its own peak range, chosen and computed the same way
     * {@link #build} does internally, exposed separately because {@link TideRunDay#range()} only
     * carries the formatted display string.
     *
     * @param dates            the run's dates, ascending
     * @param coastalLocations the enabled coastal locations to choose a representative from
     * @return the representative and its peak range, or empty when neither could be derived
     */
    public Optional<RunPeak> peakRange(List<LocalDate> dates, List<LocationEntity> coastalLocations) {
        Optional<Selection> chosen = chooseRepresentative(dates, coastalLocations);
        if (chosen.isEmpty()) {
            return Optional.empty();
        }
        Selection selection = chosen.get();
        LocationEntity representative = selection.representative();
        OptionalDouble peak = TideDayExtremes.peakOf(
                selection.ordered(), selection.byLocation().get(representative.getId()));
        return peak.isPresent()
                ? Optional.of(new RunPeak(representative, peak.getAsDouble()))
                : Optional.empty();
    }

    /**
     * The peak daily range in metres at a <b>fixed</b> representative location, rather than one
     * selected per call.
     *
     * <p>Used to build a run-peak-range history at the same port a forward run was drawn for (plan
     * D4) — the magnitude distribution compares like against like, so the representative must not
     * float between the run being scored and the history it is scored against.
     *
     * @param representative the fixed location to measure
     * @param dates          the run's dates, ascending
     * @return the biggest single-day range in metres, or empty when no day in the range is
     *         drawable at that location
     */
    public OptionalDouble peakRangeAt(LocationEntity representative, List<LocalDate> dates) {
        if (representative == null || dates == null || dates.isEmpty()) {
            return OptionalDouble.empty();
        }
        List<LocalDate> ordered = dates.stream().sorted().distinct().toList();
        Map<Long, List<TideExtremeEntity>> byLocation =
                fetchExtremes(List.of(representative), ordered);
        return TideDayExtremes.peakOf(ordered, byLocation.get(representative.getId()));
    }

    /**
     * Each derivable day's tidal range in metres at a <b>fixed</b> representative location — the
     * per-day figures the "Coming up" day-chip bars draw (supermoon-tide-run-plan.md S2).
     *
     * <p>A day with no stored extremes (or too few to form a range) is absent, never zero and never
     * synthesised. The representative is the one the run's peak was already measured at; it is never
     * re-selected here.
     *
     * @param representative the fixed location to measure
     * @param dates          the run's dates, in any order
     * @return date to range in metres, in ascending date order; empty on null or empty input
     */
    public Map<LocalDate, Double> dailyRangesAt(LocationEntity representative, List<LocalDate> dates) {
        Map<LocalDate, Double> ranges = new LinkedHashMap<>();
        if (representative == null || dates == null || dates.isEmpty()) {
            return ranges;
        }
        List<LocalDate> ordered = dates.stream().sorted().distinct().toList();
        Map<Long, List<TideExtremeEntity>> byLocation =
                fetchExtremes(List.of(representative), ordered);
        dayTidesByDate(byLocation.get(representative.getId()), ordered)
                .forEach((date, day) -> ranges.put(date, day.range()));
        return ranges;
    }

    /**
     * The day's solar times and the water its row is about.
     *
     * @param location the representative the run is drawn for
     * @param date     the local day
     * @param day      that day's extrema
     * @return the geometry every field of the row is derived from
     */
    private DayGeometry geometryOf(LocationEntity location, LocalDate date, DayTides day) {
        int sunriseMinutes = TideWording.londonMinutesOfDay(
                solarService.sunriseUtc(location.getLat(), location.getLon(), date));
        int sunsetMinutes = TideWording.londonMinutesOfDay(
                solarService.sunsetUtc(location.getLat(), location.getLon(), date));
        return TideSolarAlignment.geometry(day.points(), sunriseMinutes, sunsetMinutes);
    }

    private Map<Long, List<TideExtremeEntity>> fetchExtremes(List<LocationEntity> coastalLocations,
            List<LocalDate> ordered) {
        List<Long> ids = coastalLocations.stream()
                .map(LocationEntity::getId).filter(java.util.Objects::nonNull).toList();
        if (ids.isEmpty()) {
            return Map.of();
        }
        // A local day's extrema can sit either side of the UTC date boundary, so the fetch window
        // is the local span converted to UTC rather than the bare dates.
        LocalDateTime from = ordered.get(0).atStartOfDay(TideDayExtremes.LONDON)
                .withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
        LocalDateTime to = ordered.get(ordered.size() - 1).plusDays(1).atStartOfDay(TideDayExtremes.LONDON)
                .withZoneSameInstant(ZoneOffset.UTC).toLocalDateTime();
        Map<Long, List<TideExtremeEntity>> byLocation = new LinkedHashMap<>();
        for (TideExtremeEntity extreme : tideExtremeRepository
                .findByLocationIdInAndEventTimeBetweenOrderByEventTimeAsc(ids, from, to)) {
            byLocation.computeIfAbsent(extreme.getLocationId(), k -> new ArrayList<>()).add(extreme);
        }
        return byLocation;
    }

}
