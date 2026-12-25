package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.LocationEntry;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.RegionGroup;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.TideLocationMetrics;
import com.gregochr.goldenhour.model.ExpandedHotTopicDetail.TideMetrics;
import com.gregochr.goldenhour.model.TideRunDay;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * What {@link KingTideHotTopicStrategy} and {@link SpringTideHotTopicStrategy} share: finding a day's tidal
 * slot, the solar events still ahead, the run rows, the alignment sentence and the expanded card. The name a
 * run goes by is not decided here: that is each strategy's question of the moon.
 */
final class TideTopicSupport {

    private TideTopicSupport() {
    }

    /**
     * The first slot on this day carrying a tide worth a card, on <b>either</b> axis.
     *
     * <p>Shared by both strategies, because "is there a tide here" and "what is it called" are now
     * separate questions. This answers the first from the day's own data; the second is answered
     * once per date by {@link LunarPhaseService#nearestSyzygyIsPerigean}, so that a run cannot
     * change its name partway through.
     *
     * <p>A slot qualifies on the moon (syzygy, whether or not perigean) or on the water (this port's
     * own spring threshold). The second is what carries a run past the two or three dates the lunar
     * window recognises — the age of the tide — and is the arm whose absence emptied the Plan tab.
     *
     * @param day the briefing day to scan
     * @return the first tidal slot, or null when the day carries none
     */
    static BriefingSlot.TideInfo findTidalSlot(BriefingDay day) {
        for (BriefingEventSummary event : day.eventSummaries()) {
            for (BriefingRegion region : event.regions()) {
                for (BriefingSlot slot : region.slots()) {
                    if (isTidal(slot.tide())) {
                        return slot.tide();
                    }
                }
            }
            for (BriefingSlot slot : event.unregioned()) {
                if (isTidal(slot.tide())) {
                    return slot.tide();
                }
            }
        }
        return null;
    }

    /**
     * Whether this slot carries a tide worth a card — syzygy on the lunar axis, or water above this
     * port's own spring threshold on the measured one. Deliberately says nothing about king versus
     * spring: that is the run's property, not the slot's.
     */
    static boolean isTidal(BriefingSlot.TideInfo tide) {
        return tide != null
                && (tide.lunarTideType() == LunarTideType.SPRING_TIDE
                        || tide.lunarTideType() == LunarTideType.KING_TIDE
                        || tide.heightAboveSpringThreshold());
    }

    /**
     * Returns the solar event types on this date whose event has not yet passed, judged from a
     * representative coastal location's sunrise/sunset. Shared by the king-tide and spring-tide
     * detectors so both surface a tide only on solar events the photographer can still shoot. A
     * null representative (no coastal locations) cannot be placed, so both events are treated as
     * ahead rather than suppressing the topic.
     *
     * @param date           the date to check
     * @param representative a coastal location whose horizon times the events, or null
     * @param freshness      the shared solar-event freshness filter
     * @return the still-ahead event types (may be empty)
     */
    static Set<TargetType> nonExpiredEvents(LocalDate date, LocationEntity representative,
            SolarEventFreshness freshness) {
        Set<TargetType> result = EnumSet.noneOf(TargetType.class);
        if (representative == null) {
            result.add(TargetType.SUNRISE);
            result.add(TargetType.SUNSET);
            return result;
        }
        if (freshness.isAhead(representative, date, TargetType.SUNRISE)) {
            result.add(TargetType.SUNRISE);
        }
        if (freshness.isAhead(representative, date, TargetType.SUNSET)) {
            result.add(TargetType.SUNSET);
        }
        return result;
    }

    /**
     * Builds expanded detail with coastal locations grouped by region.
     *
     * @param coastalLocations     all enabled coastal locations
     * @param tidalClassification  "King tide" or "Spring tide"
     * @param lunarPhase           current moon phase name
     * @param alignmentCounts      tide alignment counts by target type
     * @return populated expanded detail
     */
    static ExpandedHotTopicDetail buildExpandedDetail(List<LocationEntity> coastalLocations,
            String tidalClassification, String lunarPhase,
            Map<TargetType, Long> alignmentCounts) {
        Map<String, List<LocationEntity>> byRegion = coastalLocations.stream()
                .filter(loc -> loc.getRegion() != null)
                .collect(Collectors.groupingBy(
                        loc -> loc.getRegion().getName(),
                        LinkedHashMap::new,
                        Collectors.toList()));

        List<RegionGroup> regionGroups = new ArrayList<>();
        for (Map.Entry<String, List<LocationEntity>> entry
                : byRegion.entrySet().stream()
                    .sorted(Map.Entry.comparingByKey())
                    .toList()) {
            List<LocationEntry> locations = entry.getValue().stream()
                    .sorted(Comparator.comparing(LocationEntity::getName))
                    .map(loc -> {
                        String tidePreference = loc.getTideType() != null
                                && !loc.getTideType().isEmpty()
                                ? loc.getTideType().iterator().next().name() : null;
                        return new LocationEntry(
                                loc.getName(), "Coastal", null, null,
                                new TideLocationMetrics(tidePreference));
                    })
                    .toList();
            regionGroups.add(new RegionGroup(
                    entry.getKey(), null, null, null, locations));
        }

        int sunriseCount = alignmentCounts
                .getOrDefault(TargetType.SUNRISE, 0L).intValue();
        int sunsetCount = alignmentCounts
                .getOrDefault(TargetType.SUNSET, 0L).intValue();

        return new ExpandedHotTopicDetail(
                regionGroups, null,
                new TideMetrics(tidalClassification, lunarPhase,
                        sunriseCount, sunsetCount));
    }

