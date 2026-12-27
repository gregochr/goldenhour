package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.TodaysLightResponse;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.function.Predicate;
import java.util.stream.IntStream;

/**
 * Today's light at the caller's home, for the masthead's sunrise and sunset.
 *
 * <p>The masthead states sunrise and sunset, with the blue-hour edges. The same answer carries the
 * sunrise and sunset of each date the map can show, for the same place. This service
 * answers from one place: it resolves the caller's saved home, asks {@link SolarService} for
 * that point's real solar times, and returns them already converted to the UK civil clock.
 *
 * <p><b>It never geocodes.</b> {@code UserSettingsService.getSettings} resolves a human-readable
 * place name through an uncached postcodes.io call, and this runs on the app's most render-heavy
 * path — the masthead, on every load of the window-first arm. So the label is built from the
 * <em>stored</em> postcode, which is a column read. That is the same reason
 * {@code getHomeLocation} exists.
 *
 * <p><b>No home, no light.</b> A null return is the empty state, and the masthead answers it with a
 * dim rule and a nudge to set a postcode. There is no fallback location: the alternative considered
 * was the region selected on Plan, and there is no such selection to read. Inventing one would put
 * a label on the band naming somewhere the reader never chose.
 */
@Service
public class TodaysLightService {

    /** Solar events are for UK locations, so the rule's axis is a {@code Europe/London} day. */
    private static final ZoneId LONDON = ZoneId.of("Europe/London");

    /** The clock format the time row renders — 24-hour, zero-padded. */
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm");

    /** Civil twilight's stand-in when the measured boundary is unusable — see {@link #boundary}. */
    private static final long CIVIL_FALLBACK_MINUTES = 30;

    private final SolarService solarService;
    private final UserSettingsService settingsService;
    private final RegionService regionService;
    private final Clock clock;

    /**
     * Constructs a {@code TodaysLightService}.
     *
     * @param solarService    the solar time calculator
     * @param settingsService resolves the caller's saved home
     * @param regionService   resolves an away origin region
     * @param clock           supplies "today" on the UK civil calendar
     */
    public TodaysLightService(SolarService solarService, UserSettingsService settingsService,
            RegionService regionService, Clock clock) {
        this.solarService = solarService;
        this.settingsService = settingsService;
        this.regionService = regionService;
        this.clock = clock;
    }

    /**
     * Today's light at the caller's home.
     *
     * @param auth the current authentication context
     * @return the day's display times, or null when no home postcode is saved
     *         (or the day has no sunrise or sunset to draw)
     */
    public TodaysLightResponse getTodaysLight(Authentication auth) {
        return getTodaysLight(auth, null);
    }

    /**
     * Today's light at home, or at an away origin region's base.
     *
     * <p>With an origin the times are for the region base's coordinates and the labels name the base
     * (for example "Keswick"); the caller's home is not consulted, so a reader with no postcode still
     * gets the region's light. An origin never falls back to home's times under another name.
     *
     * @param auth           the current authentication context
     * @param originRegionId the away origin's region id, or null for home
     * @return the day's light, or null when home is wanted and no postcode is saved
     * @throws java.util.NoSuchElementException if the region does not exist or is disabled (a 404)
     * @throws IllegalArgumentException         if the region has no base to plan from (a 400)
     */
    public TodaysLightResponse getTodaysLight(Authentication auth, Long originRegionId) {
        if (originRegionId != null) {
            RegionEntity origin = regionService.findById(originRegionId);
            if (!origin.isEnabled()) {
                throw new NoSuchElementException("No region with id " + originRegionId);
            }
            if (!RegionDriveDurationService.hasBase(origin)) {
                throw new IllegalArgumentException("Region " + origin.getName() + " has no base to plan from");
            }
            return buildFor(origin.getBaseLat(), origin.getBaseLon(), origin.getBaseName(), origin.getBaseName(),
                    ForecastHorizon.today(clock));
        }
        UserSettingsService.HomeLocation home = settingsService.getHomeLocation(auth);
        if (home.latitude() == null || home.longitude() == null || home.postcode() == null) {
            return null;
        }
        return buildFor(home.latitude(), home.longitude(), home.postcode(),
                ForecastHorizon.today(clock));
    }

    /**
     * Builds the response for one point and date. Package-private so the arithmetic can be tested
     * against a known coastline and date without an authentication context.
     *
     * @param lat      latitude in decimal degrees
     * @param lon      longitude in decimal degrees
     * @param postcode the caller's stored home postcode, which labels the row
     * @param date     the UK civil date to draw
     * @return the day's light, or null when it has no sunrise or sunset
     */
    TodaysLightResponse buildFor(double lat, double lon, String postcode, LocalDate date) {
        return buildFor(lat, lon, "Home · " + postcode, postcode, date);
    }

