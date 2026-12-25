package com.gregochr.goldenhour.service.comingup;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.model.comingup.ComingUpAction;
import com.gregochr.goldenhour.model.comingup.ComingUpDayRange;
import com.gregochr.goldenhour.model.comingup.ComingUpFact;
import com.gregochr.goldenhour.model.comingup.ComingUpTide;
import com.gregochr.goldenhour.service.TideRunBuilder;
import com.gregochr.goldenhour.service.TideService;
import org.slf4j.Logger;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.function.Supplier;

import static com.gregochr.goldenhour.service.comingup.EventFacts.DATE_LABEL;
import static com.gregochr.goldenhour.service.comingup.EventFacts.DAY_LABEL;
import static com.gregochr.goldenhour.service.comingup.EventFacts.datesOf;
import static com.gregochr.goldenhour.service.comingup.EventFacts.isTideRun;
import static com.gregochr.goldenhour.service.comingup.EventFacts.nb;
import static com.gregochr.goldenhour.service.comingup.EventFacts.parseDate;
import static com.gregochr.goldenhour.service.comingup.EventFacts.peakDateOf;
import static com.gregochr.goldenhour.service.comingup.EventFacts.regionScopeFact;
import static com.gregochr.goldenhour.service.comingup.EventFacts.withoutKeys;

/**
 * The tide half of the "Coming up" feed: grows a spring or king tide run's {@link StagedEntry} with its
 * score, figures, day ranges and fact rows, and then words how the runs in one window compare
 * (superlatives and threshold lines). Built and called by {@link ComingUpAssembler}, whose logger it
 * writes to.
 */
final class TideEntryEnricher {

    /**
     * The separator inside an event-water row: the dot is bound to the word before it by a
     * non-breaking space, so a wrapped row can never begin with a bare {@code ·}.
     */
    private static final String EVENT_SEPARATOR = "\u00a0· ";

    /** Within this many minutes a high water reads "at sunrise/sunset" (TideWording's rounding). */
    private static final long EVENT_COINCIDENT_MINUTES = 5;

    private static final long MINUTES_PER_HOUR = 60;

    /** The sparkline's marked extremum: the card names high water only, so it is always HW. */
    private static final String PHASE_HW = "HW";

    private final TideRunBuilder tideRunBuilder;
    private final TideRunPeakHistory tideRunPeakHistory;
    private final DailyRangeHistory dailyRangeHistory;
    private final TideService tideService;
    private final ComingUpScoringProperties scoringProperties;
    private final Logger log;

    /**
     * Constructs a {@code TideEntryEnricher}.
     *
     * @param tideRunBuilder     supplies a run's numeric peak range, representative and day ranges
     * @param tideRunPeakHistory supplies the representative's own historical run-peak distribution
     * @param dailyRangeHistory  supplies the past year's daily ranges each day of a run is ranked against
     * @param tideService        supplies each representative's stored range statistics
     * @param scoringProperties  every knob the surprise model uses
     * @param log                the assembler's logger, so a warning keeps the logger name it had
     */
    TideEntryEnricher(TideRunBuilder tideRunBuilder, TideRunPeakHistory tideRunPeakHistory,
            DailyRangeHistory dailyRangeHistory, TideService tideService,
            ComingUpScoringProperties scoringProperties, Logger log) {
        this.tideRunBuilder = tideRunBuilder;
        this.tideRunPeakHistory = tideRunPeakHistory;
        this.dailyRangeHistory = dailyRangeHistory;
        this.tideService = tideService;
        this.scoringProperties = scoringProperties;
        this.log = log;
    }

    // ── Enrichment of one run ──────────────────────────────────────────────