    /**
     * The distinct region names of the coastal locations, in the order first met.
     *
     * @param locations the coastal locations
     * @return region names, leaving out locations with no region
     */
    static List<String> extractRegionNames(List<LocationEntity> locations) {
        return locations.stream()
                .map(LocationEntity::getRegion)
                .filter(Objects::nonNull)
                .map(RegionEntity::getName)
                .distinct()
                .toList();
    }

    /**
     * The drill-down's per-event tallies, from the run's geometry rather than from
     * {@code forecast_evaluation.tide_aligned}.
     *
     * <p>Fed from the same measurement as the headline so the panel cannot disagree with the
     * sentence that opened it. Under the old source the drill-down showed {@code 0} and {@code 0}
     * beneath a headline stating the tide aligned — the contradiction simply one level down.
     *
     * <p>Events already past are dropped, matching the headline's own rule: a tally for a sunrise
     * that has been and gone is not a reason to go anywhere.
     *
     * @param day        this date's run row, or null when no curve could be derived
     * @param nonExpired the solar event types still ahead on this date
     * @return counts by event, empty when nothing could be measured
     */
    static Map<TargetType, Long> rosterCounts(TideRunDay day, Set<TargetType> nonExpired) {
        Map<TargetType, Long> counts = new EnumMap<>(TargetType.class);
        if (day == null || day.roster() == null) {
            return counts;
        }
        if (nonExpired.contains(TargetType.SUNRISE)) {
            counts.put(TargetType.SUNRISE, (long) day.roster().sunriseAligned());
        }
        if (nonExpired.contains(TargetType.SUNSET)) {
            counts.put(TargetType.SUNSET, (long) day.roster().sunsetAligned());
        }
        return counts;
    }

    /**
     * The scope clause — "at 47 of 61 coastal locations" — or empty when there is nothing to scope.
     *
     * <p><b>The denominator is the coastal roster, not the measured subset.</b> They differ whenever
     * a coastal location has no stored extremes for the day, and an aligned card saying "of 52"
     * beside the same run's unaligned card saying "· 61 coastal locations" is two totals for one
     * roster — the exact class of self-contradiction this work exists to remove. Using the roster
     * keeps a single total on screen; the cost is that an unmeasured location is counted as not
     * aligned, which understates the fraction. That is the safe direction: it never claims more
     * agreement than was measured.
     *
     * @param day          the run row
     * @param coastalCount the coastal roster size, as the rest of the pill states it
     * @return the scope clause, or an empty string
     */
    static String rosterScope(TideRunDay day, int coastalCount) {
        TideRunDay.RosterAlignment roster = day.roster();
        if (roster == null || coastalCount == 0) {
            return "";
        }
        int aligned = Math.min(roster.alignedWith(day.alignedEvent()), coastalCount);
        return aligned == 0 ? "" : " at " + aligned + " of " + coastalCount
                + (coastalCount == 1 ? " coastal location" : " coastal locations");
    }

