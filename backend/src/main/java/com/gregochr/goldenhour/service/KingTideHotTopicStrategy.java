package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.TideRunDay;
import com.gregochr.goldenhour.repository.LocationRepository;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Detects King Tide hot topics from the cached briefing triage data.
 *
 * <p>A king tide occurs when a new or full moon coincides with the moon's
 * closest approach to Earth (perigee), producing the strongest tidal forcing.
 * This happens only 5–10 times per year and warrants a high-priority alert
 * for coastal photography.
 *
 * <p>Reads from the briefing cache ({@link BriefingService#getCachedDays()})
 * so that the pill is consistent with what the heatmap grid and Best Bet show.
 * Falls back to empty when no briefing has been generated yet.
 */
@Component
public class KingTideHotTopicStrategy implements HotTopicStrategy {

    private static final String KING_TIDE_DESCRIPTION =
            "King tides occur when a new or full moon coincides with the moon's closest"
                    + " approach to Earth, producing exceptionally large tidal ranges."
                    + " Only happens 5\u201310 times per year — rare dramatic foreground at"
                    + " coastal locations.";

    /**
     * What a king tide day says for itself when <em>neither</em> of its waters reaches the light.
     * Stated rather than left silent because a king tide is worth knowing about either way — the
     * water still covers ground it normally does not.
     */
    static final String KING_UNALIGNED =
            "no tide alignment — but exceptional coastal foreground";

    /**
     * What a king tide day says when its water <em>did</em> line up with the light, but that light
     * has already been and gone. Distinct from {@link #KING_UNALIGNED} because the card still shows
     * the chart, the verdict and the aligned-day editorial line for that alignment — denying it
     * outright would restore the self-contradiction one branch further along.
     */
    static final String KING_ALIGNMENT_PASSED =
            "tide alignment already passed — but exceptional coastal foreground";

    private final BriefingService briefingService;
    private final LocationRepository locationRepository;
    private final SolarEventFreshness freshness;
    private final CoastalTideFactsBuilder coastalTideFactsBuilder;
    private final TideRunBuilder tideRunBuilder;
    private final TideRunExtent tideRunExtent;
    private final LunarPhaseService lunarPhaseService;

    /**
     * Constructs a {@code KingTideHotTopicStrategy}.
     *
     * @param briefingService              cached briefing data (injected lazily
     *                                     to break circular dependency)
     * @param locationRepository           repository for location lookups
     * @param freshness                    shared filter dropping solar events already past
     * @param coastalTideFactsBuilder      builds the enriched tide + sea-state fact line
     * @param tideRunBuilder               builds each day's row of the multi-day run
     * @param tideRunExtent                states each run's real first and last date
     * @param lunarPhaseService            decides which run a date belongs to (perigean or not)
     */
    public KingTideHotTopicStrategy(@Lazy BriefingService briefingService,
            LocationRepository locationRepository,
            SolarEventFreshness freshness,
            CoastalTideFactsBuilder coastalTideFactsBuilder,
            TideRunBuilder tideRunBuilder,
            TideRunExtent tideRunExtent,
            LunarPhaseService lunarPhaseService) {
        this.briefingService = briefingService;
        this.locationRepository = locationRepository;
        this.freshness = freshness;
        this.coastalTideFactsBuilder = coastalTideFactsBuilder;
        this.tideRunBuilder = tideRunBuilder;
        this.tideRunExtent = tideRunExtent;
        this.lunarPhaseService = lunarPhaseService;
    }

    /**
     * {@inheritDoc}
     *
     * <p>Scans the cached briefing days for king tide candidates and emits one topic per date whose
     * sunrise or sunset is still ahead — each dated to that day, with that day's own tide-alignment
     * counts driving both its detail and its expanded card, so a multi-day king tide reads as an
     * adjacent run of day cards. Returns empty when no briefing has been cached yet.
     */
    @Override
    public List<HotTopic> detect(LocalDate fromDate, LocalDate toDate) {
        return detect(fromDate, toDate,
                HotTopicInputs.ofCoastal(locationRepository::findCoastalLocations));
    }

    @Override
    public List<HotTopic> detect(LocalDate fromDate, LocalDate toDate,
            HotTopicInputs inputs) {
        List<BriefingDay> days = briefingService.getCachedDays();
        if (days == null) {
            return List.of();
        }

        // A day belongs to this card when it carries a tide AND the run it belongs to is perigean.
        // Both halves matter: the first is the day's own data, the second is a property of the
        // event, asked once per date so a run cannot change its name partway through.
        //
        // It used to be `findKingTide(d) != null`, i.e. lunarTideType == KING_TIDE, which is only
        // ever true within a day of syzygy. A run is five or six days long, so the tail of a king
        // run fell out of this filter and into the spring one — one physical tide under two names
        // on adjacent cards.
        List<BriefingDay> kingCandidates = days.stream()
                .filter(d -> !d.date().isBefore(fromDate)
                        && !d.date().isAfter(toDate))
                .sorted(Comparator.comparing(BriefingDay::date))
                .filter(d -> findTidalSlot(d) != null)
                .filter(d -> lunarPhaseService.nearestSyzygyIsPerigean(d.date()))
                .toList();

        if (kingCandidates.isEmpty()) {
            return List.of();
        }

        List<LocationEntity> coastalLocations =
                inputs.coastalLocations();
        LocationEntity representative =
                coastalLocations.isEmpty() ? null : coastalLocations.get(0);
        List<String> coastalRegions = TideTopicSupport.extractRegionNames(coastalLocations);

        // Built before the loop because the headline is now derived from it: the sentence and the
        // chart under it are one computation. See TideTopicSupport#alignmentInfo for what they used to be.
        // Built from EVERY king-tide day in the window: see TideTopicSupport#runRows.
        List<LocalDate> candidateDates = kingCandidates.stream().map(BriefingDay::date).toList();
        Map<LocalDate, TideRunDay> run = TideTopicSupport.runRows(tideRunBuilder, tideRunExtent,
                candidateDates, coastalLocations, true, fromDate, toDate);

        List<HotTopic> topics = new ArrayList<>();
        for (BriefingDay candidate : kingCandidates) {
            LocalDate date = candidate.date();
            // Drop days whose sunrise and sunset have both already passed — advance notice only.
            Set<TargetType> nonExpired =
                    TideTopicSupport.nonExpiredEvents(date, representative, freshness);
            if (nonExpired.isEmpty()) {
                continue;
            }
            Alignment alignmentInfo = alignmentInfo(run.get(date), nonExpired,
                    KING_UNALIGNED, KING_ALIGNMENT_PASSED, coastalLocations.size());
            // The same accessor the candidate filter used. Reading it back through findKingTide
            // returns NULL on a run's lagging days — their own lunarTideType is REGULAR, which is
            // exactly why the run-level question exists — and the next line dereferences it.
            BriefingSlot.TideInfo kingTide = findTidalSlot(candidate);
            ExpandedHotTopicDetail expandedDetail = buildExpandedDetail(
                    coastalLocations, "King tide", kingTide.lunarPhase(),
                    rosterCounts(run.get(date), nonExpired));

            HotTopic topic = new HotTopic(
                    "KING_TIDE",
                    "King tide",
                    buildKingTideDetail(alignmentInfo, coastalLocations.size()),
                    date,
                    1,
                    null,
                    coastalRegions,
                    KING_TIDE_DESCRIPTION,
                    expandedDetail)
                    .withLiteDetail(buildKingTideDetail(new Alignment(null, false),
                            coastalLocations.size()));
            CoastalTideFactsBuilder.CoastalScience science =
                    coastalTideFactsBuilder.buildKing(candidate, coastalLocations);
            if (science != null) {
                topic = topic.withScience(science.facts(), science.note());
            }
            topics.add(topic);
        }
        return topics.stream().map(t -> t.withTideRun(run.get(t.date()))).toList();
    }

    /** See {@link TideTopicSupport#rosterCounts}. */
    static Map<TargetType, Long> rosterCounts(TideRunDay day, Set<TargetType> nonExpired) {
        return TideTopicSupport.rosterCounts(day, nonExpired);
    }

    /** See {@link TideTopicSupport#rosterScope}. */
    static String rosterScope(TideRunDay day, int coastalCount) {
        return TideTopicSupport.rosterScope(day, coastalCount);
    }

    /** See {@link TideTopicSupport#alignmentInfo}. */
    static Alignment alignmentInfo(TideRunDay day, Set<TargetType> nonExpired, String unaligned,
            String passed, int coastalCount) {
        return TideTopicSupport.alignmentInfo(day, nonExpired, unaligned, passed, coastalCount);
    }

    /**
     * The detail line's alignment segment and whether it already names the roster size.
     *
     * <p>Carried explicitly rather than inferred from the text. The first cut decided by searching
     * the finished string for {@code " of "}, which makes the sentence's punctuation load-bearing —
     * any future rewording silently duplicates or drops the location count.
     *
     * @param text              the segment, or null to omit it entirely
     * @param carriesRosterSize true when the segment already states "N of M coastal locations"
     */
    record Alignment(String text, boolean carriesRosterSize) {}

    /** See {@link TideTopicSupport#findTidalSlot}. */
    static BriefingSlot.TideInfo findTidalSlot(BriefingDay day) {
        return TideTopicSupport.findTidalSlot(day);
    }

    /** See {@link TideTopicSupport#isTidal}. */
    static boolean isTidal(BriefingSlot.TideInfo tide) {
        return TideTopicSupport.isTidal(tide);
    }

    /**
     * Whether this slot's date is a king tide — <b>a question about the moon, and only the moon</b>.
     *
     * <p>A king tide is a perigean spring: new or full moon coinciding with lunar perigee. It is
     * defined by the configuration that causes it, which is exactly what this pill's own copy
     * describes ("the moon's closest approach to Earth... only 5–10 times per year").
     *
     * <p>This used to also accept {@code tide.heightAboveP95()}, so a high water in the top 5% for
     * its port printed the word "king" with no perigee anywhere in sight. That is labelling by
     * outcome something the copy defines by cause, and the two genuinely come apart: a big spring
     * tide clears P95 without being perigean, and August 2026's did. How big the water actually
     * gets is a real and useful signal — it is simply a different one, and it is surfaced as size
     * rather than as a name.
     */
    private static boolean isPerigeanSpring(BriefingSlot.TideInfo tide) {
        return tide != null && tide.lunarTideType() == LunarTideType.KING_TIDE;
    }

    /** See {@link TideTopicSupport#buildExpandedDetail}. */
    static ExpandedHotTopicDetail buildExpandedDetail(List<LocationEntity> coastalLocations,
            String tidalClassification, String lunarPhase, Map<TargetType, Long> alignmentCounts) {
        return TideTopicSupport.buildExpandedDetail(coastalLocations, tidalClassification, lunarPhase,
                alignmentCounts);
    }

    /**
     * Builds the single-day detail line for a king tide pill. The day is carried by the pill's
     * timing lead, so the detail states only the condition.
     *
     * <p>Format: {@code [alignmentInfo] · N coastal locations}
     *
     * @param alignmentInfo alignment info or {@code null}
     * @param coastalCount  total number of coastal locations
     * @return human-readable detail line
     */
    static String buildKingTideDetail(Alignment alignment, int coastalCount) {
        return TideTopicSupport.detailLine(alignment, coastalCount);
    }

}