    void enrichTide(LocalDate builtFor, AlmanacEvent event, List<LocationEntity> coastalRoster,
            StagedEntry s) {
        s.family = "coastal";
        s.rarityBits = SurpriseScore.rarity(scoringProperties.getRarity().getSpringTideMeanGapDays());
        s.magnitudeBits = SurpriseScore.DEFAULT_MAGNITUDE_BITS;
        // Interim (unconfirmed) by default — the same "no magnitude claim at all"/cold-start
        // treatment as every branch below that never reaches a mature empirical distribution
        // (no derivable peak, no TideStats, or a thin run-peak history). Only the mature branch
        // below clears it.
        s.interim = true;

        Optional<TideRunBuilder.RunPeak> peakOpt = read(s, "peak tide range", Optional.empty(),
                () -> tideRunBuilder.peakRange(datesOf(event), coastalRoster));
        if (peakOpt.isPresent()) {
            TideRunBuilder.RunPeak peak = peakOpt.get();
            s.tideRangeMetres = peak.rangeMetres();
            // Before the TideStats branch below: a merged supermoon's moonrise is read at this
            // location and must not depend on whether range statistics resolved.
            s.representative = peak.representative();
            s.dayRanges = dayRangesOf(peak.representative(), s);
            DailyRangeHistory.YearSample year = rankDays(builtFor, peak.representative(), s);
            s.metric = event.meta().get("range");

            Optional<TideStats> stats = read(s, "tide statistics", Optional.empty(),
                    () -> tideService.getTideStats(peak.representative().getId()));
            // Null when there are no statistics or the history could not be read; an empty history is an answer.
            List<Double> history = stats.isEmpty() ? null : read(s, "run-peak history", null,
                    () -> tideRunPeakHistory.peakRanges(
                            peak.representative(), coastalRoster, builtFor, event.startDate()));
            if (history != null) {
                SurpriseScore.MagnitudeResult result = SurpriseScore.magnitudeFromHistory(
                        history, peak.rangeMetres(), scoringProperties.getMagnitude());
                s.magnitudeBits = result.bits();
                // Cold start (plan D4): "never badge from a bucketed magnitude — list, don't
                // badge." interim is the only carrier telling a future badge reader (P5) not to
                // treat this score as confident, since bits alone can't say so without distorting
                // the printed "rarity + magnitude = bits" sum.
                s.interim = result.coldStart();
                // The "usual" figure a magnitude-carried scoreNote names the entry's own metric
                // against — only meaningful once the magnitude was computed from a real
                // distribution (never a bucketed cold-start reference, which names no history at
                // all) and only once there is history to take a median of.
                if (!result.coldStart()) {
                    List<Double> sortedHistory = history.stream()
                            .filter(java.util.Objects::nonNull).sorted().toList();
                    if (!sortedHistory.isEmpty()) {
                        s.magnitudeMedianLabel =
                                String.format(Locale.UK, "%.1f m", medianOf(sortedHistory));
                    }
                }

                // One average per card: the 12-month mean the bars' dashed line shows when it is
                // served, else the all-history TideStats figure (a different statistic, see
                // ComingUpTide).
                java.math.BigDecimal avgRange = year != null
                        ? java.math.BigDecimal.valueOf(year.average()) : stats.get().avgRangeMetres();
                if (avgRange != null) {
                    // Range as the metric is spelt; delta is the DISPLAYED range minus the average, so
                    // "range - avg" stays honest on the card (not the raw difference, rounded apart).
                    double shownRange = metresToOneDp(peak.rangeMetres());
                    s.tide = new ComingUpTide(shownRange,
                            metresToOneDp(shownRange - avgRange.doubleValue()), PHASE_HW);
                }
            }
        }
        s.bits = s.rarityBits + s.magnitudeBits;
        s.facts = tideFacts(event);

        LocalDate actionDate = peakDateOf(event);
        s.action = new ComingUpAction(
                "Show coastal spots for " + DATE_LABEL.format(actionDate) + " →",
                "coastal-spots", actionDate);
        // range → metric, and read by tideFacts() whenever present, so dropping it is safe exactly
        // when it was present at all. location and the eight sunrise/sunset high-water keys +
        // eventWaterPartial → read by tideFacts() unconditionally too, so they are stripped from the
        // served meta (the old alignment/alignmentDate/noAlignment keys are no longer written at
        // all). peakDate/figuresFrom → action.date, computed unconditionally above. partialCoverage
        // drives facts text, not a value duplicate, so it stays. highWater is read nowhere yet and
        // stays as passthrough.
        //
        // rangeAnomaly is DIFFERENT: it is never read from meta at all — tide.delta is computed
        // independently from a fresh DB query (peak.rangeMetres() - avgRange), and that query can
        // fail (no peak, no TideStats, no avgRangeMetres) in a run where TideAlmanacSource's own
        // build-time meta still populated the string. Dropping it unconditionally would lose the
        // only copy of that fact whenever s.tide ends up null. Drop it only when tide was actually
        // built — the one case where a typed field genuinely supersedes it.
        List<String> droppedKeys = new ArrayList<>(
                List.of("range", "location", "peakDate", "figuresFrom", "sunriseHw", "sunriseHwGap",
                        "sunriseHwDate", "sunriseHwAligned", "sunsetHw", "sunsetHwGap", "sunsetHwDate",
                        "sunsetHwAligned", "eventWaterPartial", "shoulderDates"));
        if (s.tide != null) {
            droppedKeys.add("rangeAnomaly");
        }
        s.meta = withoutKeys(event.meta(), droppedKeys.toArray(new String[0]));
    }

