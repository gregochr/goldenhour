package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.BluebellLocationMetrics;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.BluebellMetrics;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.LocationEntry;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.RegionGroup;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.HotTopicFact;
import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.model.SlotSignals;
import com.gregochr.goldenhour.model.TopicType;
import org.springframework.stereotype.Component;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * Detects bluebell photography hot topics from the Claude {@code BLUEBELL} component scores.
 *
 * <p>Runs only during the configured bluebell season ({@link SeasonalWindow}). For each day in the
 * requested window it scans the BLUEBELL component scores (the 1–5 Claude bluebell ratings written
 * by the nightly pipeline's dual-write) through the {@link SlotSignalReader} — only bluebell
 * sites carry a {@code scores().bluebell()}, so the read self-selects them. When the best rating is
 * &ge; {@value #HOT_TOPIC_THRESHOLD} a {@link HotTopic} is emitted. Makes no external API calls — a
 * purely read-only consumer of already-persisted data.
 *
 * <p>⚠️ <b>Bluebell is the named exception to the "record conditions for every place" change (Phase
 * 1, owner decision 2026-09-30).</b> That change made {@code slot_atmosphere} readings (dust,
 * snow, surge) available for every candidate whose weather was fetched, triaged-out and
 * Gate-4-stood-down candidates included. Bluebell reads {@code forecast_score}, not
 * {@code slot_atmosphere} — a genuinely Claude-scored component with no deterministic
 * substitute for the display rating — so this detector is UNCHANGED by that phase and continues to
 * report only where a slot was actually rated. Unlike cloud inversion (the other
 * {@code forecast_score}-backed detector, whose own deterministic substitute is planned separately
 * as Phase 2), bluebell has no such substitute planned at all: it stays scored-only by design.
 *

 * <p><b>Slot read model.</b> Like every slot-signal detector, this reads through the unified
 * {@link SlotSignalReader} rather than a table directly. It previously read {@code forecast_score}
 * BLUEBELL rows via its own repository; routing it through the reader keeps all slot-signal
 * detectors on one read path. The thresholds are the 0–10 condition score remapped onto the 1–5
 * Claude rubric (1=forget it … 5=drop everything), preserving the original selectivity:
 * <ul>
 *   <li>{@code HOT_TOPIC_THRESHOLD} 6/10 → 3/5 (a workable bluebell morning worth surfacing)</li>
 *   <li>{@code EXPANDED_DETAIL_THRESHOLD} 5/10 → 2/5 (broader context in the expanded card)</li>
 *   <li>high priority 8/10 → 4/5; quality label 9/10 → 5 (Excellent), 7/10 → 4 (Good)</li>
 * </ul>
 */
@Component
public class BluebellHotTopicStrategy implements HotTopicStrategy {

    /** Minimum bluebell rating (1–5) to surface as a hot topic — 6/10 remapped. */
    private static final int HOT_TOPIC_THRESHOLD = 3;

    /** Minimum bluebell rating (1–5) for a location to appear in expanded detail — 5/10 remapped. */
    private static final int EXPANDED_DETAIL_THRESHOLD = 2;

    /** Rating (1–5) at or above which the hot topic is high priority — 8/10 remapped. */
    private static final int HIGH_PRIORITY_THRESHOLD = 4;

    /** Maximum number of region names to include in the detail string. */
    private static final int MAX_REGIONS = 2;

    /** Minimum number of top-rated sites before the breadth fact is worth showing. */
    private static final int MIN_SITES_FOR_BREADTH_FACT = 2;

    private static final String BLUEBELL_DESCRIPTION =
            "Bluebell season runs mid-April to mid-May. We score mist, wind, light and"
                    + " recent rain to find the best mornings for woodland and"
                    + " open-fell bluebell photography — assuming the flowers are in bloom.";

    /** The italic "how to shoot it" cue on the enriched fact line. */
    private static final String BLUEBELL_NOTE =
            "still, misty mornings diffuse the low sun — before wind and harsh light";

    private final SlotSignalReader slotSignalReader;
    private final SeasonalWindow bluebellSeason;
    private final SolarEventFreshness freshness;

    /**
     * Constructs a {@code BluebellHotTopicStrategy}.
     *
     * @param slotSignalReader the unified slot read model (BLUEBELL component scores)
     * @param bluebellSeason       the configured bluebell season window
     * @param freshness            shared filter dropping sunrise/sunset events already past
     */
    public BluebellHotTopicStrategy(SlotSignalReader slotSignalReader,
            SeasonalWindow bluebellSeason, SolarEventFreshness freshness) {
        this.slotSignalReader = slotSignalReader;
        this.bluebellSeason = bluebellSeason;
        this.freshness = freshness;
    }

    /**
     * {@inheritDoc}
     *
     * <p>Returns an empty list immediately if today is outside bluebell season or if
     * no bluebell locations are configured. Otherwise emits one {@link HotTopic} per
     * day where the best Claude bluebell rating is &ge; {@value #HOT_TOPIC_THRESHOLD}
     * across any enabled bluebell location.
     */
    @Override
    public List<HotTopic> detect(LocalDate fromDate, LocalDate toDate) {
        return detect(fromDate, toDate,
                HotTopicInputs.ofSlotSignals(() -> slotSignalReader.read(fromDate, toDate)));
    }

    @Override
    public List<HotTopic> detect(LocalDate fromDate, LocalDate toDate,
            HotTopicInputs inputs) {
        if (!bluebellSeason.isActive(fromDate)) {
            return List.of();
        }

        List<SlotSignals> bluebellSignals = freshBluebellSignals(inputs);
        if (bluebellSignals.isEmpty()) {
            return List.of();
        }

        Map<LocalDate, List<SlotSignals>> byDate = groupByDate(bluebellSignals);

        List<HotTopic> topics = new ArrayList<>();
        for (LocalDate date = fromDate; !date.isAfter(toDate); date = date.plusDays(1)) {
            if (!bluebellSeason.isActive(date)) {
                continue;
            }
            List<SlotSignals> dayScores = byDate.getOrDefault(date, List.of());
            if (dayScores.isEmpty()) {
                continue;
            }
            HotTopic topic = topicForDay(date, fromDate, dayScores);
            if (topic != null) {
                topics.add(topic);
            }
        }

        return topics;
    }

    /**
     * The bluebell-scored, not-yet-past slot composites of the window.
     *
     * @param inputs the detection inputs
     * @return composites with a non-null bluebell score that are still ahead
     */
    private List<SlotSignals> freshBluebellSignals(HotTopicInputs inputs) {
        // Only bluebell sites carry a BLUEBELL component score, so filtering the slot composites
        // to a non-null bluebell score self-selects them (no separate location lookup needed).
        return inputs.slotSignals().stream()
                .filter(s -> s.scores().bluebell() != null)
                .filter(s -> freshness.isAhead(s.location(), s.date(), s.eventType()))
                .toList();
    }

    /**
     * Groups composites by date, preserving first-seen order.
     *
     * @param bluebellSignals the bluebell-scored composites
     * @return the composites keyed by date
     */
    private static Map<LocalDate, List<SlotSignals>> groupByDate(List<SlotSignals> bluebellSignals) {
        // A location may have a SUNRISE and a SUNSET composite on the same day;
        // the per-day best naturally takes the higher rating.
        Map<LocalDate, List<SlotSignals>> byDate = new LinkedHashMap<>();
        for (SlotSignals s : bluebellSignals) {
            byDate.computeIfAbsent(s.date(), d -> new ArrayList<>()).add(s);
        }
        return byDate;
    }

    /**
     * Builds the day's hot topic when its best rating reaches the threshold.
     *
     * @param date      the day
     * @param fromDate  the window start (reference for the day label)
     * @param dayScores the day's bluebell-scored composites (non-empty)
     * @return the topic, or null when the best rating is below the threshold
     */
    private HotTopic topicForDay(LocalDate date, LocalDate fromDate, List<SlotSignals> dayScores) {
        SlotSignals best = dayScores.stream()
                .max(Comparator.comparingInt(BluebellHotTopicStrategy::bluebellScore))
                .orElse(null);
        if (best == null || best.scores().bluebell() == null
                || best.scores().bluebell() < HOT_TOPIC_THRESHOLD) {
            return null;
        }

        int bestScore = best.scores().bluebell();
        String bestSummary = best.scores().bluebellSummary();

        List<String> topRegions = topRegions(dayScores);

        String dayLabel = formatDayLabel(date, fromDate);
        String detail = (bestSummary != null ? bestSummary + " " : "") + dayLabel;

        int priority = bestScore >= HIGH_PRIORITY_THRESHOLD ? 1 : 3;

        ExpandedHotTopicDetail expandedDetail = buildExpandedDetail(dayScores, bestScore);

        HotTopic topic = new HotTopic(
                TopicType.BLUEBELL.name(),
                "Bluebell conditions",
                detail,
                date,
                priority,
                "BLUEBELL",
                topRegions,
                BLUEBELL_DESCRIPTION,
                expandedDetail);
        return topic.withScience(buildFacts(dayScores, bestScore), BLUEBELL_NOTE)
                .withLocations(qualifyingWoods(dayScores, topRegions));
    }

    /**
     * The up-to-{@value #MAX_REGIONS} distinct regions of the qualifying composites, best rating first.
     *
     * @param dayScores the day's bluebell-scored composites
     * @return the kept region names
     */
    private static List<String> topRegions(List<SlotSignals> dayScores) {
        return dayScores.stream()
                .filter(s -> s.scores().bluebell() != null
                        && s.scores().bluebell() >= HOT_TOPIC_THRESHOLD)
                .sorted(Comparator.comparingInt(
                        BluebellHotTopicStrategy::bluebellScore).reversed())
                .map(s -> s.location() != null && s.location().getRegion() != null
                        ? s.location().getRegion().getName() : null)
                .filter(Objects::nonNull)
                .distinct()
                .limit(MAX_REGIONS)
                .toList();
    }

    /**
     * The exact woods to ring for the day: bluebell locations whose rating at either event reaches
     * {@value #HOT_TOPIC_THRESHOLD}, restricted to the topic's kept regions so the region-scope
     * filter and the rings agree. Distinct names, best rating first, then name.
     *
     * @param dayScores  all bluebell-scored slot composites for the day
     * @param topRegions the regions the topic carries (after the {@value #MAX_REGIONS} cut)
     * @return the qualifying wood names
     */
    private static List<String> qualifyingWoods(List<SlotSignals> dayScores, List<String> topRegions) {
        return dayScores.stream()
                .filter(s -> s.scores().bluebell() != null
                        && s.scores().bluebell() >= HOT_TOPIC_THRESHOLD)
                .filter(s -> s.location() != null && s.location().getName() != null
                        && s.location().getRegion() != null
                        && topRegions.contains(s.location().getRegion().getName()))
                .sorted(Comparator.comparingInt(BluebellHotTopicStrategy::bluebellScore).reversed()
                        .thenComparing(s -> s.location().getName()))
                .map(s -> s.location().getName())
                .distinct()
                .toList();
    }

    /**
     * Builds the enriched "science showing" fact line for the bluebell pill. Two honest, backed
     * chips: the best <em>conditions</em> rating (1–5 with its quality label) and, when the good
     * morning is widespread, how many distinct sites reach the high-priority tier. Deliberately
     * carries <b>no bloom percentage or "peak" claim</b> — phenology (whether the flowers are
     * actually out, and how open) is modelled nowhere in the system, so any bloom figure would be
     * fabricated; the pill scores conditions "assuming the flowers are in bloom", never asserts them.
     *
     * @param dayScores all bluebell-scored slot composites for the day
     * @param bestScore the highest rating across all composites (already ≥ threshold)
     * @return the bluebell fact chips
     */
    private List<HotTopicFact> buildFacts(List<SlotSignals> dayScores, int bestScore) {
        List<HotTopicFact> facts = new ArrayList<>();
        facts.add(HotTopicFact.metric("conditions",
                bestScore + "/5 · " + deriveQualityLabel(bestScore).toLowerCase(Locale.UK)));

        long topSites = dayScores.stream()
                .filter(s -> s.scores().bluebell() != null
                        && s.scores().bluebell() >= HIGH_PRIORITY_THRESHOLD)
                .map(s -> s.location() != null ? s.location().getName() : null)
                .filter(Objects::nonNull)
                .distinct()
                .count();
        if (topSites >= MIN_SITES_FOR_BREADTH_FACT) {
            facts.add(new HotTopicFact(null, topSites + " sites scoring 4+/5", null, false, true));
        }
        return facts;
    }

    /**
     * Builds the expanded detail for a BLUEBELL hot topic from all BLUEBELL rows for a single day.
     *
     * <p>Groups locations by region, sorted by rating descending within each region.
     * Locations with rating &ge; {@value #EXPANDED_DETAIL_THRESHOLD} are included (broader than the
     * topic threshold).
     *
     * @param dayScores all bluebell-scored slot composites for the day
     * @param bestScore the highest rating across all composites
     * @return populated expanded detail
     */
    private ExpandedHotTopicDetail buildExpandedDetail(
            List<SlotSignals> dayScores, int bestScore) {

        Map<String, List<SlotSignals>> byRegion = dayScores.stream()
                .filter(s -> s.scores().bluebell() != null
                        && s.scores().bluebell() >= EXPANDED_DETAIL_THRESHOLD
                        && s.location() != null
                        && s.location().getRegion() != null)
                .collect(Collectors.groupingBy(
                        s -> s.location().getRegion().getName(),
                        LinkedHashMap::new,
                        Collectors.toList()));

        int scoringLocationCount = 0;
        List<RegionGroup> regionGroups = new ArrayList<>();

        for (Map.Entry<String, List<SlotSignals>> entry : byRegion.entrySet()) {
            List<SlotSignals> regionScores = entry.getValue().stream()
                    .sorted(Comparator.comparingInt(
                            BluebellHotTopicStrategy::bluebellScore).reversed())
                    .toList();

            List<LocationEntry> locations = new ArrayList<>();
            boolean firstInRegion = true;
            for (SlotSignals s : regionScores) {
                int score = s.scores().bluebell();
                LocationEntity loc = s.location();
                String exposure = loc.getBluebellExposure() != null
                        ? loc.getBluebellExposure().name() : null;
                String locationType = formatExposure(exposure);
                String badge = firstInRegion ? "Best" : null;
                firstInRegion = false;

                locations.add(new LocationEntry(
                        loc.getName(), locationType, badge,
                        new BluebellLocationMetrics(score, exposure, s.scores().bluebellSummary()),
                        null));
                scoringLocationCount++;
            }

            regionGroups.add(new RegionGroup(entry.getKey(), null, null, null, locations));
        }

        String qualityLabel = deriveQualityLabel(bestScore);

        return new ExpandedHotTopicDetail(
                regionGroups,
                new BluebellMetrics(bestScore, qualityLabel, scoringLocationCount),
                null);
    }

    /**
     * Null-safe bluebell-score extractor for sorting/maxing composites (treats absent as 0).
     *
     * @param signals the slot composite
     * @return the bluebell score, or 0 if absent
     */
    private static int bluebellScore(SlotSignals signals) {
        return signals.scores().bluebell() != null ? signals.scores().bluebell() : 0;
    }

    /**
     * Returns a human-readable quality label from a bluebell rating (1–5).
     *
     * @param score bluebell rating (1–5)
     * @return quality label
     */
    static String deriveQualityLabel(int score) {
        if (score >= 5) {
            return "Excellent";
        }
        if (score >= 4) {
            return "Good";
        }
        return "Fair";
    }

    /**
     * Formats a bluebell exposure enum value as a display label.
     *
     * @param exposure enum name, e.g. "WOODLAND" or "OPEN_FELL"
     * @return display label, e.g. "Woodland" or "Open fell"
     */
    private String formatExposure(String exposure) {
        if (exposure == null) {
            return null;
        }
        return switch (exposure) {
            case "WOODLAND" -> "Woodland";
            case "OPEN_FELL" -> "Open fell";
            default -> exposure;
        };
    }

    /**
     * Whether a word is one of the day labels {@link #formatDayLabel} writes at the end of a topic's
     * {@code detail}: "today", "tomorrow", or a full UK weekday name.
     *
     * @param word the candidate (may be null)
     * @return true when it is a day label
     */
    static boolean isDayLabel(String word) {
        if (word == null) {
            return false;
        }
        if ("today".equals(word) || "tomorrow".equals(word)) {
            return true;
        }
        for (DayOfWeek dow : DayOfWeek.values()) {
            if (dow.getDisplayName(TextStyle.FULL, Locale.UK).equals(word)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Returns a human-readable day label relative to {@code today}.
     *
     * @param date  the day to label
     * @param today the reference date
     * @return "today", "tomorrow", or the full day name (e.g. "Wednesday")
     */
    private String formatDayLabel(LocalDate date, LocalDate today) {
        if (date.equals(today)) {
            return "today";
        }
        if (date.equals(today.plusDays(1))) {
            return "tomorrow";
        }
        DayOfWeek dow = date.getDayOfWeek();
        return dow.getDisplayName(TextStyle.FULL, Locale.UK);
    }
}