    /**
     * The detail line's alignment segment, taken from the day's own run row — the same geometry the
     * chart directly beneath it draws.
     *
     * <p><b>This used to be a different measurement entirely, and the card contradicted itself.</b>
     * The segment was a SQL count of {@code forecast_evaluation} rows whose {@code tide_aligned}
     * flag was set, and that flag does not mean "high water lands near the light" — it means the
     * tide <em>state</em> matched that location's own {@link com.gregochr.goldenhour.entity.TideType}
     * preference, inside a window sized as half the blue+golden hour span. So a king high water 39
     * minutes before sunrise counted for nothing at every location configured to shoot low water,
     * which on a king tide is most of them, and the pill read "no tide alignments" directly above a
     * chart stating {@code HW 04:58 · 39m before sunrise} and an editorial line that only renders on
     * an aligned day. Worse, the count could not distinguish "no location aligned" from "no rows
     * were written for this date" — and {@code forecast_evaluation} is now largely a triage table —
     * so missing data rendered as a positive claim about the tide.
     *
     * <p>A null run row is therefore answered with silence rather than a denial: no geometry means
     * nothing to say, and {@link #detailLine} drops the segment.
     *
     * <p>Alignment with an event that has already passed is not advertised as a reason to go, but
     * neither is it denied — it gets its own {@code passed} wording. Collapsing it onto
     * {@code unaligned} would print "no tide alignment" above a chart still drawing that morning's
     * high water 39 minutes before sunrise, complete with the editorial line that renders only on an
     * aligned day: the same contradiction this method was written to remove, one branch further on.
     * The caller's {@code nonExpired} set is what distinguishes them, one event at a time.
     *
     * @param day        this date's run row, or null when no curve could be derived
     * @param nonExpired the solar event types still ahead on this date
     * @param unaligned  wording for a day whose water misses the light, or null for silence
     * @param passed     wording for an alignment that has already happened, or null for silence
     * @return the alignment segment, or null when nothing may be claimed
     */
    static KingTideHotTopicStrategy.Alignment alignmentInfo(TideRunDay day, Set<TargetType> nonExpired,
            String unaligned, String passed, int coastalCount) {
        if (day == null) {
            return new KingTideHotTopicStrategy.Alignment(null, false);
        }
        if (day.alignedEvent() == null) {
            return new KingTideHotTopicStrategy.Alignment(unaligned, false);
        }
        TargetType alignedWith = "sunrise".equals(day.alignedEvent())
                ? TargetType.SUNRISE : TargetType.SUNSET;
        if (!nonExpired.contains(alignedWith)) {
            return new KingTideHotTopicStrategy.Alignment(passed, false);
        }
        String scope = rosterScope(day, coastalCount);
        return new KingTideHotTopicStrategy.Alignment(
                "tide aligned with " + day.alignedEvent() + scope, !scope.isEmpty());
    }

    /**
     * The single-day detail line of either tide pill: {@code [alignment] · N coastal locations}. The day is
     * carried by the pill's timing lead, so the line states only the condition.
     *
     * <p>Null text is silence, not a denial. The unaligned wording is supplied by the caller (see
     * {@link #alignmentInfo}), so null reaches here only when no tide curve could be derived at all, and a
     * denial would then be a claim about the tide built from the absence of data about it. An aligned segment
     * already names the roster size, so appending it again would say "of 61 ... 61 coastal locations".
     *
     * @param alignment    the alignment segment, whose text may be null to omit it entirely
     * @param coastalCount total number of coastal locations
     * @return human-readable detail line
     */
    static String detailLine(KingTideHotTopicStrategy.Alignment alignment, int coastalCount) {
        StringBuilder sb = new StringBuilder();
        if (alignment.text() != null) {
            if (alignment.carriesRosterSize()) {
                return alignment.text();
            }
            sb.append(alignment.text()).append(" \u00b7 ");
        }
        sb.append(coastalCount)
                .append(coastalCount == 1
                        ? " coastal location"
                        : " coastal locations");
        return sb.toString();
    }

    /**
     * Each day's row of the run, stamped with the run's real first and last date.
     *
     * <p>Built from every candidate day, not from the days that survive the caller's solar-freshness
     * filter. A run describes the tide, which does not renumber itself because a sunset has passed:
     * numbering off the survivors made the chip count down through the day (1/4 becoming 1/3 once Monday
     * expired) and could migrate the "peak range" verdict onto a day that is not the run's biggest.
     *
     * @param tideRunBuilder   builds each day's row
     * @param tideRunExtent    states the run's real first and last date
     * @param candidateDates   the run's days inside the window, chronological
     * @param coastalLocations all enabled coastal locations
     * @param king             true for a king run, false for a spring run
     * @param fromDate         first date of the detect window
     * @param toDate           last date of the detect window
     * @return the rows by date, unstamped when no extent could be stated
     */
    static Map<LocalDate, TideRunDay> runRows(TideRunBuilder tideRunBuilder, TideRunExtent tideRunExtent,
            List<LocalDate> candidateDates, List<LocationEntity> coastalLocations, boolean king,
            LocalDate fromDate, LocalDate toDate) {
        Map<LocalDate, TideRunDay> built = tideRunBuilder.build(candidateDates, coastalLocations, king);
        // The run's real extent, stated once from ALL candidates (before the freshness drop) and
        // stamped on every day so the lanes can draw "began earlier" / "continues after".
        TideRunExtent.Extent extent = tideRunExtent.extentOf(
                candidateDates, king, fromDate, toDate, coastalLocations);
        return extent == null ? built : stamp(built, extent);
    }

    private static Map<LocalDate, TideRunDay> stamp(Map<LocalDate, TideRunDay> built,
            TideRunExtent.Extent extent) {
        Map<LocalDate, TideRunDay> stamped = new LinkedHashMap<>();
        built.forEach((date, day) -> stamped.put(date,
                day == null ? null : day.withRunExtent(extent.start(), extent.end())));
        return stamped;
    }
}