    /**
     * The run's per-day ranges at its representative, 1 dp, with {@code peak} on the day the event's
     * own {@code peakDate} names (never {@link #peakDateOf}, whose fallback to {@code figuresFrom}
     * would crown a partial-coverage run's first measured day). Empty unless at least two days are
     * derivable.
     */
    private List<ComingUpDayRange> dayRangesOf(LocationEntity representative, StagedEntry s) {
        AlmanacEvent event = s.event;
        List<LocalDate> runDates = datesOf(event);
        List<LocalDate> shoulders = shoulderDatesOf(event);
        List<LocalDate> wanted = new ArrayList<>(runDates);
        wanted.addAll(shoulders);
        wanted.sort(null);
        Map<LocalDate, Double> ranges = read(s, "per-day tide ranges", Map.of(),
                () -> tideRunBuilder.dailyRangesAt(representative, wanted));
        // The "fewer than two" rule is about the run, so a shoulder can never make up the numbers.
        if (runDates.stream().filter(ranges::containsKey).count() < 2) {
            return List.of();
        }
        LocalDate trueDate = parseDate(event.meta().get("peakDate"));
        List<ComingUpDayRange> out = new ArrayList<>();
        for (Map.Entry<LocalDate, Double> e : ranges.entrySet()) {
            out.add(new ComingUpDayRange(e.getKey(), metresToOneDp(e.getValue()),
                    e.getKey().equals(trueDate), null, shoulders.contains(e.getKey())));
        }
        return out;
    }

    /** The near-miss dates the tide source recorded in its build-time meta, ascending; empty if none. */
    private static List<LocalDate> shoulderDatesOf(AlmanacEvent event) {
        String raw = event.meta().get("shoulderDates");
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        List<LocalDate> dates = new ArrayList<>();
        for (String part : raw.split(",")) {
            LocalDate date = parseDate(part.trim());
            if (date != null) {
                dates.add(date);
            }
        }
        return dates;
    }

    /**
     * A range in metres to one decimal place by the same rule the headline figure is spelt with
     * ({@code TideWording.metres}'s {@code "%.1f"}), so the run's tallest bar can never read 0.1 m away from
     * the metric printed beside it. Used for the day ranges and for {@code ComingUpTide.range}/{@code delta}.
     */
    private static double metresToOneDp(double metres) {
        return DailyRangeHistory.metresToOneDp(metres);
    }

    /**
     * Ranks each of the run's days against the past year at the same port and records the year's
     * average on the staged entry. Does nothing, and reads nothing, when the run has no day ranges; a
     * failed read or a thin sample leaves the run exactly as it was (no percentile, no average).
     *
     * @return the sufficient year sample that was applied, or null when none was
     */
    private DailyRangeHistory.YearSample rankDays(LocalDate builtFor, LocationEntity representative,
            StagedEntry s) {
        if (s.dayRanges.isEmpty()) {
            return null;
        }
        DailyRangeHistory.YearSample year = read(s, "year of daily tide ranges", null,
                () -> dailyRangeHistory.sampleFor(representative, builtFor));
        if (year == null || !year.sufficient()) {
            return null;
        }
        s.dayRanges = s.dayRanges.stream()
                .map(d -> new ComingUpDayRange(d.date(), d.rangeMetres(), d.peak(),
                        year.percentileOf(d.rangeMetres()), d.shoulder()))
                .toList();
        s.rangeAverageMetres = year.average();
        return year;
    }

    /**
     * One repository-backed read behind a card. A card is complete enough without any one of them, so a
     * failure warns, marks the entry degraded and yields {@code fallback}; it never fails the feed.
     */
    private <T> T read(StagedEntry s, String what, T fallback, Supplier<T> query) {
        try {
            return query.get();
        } catch (RuntimeException e) {
            s.degraded = true;
            // One line per kind of read per build, so a database that is down does not log every run.
            if (s.warnedReads.add(what)) {
                log.warn("Coming up: {} unavailable for {} {}: {}", what, s.event.type(), s.event.startDate(),
                        e.toString());
            }
            return fallback;
        }
    }

