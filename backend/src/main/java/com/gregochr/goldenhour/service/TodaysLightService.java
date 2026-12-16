package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.TodaysLightResponse;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.function.Predicate;

/**
 * Today's light at the caller's home, as the masthead's light rule draws it.
 *
 * <p>The masthead band renders the day as a gradient and labels four of its times. This service
 * answers both from one place: it resolves the caller's saved home, asks {@link SolarService} for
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

    /** Minutes in a day, the denominator every stop position is a fraction of. */
    private static final double MINUTES_PER_DAY = 1440.0;

    /**
     * Civil (−6°) to nautical (−12°) twilight, in minutes.
     *
     * <p>The same approximation, and the same 35, that {@link SolarService#nauticalDawnUtc} uses —
     * solar-utils exposes no −12° boundary. ⚠️ <b>Those two methods are deliberately NOT called
     * here</b>, and this duplication is the price: they derive from {@code civilDawnUtc} directly,
     * which is exactly the value {@link #boundary} exists to reject, so calling them would carry the
     * midnight sentinel straight back into two more stops. This offsets the <em>sanitised</em> civil
     * times instead. If solar-utils ever gains real nautical twilight, both places change together.
     */
    private static final long NAUTICAL_OFFSET_MINUTES = 35;

    /** Civil twilight's stand-in when the measured boundary is unusable — see {@link #boundary}. */
    private static final long CIVIL_FALLBACK_MINUTES = 30;

    /** The golden hour's stand-in when the measured boundary is unusable. */
    private static final long GOLDEN_FALLBACK_MINUTES = 60;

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
     * @return the day's display times and gradient stops, or null when no home postcode is saved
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
        SolarService.SolarWindow morning = solarService.goldenBlueWindow(lat, lon, date, true);
        SolarService.SolarWindow evening = solarService.goldenBlueWindow(lat, lon, date, false);

        // Every boundary but sunrise and sunset goes through the same two gates — see #boundary.
        // Which of them needs it changes with the season, which is why none of them is exempt:
        // measured at 60.8°N (Unst, a real UK postcode) against solar-utils 2.1.0, the sentinel
        // lands on the CIVIL pair at midsummer and on the GOLDEN pair at midwinter.
        LocalDateTime civilDawn = boundary(solarService.civilDawnUtc(lat, lon, date), date,
                t -> t.isBefore(sunrise), sunrise.minusMinutes(CIVIL_FALLBACK_MINUTES));
        LocalDateTime civilDusk = boundary(solarService.civilDuskUtc(lat, lon, date), date,
                t -> t.isAfter(sunset), sunset.plusMinutes(CIVIL_FALLBACK_MINUTES));
        LocalDateTime goldenMorningEnd = boundary(morning.goldenHourEnd(), date,
                t -> t.isAfter(sunrise) && t.isBefore(sunset), sunrise.plusMinutes(GOLDEN_FALLBACK_MINUTES));
        LocalDateTime goldenEveningStart = boundary(evening.goldenHourStart(), date,
                t -> t.isBefore(sunset) && t.isAfter(sunrise), sunset.minusMinutes(GOLDEN_FALLBACK_MINUTES));
        LocalDateTime solarNoon = boundary(solarService.solarNoonUtc(lat, lon, date), date,
                t -> t.isAfter(sunrise) && t.isBefore(sunset), midpoint(sunrise, sunset));

        List<TodaysLightResponse.Stop> stops = ascending(List.of(
                new TodaysLightResponse.Stop("NIGHT_START", 0),
                stop("NAUTICAL_DAWN", civilDawn.minusMinutes(NAUTICAL_OFFSET_MINUTES), date),
                stop("CIVIL_DAWN", civilDawn, date),
                stop("SUNRISE", sunrise, date),
                stop("GOLDEN_MORNING_END", goldenMorningEnd, date),
                stop("SOLAR_NOON", solarNoon, date),
                stop("GOLDEN_EVENING_START", goldenEveningStart, date),
                stop("SUNSET", sunset, date),
                stop("CIVIL_DUSK", civilDusk, date),
                stop("NAUTICAL_DUSK", civilDusk.plusMinutes(NAUTICAL_OFFSET_MINUTES), date),
                new TodaysLightResponse.Stop("NIGHT_END", 100)));

        return new TodaysLightResponse(
                label,
                shortLabel,
                clockOf(civilDawn),
                clockOf(sunrise),
                clockOf(sunset),
                clockOf(civilDusk),
                stops);
    }

    /**
     * A stop at the local-clock position of a UTC instant, on the axis of one local day.
     *
     * <p><b>The date is part of the position, not a formality.</b> The rule's axis is a single
     * {@code Europe/London} day, and several of these events routinely land on a neighbouring one:
     * at 59.5°N — Kirkwall, a real UK postcode — midsummer civil dusk is 00:03 the following
     * morning. Read as minutes-of-day alone that is 0.2%, which puts the last light of the day at
     * the far LEFT of the rule; {@link #ascending} then quietly drags it back up to sunset's
     * position and the evening blue hour disappears from the gradient with nothing to show for it.
     * An event on an earlier day belongs at the start of the axis and one on a later day at the
     * end, so that is where they go.
     *
     * @param key the stop's event name
     * @param utc the UTC time of that event
     * @param day the local day the rule draws
     * @return the stop
     */
    private static TodaysLightResponse.Stop stop(String key, LocalDateTime utc, LocalDate day) {
        LocalDateTime local = toLondon(utc);
        if (local.toLocalDate().isBefore(day)) {
            return new TodaysLightResponse.Stop(key, 0);
        }
        if (local.toLocalDate().isAfter(day)) {
            return new TodaysLightResponse.Stop(key, 100);
        }
        double minutes = local.toLocalTime().toSecondOfDay() / 60.0;
        return new TodaysLightResponse.Stop(key, round(clamp(minutes / MINUTES_PER_DAY * 100)));
    }

    /**
     * Forces the stop list to be non-decreasing in position.
     *
     * <p>A CSS gradient whose stops run backwards does not error — the browser silently pulls the
     * offending stop up to its predecessor, which turns a wrong number into a correct-looking
     * picture. Doing it here instead means the served payload says what is drawn. It bites on the
     * two spring/autumn days where a twilight boundary crosses local midnight and its
     * minutes-of-day wraps to the far end of the axis.
     *
     * @param stops the stops in event order
     * @return the same stops, each at least as far along as the one before it
     */
    private static List<TodaysLightResponse.Stop> ascending(List<TodaysLightResponse.Stop> stops) {
        List<TodaysLightResponse.Stop> out = new ArrayList<>(stops.size());
        double floor = 0;
        for (TodaysLightResponse.Stop s : stops) {
            double position = Math.max(floor, s.position());
            floor = position;
            out.add(new TodaysLightResponse.Stop(s.key(), position));
        }
        return out;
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
     * The midpoint of two instants, used when solar noon is unavailable.
     *
     * @param a the earlier instant
     * @param b the later instant
     * @return the instant halfway between them
     */
    private static LocalDateTime midpoint(LocalDateTime a, LocalDateTime b) {
        return a.plusSeconds(Duration.between(a, b).getSeconds() / 2);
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
        if (value == null || value.equals(date.atStartOfDay()) || !brackets.test(value)) {
            return fallback;
        }
        return value;
    }

    /**
     * Clamps a position onto the rule.
     *
     * @param position the raw percentage
     * @return the same value, held within 0–100
     */
    private static double clamp(double position) {
        return Math.max(0, Math.min(100, position));
    }

    /**
     * Rounds a position to two decimal places — finer than a pixel on any rule this wide, and it
     * keeps the payload free of 17-digit binary artefacts.
     *
     * @param position the raw percentage
     * @return the rounded percentage
     */
    private static double round(double position) {
        return Math.round(position * 100) / 100.0;
    }
}
