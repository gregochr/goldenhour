package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.MarineWaveEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.model.SeaState;
import com.gregochr.goldenhour.model.TideRunDay;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.repository.MarineWaveRepository;
import com.gregochr.goldenhour.service.TideDayExtremes.DayTides;
import com.gregochr.goldenhour.service.TideDayExtremes.Point;
import com.gregochr.goldenhour.service.TideSolarAlignment.DayGeometry;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Optional;

/**
 * Assembles one {@link TideRunDay} row from a day's extrema, its geometry and the run's frame.
 *
 * <p>Split from {@link TideRunBuilder} because turning an already-derived day into the row's fields
 * (labels, range anomaly, high-water chip, sea state, verdict) is a different job from choosing a
 * representative and deriving the days. It holds the only repository the row itself reads: the
 * shared sea-state carrier.
 */
final class TideRunDayAssembler {

    private static final DateTimeFormatter DAY_LABEL =
            DateTimeFormatter.ofPattern("EEE d", Locale.UK);

    private final MarineWaveRepository marineWaveRepository;

    /**
     * Constructs an assembler.
     *
     * @param marineWaveRepository the shared sea-state carrier
     */
    TideRunDayAssembler(MarineWaveRepository marineWaveRepository) {
        this.marineWaveRepository = marineWaveRepository;
    }

    /**
     * What every row of one run shares.
     *
     * @param location  the representative the run is drawn for
     * @param dayCount  how many days the run draws
     * @param peakRange the run's biggest single-day range in metres
     * @param stats     the representative's range statistics, or null when it has none
     * @param king      true for a perigean (king) run, false for an ordinary spring run
     */
    record RunFrame(LocationEntity location, int dayCount, double peakRange, TideStats stats,
            boolean king) {
    }

    /**
     * Builds one day's row.
     *
     * @param frame     what the whole run shares
     * @param date      the local day
     * @param day       that day's extrema
     * @param geo       that day's solar geometry
     * @param dayNumber the day's one-based position in the run
     * @param roster    the day's roster tally
     * @return the row
     */
    TideRunDay assemble(RunFrame frame, LocalDate date, DayTides day, DayGeometry geo,
            int dayNumber, TideRunDay.RosterAlignment roster) {
        LocationEntity location = frame.location();
        TideStats stats = frame.stats();
        int sunriseMinutes = geo.sunriseMinutes();
        int sunsetMinutes = geo.sunsetMinutes();

        // ONE point drives this whole row: the water nearest a solar event, whichever kind it is.
        // The row used to run on two — a "useful" water picked by the run's lunar label, and
        // whatever else happened to land in the light — and every field below had to be told which
        // of them it followed. They disagreed, which is how a headline came to deny an alignment
        // the line directly beneath it stated. See the class Javadoc.
        //
        // It arrives as DayGeometry rather than being derived here so that every field of the row
        // is answered from the same arithmetic.
        Point nearest = geo.nearest();
        Point inLight = geo.inLight();

        // Whether this port's water is actually big today, as opposed to whether the moon says the
        // event is a spring or a king one. Withheld rather than assumed when the location has no
        // observed spring-neap cycle to have a threshold from.
        boolean notablyHigh = stats != null && stats.springTideThreshold() != null
                && day.high() > stats.springTideThreshold().doubleValue();

        // A one-day run has no peak to point at — every day is trivially the biggest, and a "peak
        // range" badge on a lone card claims a comparison that was never made.
        boolean peak = frame.dayCount() > 1 && Math.abs(day.range() - frame.peakRange()) < 1e-9;
        boolean aligned = inLight != null;

        return new TideRunDay(
                frame.king() ? TideRunBuilder.KING_RUN_LABEL : TideRunBuilder.SPRING_RUN_LABEL,
                dayNumber,
                frame.dayCount(),
                DAY_LABEL.format(date).toUpperCase(Locale.UK),
                location.getName(),
                TideWording.metres(day.range()),
                rangeAnomaly(day.range(), stats == null ? null : stats.avgRangeMetres()),
                // The absolute high water — the "how big is this one, really" chip.
                //
                // GATED ON SIZE, NOT ON THE LUNAR LABEL. These used to be king-only, which was the
                // spring/king conflation one level down: king is now a statement about the moon
                // (a perigean spring), and the moon does not decide whether this port's water is
                // remarkable. A big spring tide has a notable high water and a reader deciding
                // whether to drive wants the number; a perigean spring at a port having an
                // unremarkable day does not, and would previously have got three chips saying so in
                // three ways. The size test is the port's own spring threshold — the same
                // comparison TideSizeIndex uses to decide which dates a run covers, so the chips and
                // the run's own dates cannot disagree about what counts as big.
                notablyHigh ? TideWording.metres(day.high()) : null,
                TideWording.clock(sunriseMinutes),
                TideWording.clock(sunsetMinutes),
                seas(location.getId(), date, nearest, sunriseMinutes, sunsetMinutes),
                day.points().stream()
                        .map(p -> new TideRunDay.Extreme(
                                p.type() == TideExtremeType.HIGH ? "H" : "L", TideWording.clock(p.minutes())))
                        .toList(),
                TideSolarAlignment.verdict(nearest, sunriseMinutes, sunsetMinutes, aligned, peak),
                aligned,
                // Reads `inLight`, like `aligned` above, so the two cannot disagree about which
                // water the day is about.
                inLight == null ? null
                        : TideSolarAlignment.solarWord(inLight.minutes(), sunriseMinutes, sunsetMinutes),
                roster,
                peak,
                // The editorial line is claimed ONLY when a water reaches the light, and names the
                // water that got there. On a day where nothing does, the draw is true and useless —
                // the foreground is bared at 01:00, in the dark — and the verdict beside it already
                // says so, so printing it anyway had the two lines arguing with the more
                // confident-sounding one wrong. Silence is the honest form of "not tonight".
                TideSolarAlignment.phraseFor(inLight));
    }

    /**
     * The sea state sampled for the solar event the day's named water is measured against, falling
     * back to the other event — a sample exists per (location, date, event), and either one
     * describes the same day's sea well enough for a qualifier.
     */
    String seas(Long locationId, LocalDate date, Point nearest,
            int sunriseMinutes, int sunsetMinutes) {
        TargetType preferred = nearest != null
                && "sunset".equals(TideSolarAlignment.solarWord(
                        nearest.minutes(), sunriseMinutes, sunsetMinutes))
                ? TargetType.SUNSET : TargetType.SUNRISE;
        TargetType fallback = preferred == TargetType.SUNSET
                ? TargetType.SUNRISE : TargetType.SUNSET;
        return sample(locationId, date, preferred)
                .or(() -> sample(locationId, date, fallback))
                .map(hs -> TideWording.metres(hs) + " · " + SeaState.fromHs(hs).label())
                .orElse(null);
    }

    private Optional<Double> sample(Long locationId, LocalDate date, TargetType event) {
        return marineWaveRepository
                .findByLocation_IdAndEvaluationDateAndEventType(locationId, date, event)
                .map(MarineWaveEntity::getSignificantWaveHeightMetres);
    }

    /**
     * The day's range against the location's own mean, signed to one decimal, or null when there is
     * no mean or the difference is too small to mention.
     */
    static String rangeAnomaly(double range, BigDecimal avgRangeMetres) {
        if (avgRangeMetres == null) {
            return null;
        }
        double anomaly = range - avgRangeMetres.doubleValue();
        if (Math.abs(anomaly) < TideWording.MIN_ANOMALY_METRES) {
            return null;
        }
        return String.format(Locale.UK, "%+.1f", anomaly);
    }
}