    // ── Fact-row builders ───────────────────────────────────────────────────

    /**
     * A tide run's fact rows, built from the event's own meta: the range, the high water at sunrise
     * and at sunset (each always dated, merged card or not), the partial-coverage note and the
     * region scope.
     */
    static List<ComingUpFact> tideFacts(AlmanacEvent event) {
        Map<String, String> meta = event.meta();
        List<ComingUpFact> facts = new ArrayList<>();

        if (meta.get("range") != null) {
            List<ComingUpFact.Segment> segs = new ArrayList<>(List.of(
                    new ComingUpFact.Segment("range ", "base"),
                    new ComingUpFact.Segment(meta.get("range"), "strong")));
            if (meta.get("location") != null) {
                segs.add(new ComingUpFact.Segment(" at " + meta.get("location"), "base"));
            }
            facts.add(new ComingUpFact(segs));
        }
        facts.addAll(eventWaterFacts(event));
        if ("true".equals(meta.get("partialCoverage"))) {
            facts.add(new ComingUpFact(List.of(new ComingUpFact.Segment(
                    "figures cover only part of this run", "base"))));
        }
        regionScopeFact(event).ifPresent(facts::add);
        return facts;
    }

    /**
     * The sunrise and sunset high-water rows of a tide run, in that order, each present only when the
     * run has a measured high water for the event. Used by the tide-hosted card and, from the tide
     * topic's own event, by a supermoon-hosted merged card.
     */
    static List<ComingUpFact> eventWaterFacts(AlmanacEvent tideEvent) {
        Map<String, String> meta = tideEvent.meta();
        boolean partial = "true".equals(meta.get("eventWaterPartial"));
        List<ComingUpFact> rows = new ArrayList<>();
        eventWaterFact("sunrise", "sunriseHw", partial, meta).ifPresent(rows::add);
        eventWaterFact("sunset", "sunsetHw", partial, meta).ifPresent(rows::add);
        return rows;
    }

    /**
     * One event row: {@code sunrise · HW 07:40, 10m before · Wed 28} when the high water is inside the
     * alignment window, else {@code sunrise · no high water within an hour · nearest
     * HW 05:30, 2h20 before · Wed 28}. Empty when the run has no measured high water for the event. On a run
     * only partly measured the miss is qualified {@code on the days measured}. Figures carry
     * non-breaking spaces so a phone wraps only around the separators.
     */
    private static Optional<ComingUpFact> eventWaterFact(String word, String key, boolean partial,
            Map<String, String> meta) {
        String clock = meta.get(key);
        Long gap = parseLong(meta.get(key + "Gap"));
        LocalDate date = parseDate(meta.get(key + "Date"));
        if (clock == null || gap == null || date == null) {
            return Optional.empty();
        }
        String water = nb("HW " + clock);
        String offset = nb(eventOffset(gap, word));
        String day = nb(DAY_LABEL.format(date));
        List<ComingUpFact.Segment> segs = new ArrayList<>();
        if ("true".equals(meta.get(key + "Aligned"))) {
            segs.add(new ComingUpFact.Segment(word + EVENT_SEPARATOR, "base"));
            segs.add(new ComingUpFact.Segment(water + ", " + offset, "accent"));
            segs.add(new ComingUpFact.Segment(EVENT_SEPARATOR + day, "base"));
        } else {
            segs.add(new ComingUpFact.Segment(word + EVENT_SEPARATOR + "no high water within an hour"
                    + (partial ? " on the days measured" : "") + EVENT_SEPARATOR + "nearest "
                    + water + ", " + nb(eventOffset(gap, null)) + EVENT_SEPARATOR + day, "base"));
        }
        return Optional.of(new ComingUpFact(segs, ComingUpFact.Kind.EVENT_WATER));
    }