    /**
     * Builds the response for one point and date under explicit labels.
     *
     * @param lat        latitude in decimal degrees
     * @param lon        longitude in decimal degrees
     * @param label      the row's full label
     * @param shortLabel the row's short label
     * @param date       the UK civil date to draw
     * @return the day's light, or null when it has no sunrise or sunset
     */
    private TodaysLightResponse buildFor(double lat, double lon, String label, String shortLabel,
            LocalDate date) {
        LocalDateTime sunrise = solarService.sunriseUtc(lat, lon, date);
        LocalDateTime sunset = solarService.sunsetUtc(lat, lon, date);
        // A day with no sunrise or no sunset has no rule to draw. Impossible in the UK, and the
        // honest answer rather than a 500 if a saved postcode ever geocodes outside it.
        if (sunrise == null || sunset == null) {
            return null;
        }
        // The civil boundaries go through the same two gates — see #boundary.
        // Which of them needs it changes with the season, which is why none of them is exempt:
        // measured at 60.8°N (Unst, a real UK postcode) against solar-utils 2.1.0, the sentinel
        // lands on the CIVIL pair at midsummer and on the GOLDEN pair at midwinter.
        LocalDateTime civilDawn = boundary(solarService.civilDawnUtc(lat, lon, date), date,
                t -> t.isBefore(sunrise), sunrise.minusMinutes(CIVIL_FALLBACK_MINUTES));
        LocalDateTime civilDusk = boundary(solarService.civilDuskUtc(lat, lon, date), date,
                t -> t.isAfter(sunset), sunset.plusMinutes(CIVIL_FALLBACK_MINUTES));

        return new TodaysLightResponse(
                label,
                shortLabel,
                clockOf(civilDawn),
                clockOf(sunrise),
                clockOf(sunset),
                clockOf(civilDusk),
                daysAround(lat, lon, date));
    }

    /**
     * Sunrise and sunset for each date the map can show, from the oldest stored day it can fetch to the
     * furthest day it is served.
     *
     * @param lat   latitude in decimal degrees
     * @param lon   longitude in decimal degrees
     * @param today the UK civil date the range is built around
     * @return the dates that have both events, oldest first
     */
    private List<TodaysLightResponse.Day> daysAround(double lat, double lon, LocalDate today) {
        return IntStream.rangeClosed(-ForecastHorizon.MAX_PAST_DAYS, RunType.FORECAST_HORIZON_DAYS)
                .mapToObj(today::plusDays)
                .map(date -> dayOf(lat, lon, date))
                .filter(Objects::nonNull)
                .toList();
    }

    /**
     * One date's sunrise and sunset.
     *
     * @param lat  latitude in decimal degrees
     * @param lon  longitude in decimal degrees
     * @param date the UK civil date
     * @return the pair, or null when either event is missing or is the library's midnight sentinel
     *         (see {@link #boundary})
     */
    private TodaysLightResponse.Day dayOf(double lat, double lon, LocalDate date) {
        LocalDateTime sunrise = solarService.sunriseUtc(lat, lon, date);
        LocalDateTime sunset = solarService.sunsetUtc(lat, lon, date);
        if (!occurs(sunrise, date) || !occurs(sunset, date)) {
            return null;
        }
        return new TodaysLightResponse.Day(date, clockOf(sunrise), clockOf(sunset));
    }

    /** Whether solar-utils answered with a real event: not null, and not the requested date's midnight. */
    private static boolean occurs(LocalDateTime value, LocalDate date) {
        return value != null && !value.equals(date.atStartOfDay());
    }

    /**
     * Converts a UTC instant to the UK civil clock.
     *
     * @param utc the UTC time
     * @return the same instant in {@code Europe/London}
     */
    private static LocalDateTime toLondon(LocalDateTime utc) {
        return utc.atOffset(ZoneOffset.UTC).atZoneSameInstant(LONDON).toLocalDateTime();
    }

    /**
     * Formats a UTC instant as a UK civil clock time.
     *
     * @param utc the UTC time
     * @return {@code HH:mm} in {@code Europe/London}
     */
    private static String clockOf(LocalDateTime utc) {
        return toLondon(utc).format(CLOCK);
    }

    /**
     * A solar boundary, believed only when it is present, real, and in the right place.
     *
     * <p><b>Two gates, because one boundary can be wrong in two unrelated ways.</b>
     *
     * <p>The first is the library's <em>sentinel</em>. When an event does not occur at all,
     * solar-utils does not return null — it returns midnight of the requested date, to the second.
     * Measured against 2.1.0 at 60.8°N (Unst, a real UK postcode): on 21 June civil dawn and civil
     * dusk are both {@code 00:00} because the sun never reaches −6°, and on 21 December the two
     * golden-hour boundaries are both {@code 00:00} because it never reaches +6°. A null check alone
     * passes all four straight through. So the sentinel is tested for by value, on every boundary
     * rather than on the pair that happened to expose it — which of them is affected changes with
     * the season.
     *
     * <p>The second is <em>bracketing</em>: a morning boundary belongs before sunrise, an evening
     * one after sunset, a midday one between them. This catches a wrong-but-not-sentinel value, and
     * it is the gate that would still hold if the library's sentinel ever changed.
     *
     * <p>What a rejected boundary costs is a fixed offset instead of a computed one, which is a
     * plausible time in the right place. What believing one costs is a row that reads
     * {@code 01:00 blue · 03:29 golden · 22:40 golden · 23:10 blue} — a blue hour claimed two and a
     * half hours before sunrise, on a day that has no blue hour at all.
     *
     * @param value    the boundary solar-utils returned
     * @param date     the date it was asked for, which is also the sentinel's value
     * @param brackets where this boundary must sit relative to its own event
     * @param fallback the offset-derived stand-in
     * @return the boundary, or the fallback
     */
    private static LocalDateTime boundary(LocalDateTime value, LocalDate date,
            Predicate<LocalDateTime> brackets, LocalDateTime fallback) {
        if (!occurs(value, date) || !brackets.test(value)) {
            return fallback;
        }
        return value;
    }
}