    /**
     * {@code 10m before}, {@code 2h20 after}, or {@code at sunrise} within five minutes; with a null
     * {@code word} (the miss form, whose label already names the event) the "at" form never arises.
     */
    private static String eventOffset(long gapMinutes, String word) {
        long magnitude = Math.abs(gapMinutes);
        if (word != null && magnitude <= EVENT_COINCIDENT_MINUTES) {
            return "at " + word;
        }
        String duration = magnitude < MINUTES_PER_HOUR
                ? magnitude + "m"
                : String.format(Locale.UK, "%dh%02d", magnitude / MINUTES_PER_HOUR,
                        magnitude % MINUTES_PER_HOUR);
        return duration + (gapMinutes >= 0 ? " after" : " before");
    }

    private static Long parseLong(String value) {
        if (value == null) {
            return null;
        }
        try {
            return Long.valueOf(value);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    // ── Superlatives and thresholds across runs ────────────────────────────

    /**
     * Superlatives and threshold lines for tide-run entries — the only P2 type with a comparable
     * numeric magnitude across occurrences in the same window (plan §5).
     *
     * <p>The superlative must be falsifiable-proof: "biggest until 26 Nov" is only true of a run
     * that is <b>itself</b> the biggest seen so far in the window. Comparing only against later
     * runs is not enough — a run with a bigger one earlier in the same window was never "biggest"
     * at all, and would print a false claim a reader can falsify by scrolling up.
     */
    static void markTideSuperlativesAndThresholds(List<StagedEntry> staged) {
        // A run whose peak could not be read may have been the biggest: compare nothing rather than guess.
        if (staged.stream().anyMatch(s -> isTideRun(s.event.type()) && s.degraded
                && Double.isNaN(s.tideRangeMetres))) {
            return;
        }
        List<StagedEntry> tideRuns = staged.stream()
                .filter(s -> isTideRun(s.event.type()) && !Double.isNaN(s.tideRangeMetres))
                .sorted(Comparator.comparing(s -> s.event.startDate()))
                .toList();
        if (tideRuns.size() < 2) {
            return;
        }
        double biggestSoFar = Double.NEGATIVE_INFINITY;
        for (int i = 0; i < tideRuns.size(); i++) {
            StagedEntry current = tideRuns.get(i);
            boolean isBiggestSoFar = current.tideRangeMetres > biggestSoFar;
            biggestSoFar = Math.max(biggestSoFar, current.tideRangeMetres);

            if (isBiggestSoFar) {
                for (int j = i + 1; j < tideRuns.size(); j++) {
                    if (tideRuns.get(j).tideRangeMetres > current.tideRangeMetres) {
                        // The date is resolved after the merge, from the card the reader will see.
                        current.superlativeUntil = tideRuns.get(j);
                        break;
                    }
                }
            }
            current.threshold = thresholdLine(current, tideRuns);
        }
    }

    /**
     * Turns each "biggest until" reference into its date, after the merge: the later run may now be
     * a merged card whose start is the union's (or may have been absorbed into another host), and
     * the superlative must name the date THAT card shows. The comparison set itself was fixed
     * before the merge.
     */
    static void resolveSuperlativeDates(List<StagedEntry> staged) {
        for (StagedEntry s : staged) {
            if (s.superlativeUntil == null) {
                continue;
            }
            StagedEntry shown = s.superlativeUntil.mergedInto != null
                    ? s.superlativeUntil.mergedInto : s.superlativeUntil;
            s.superlative = "biggest until " + DATE_LABEL.format(shown.startDate);
        }
    }

    private static String thresholdLine(StagedEntry current, List<StagedEntry> tideRuns) {
        List<Double> others = tideRuns.stream()
                .filter(other -> other != current)
                .map(other -> other.tideRangeMetres)
                .toList();
        double min = others.stream().mapToDouble(Double::doubleValue).min().orElse(current.tideRangeMetres);
        double max = others.stream().mapToDouble(Double::doubleValue).max().orElse(current.tideRangeMetres);
        return String.format(Locale.UK, "The other %d run%s in this window ranged %.1f–%.1f m.",
                others.size(), others.size() == 1 ? "" : "s", min, max);
    }

    /**
     * Nearest-rank median (the lower of the two middle values for an even count), so a
     * scoreNote's "usual" figure has one fixed definition of "median".
     *
     * @param sortedAscending a non-empty list, ascending order
     */
    private static double medianOf(List<Double> sortedAscending) {
        int index = Math.max(0, (int) Math.ceil(0.5 * sortedAscending.size()) - 1);
        return sortedAscending.get(Math.min(index, sortedAscending.size() - 1));
    }
}
