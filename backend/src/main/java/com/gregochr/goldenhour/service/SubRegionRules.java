package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.AreaEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.SubRegionLocationRow;
import com.gregochr.goldenhour.model.SubRegionState;
import com.gregochr.goldenhour.util.ForecastHorizon;
import com.gregochr.goldenhour.util.GeoUtils;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The pure rules behind {@link UserSubRegionService}: the change-rule dates, a reader's standing, the shape of a
 * requested pick set, and the option and suggestion views. No repository, clock or transaction is touched here,
 * so every branch is testable with plain values.
 */
final class SubRegionRules {

    /** How many example location names an option carries. */
    private static final int EXAMPLE_COUNT = 2;

    private SubRegionRules() {
    }

    /**
     * A reader's status and the one date it carries.
     *
     * @param status      one of the {@link SubRegionState} status constants
     * @param freeUntil   the last free day, for {@code FREE_UNTIL}
     * @param lockedUntil the first unlocked day, for {@code LOCKED}
     */
    record Standing(String status, LocalDate freeUntil, LocalDate lockedUntil) {
    }

    /**
     * What a save made today would set, so the client never does date arithmetic (backend-heavy).
     *
     * @param freeUntilIfChosenToday   the grace end a first choice made today would set, or null
     * @param nextChangeOnIfSavedToday the first day a swap would be allowed after a save today, or null
     */
    record SaveOutlook(LocalDate freeUntilIfChosenToday, LocalDate nextChangeOnIfSavedToday) {
    }

    /**
     * The first UK civil date a swap is allowed: {@code max(graceUntil + 1, changedOn + lockDays)}.
     *
     * @param graceUntil the last free day, or null if none started
     * @param changedAt  the last stamp (UTC wall clock), or null
     * @param lockDays   the lock length
     * @return the date, or null when neither input constrains it
     */
    static LocalDate nextChangeOn(LocalDate graceUntil, LocalDateTime changedAt, int lockDays) {
        LocalDate afterGrace = graceUntil == null ? null : graceUntil.plusDays(1);
        LocalDate afterLock = changedAt == null
                ? null : ForecastHorizon.civilDate(changedAt.toInstant(ZoneOffset.UTC)).plusDays(lockDays);
        if (afterGrace == null) {
            return afterLock;
        }
        if (afterLock == null) {
            return afterGrace;
        }
        return afterGrace.isAfter(afterLock) ? afterGrace : afterLock;
    }

    /**
     * Whether a swap is still refused on {@code today}.
     *
     * @param nextChangeOn the first unlocked day, or null
     * @param today        the UK civil date
     * @return true when {@code today} is before {@code nextChangeOn}
     */
    static boolean isLocked(LocalDate nextChangeOn, LocalDate today) {
        return nextChangeOn != null && today.isBefore(nextChangeOn);
    }

    /**
     * Whether {@code today} falls inside a started grace period.
     *
     * @param graceUntil the last free day, or null if none started
     * @param today      the UK civil date
     * @return true when a grace period exists and has not ended
     */
    static boolean inGrace(LocalDate graceUntil, LocalDate today) {
        return graceUntil != null && !today.isAfter(graceUntil);
    }

    /**
     * The status a reader is in, from role, pick count and dates: the one definition every view shares.
     *
     * @param lite       whether the reader is a Lite account
     * @param pickCount  how many picks they hold
     * @param graceUntil the last free day, or null
     * @param changedAt  the last change stamp, or null
     * @param today      the UK civil date
     * @param lockDays   the lock length
     * @return the standing
     */
    static Standing standing(boolean lite, int pickCount, LocalDate graceUntil, LocalDateTime changedAt,
            LocalDate today, int lockDays) {
        if (!lite) {
            return new Standing(SubRegionState.NOT_APPLICABLE, null, null);
        }
        if (pickCount == 0) {
            return new Standing(SubRegionState.FIRST_CHOICE, null, null);
        }
        if (inGrace(graceUntil, today)) {
            return new Standing(SubRegionState.FREE_UNTIL, graceUntil, null);
        }
        LocalDate next = nextChangeOn(graceUntil, changedAt, lockDays);
        if (isLocked(next, today)) {
            return new Standing(SubRegionState.LOCKED, null, next);
        }
        return new Standing(SubRegionState.OPEN, null, null);
    }

    /**
     * The dates a save made now would set, for a reader in {@code status}.
     *
     * @param status     the reader's status
     * @param graceUntil the last free day, or null
     * @param today      the UK civil date
     * @param now        the UTC wall-clock time of the save
     * @param graceDays  the grace length
     * @param lockDays   the lock length
     * @return the outlook; both dates are null when neither applies
     */
    static SaveOutlook saveOutlook(String status, LocalDate graceUntil, LocalDate today, LocalDateTime now,
            int graceDays, int lockDays) {
        boolean graceEnded = graceUntil != null && today.isAfter(graceUntil);
        boolean firstChoice = SubRegionState.FIRST_CHOICE.equals(status);
        if (firstChoice && !graceEnded) {
            return new SaveOutlook(graceUntil != null ? graceUntil : today.plusDays(graceDays - 1L), null);
        }
        if (SubRegionState.OPEN.equals(status) || SubRegionState.FREE_UNTIL.equals(status)
                || (firstChoice && graceEnded)) {
            return new SaveOutlook(null, nextChangeOn(graceUntil, now, lockDays));
        }
        return new SaveOutlook(null, null);
    }

    /**
     * Checks the shape of a requested set (not empty unless allowed, no null, no repeat, within the limit) and
     * returns it in request order.
     *
     * @param areaIds    the requested ids
     * @param limit      the pick limit
     * @param allowEmpty whether an empty list is allowed
     * @return the distinct ids, in request order
     * @throws IllegalArgumentException if the shape is wrong (HTTP 400)
     */
    static Set<Long> uniqueIds(List<Long> areaIds, int limit, boolean allowEmpty) {
        if (areaIds == null || (areaIds.isEmpty() && !allowEmpty)) {
            throw new IllegalArgumentException("Choose at least one sub-region");
        }
        Set<Long> unique = new LinkedHashSet<>();
        for (Long areaId : areaIds) {
            if (areaId == null) {
                throw new IllegalArgumentException("A sub-region id must not be null");
            }
            if (!unique.add(areaId)) {
                throw new IllegalArgumentException("Each sub-region may be chosen only once");
            }
        }
        if (unique.size() > limit) {
            throw new IllegalArgumentException("Choose at most " + limit + " sub-region" + (limit == 1 ? "" : "s"));
        }
        return unique;
    }

    /**
     * The sub-regions grouped by region, regions and options sorted by name, each option with its member count and
     * example names.
     *
     * @param subRegions    every sub-region
     * @param membersByArea the enabled members of each sub-region
     * @return the options by region
     */
    static List<SubRegionState.RegionOptions> optionsOf(List<AreaEntity> subRegions,
            Map<Long, List<SubRegionLocationRow>> membersByArea) {
        Map<Long, List<AreaEntity>> byRegion = new LinkedHashMap<>();
        List<AreaEntity> sorted = subRegions.stream()
                .filter(a -> a.getRegion() != null)
                .sorted(Comparator.comparing((AreaEntity a) -> a.getRegion().getName(),
                        String.CASE_INSENSITIVE_ORDER).thenComparing(AreaEntity::getName,
                        String.CASE_INSENSITIVE_ORDER))
                .toList();
        for (AreaEntity area : sorted) {
            byRegion.computeIfAbsent(area.getRegion().getId(), id -> new ArrayList<>()).add(area);
        }
        List<SubRegionState.RegionOptions> out = new ArrayList<>();
        for (List<AreaEntity> group : byRegion.values()) {
            RegionEntity region = group.get(0).getRegion();
            List<SubRegionState.Option> options = group.stream().map(area -> {
                List<SubRegionLocationRow> members = membersByArea.getOrDefault(area.getId(), List.of());
                List<String> examples = members.stream().map(SubRegionLocationRow::name)
                        .sorted(String.CASE_INSENSITIVE_ORDER).limit(EXAMPLE_COUNT).toList();
                return new SubRegionState.Option(area.getId(), area.getName(), members.size(), examples);
            }).toList();
            out.add(new SubRegionState.RegionOptions(region.getId(), region.getName(), options));
        }
        return out;
    }

    /**
     * The {@code limit} sub-regions whose member centroid is nearest home; sub-regions with no members skip.
     *
     * @param subRegions    every sub-region
     * @param membersByArea the enabled members of each sub-region
     * @param homeLat       home latitude
     * @param homeLon       home longitude
     * @param limit         how many to suggest
     * @return the nearest sub-region ids, nearest first, ties by name
     */
    static List<Long> nearestToHome(List<AreaEntity> subRegions,
            Map<Long, List<SubRegionLocationRow>> membersByArea, double homeLat, double homeLon, int limit) {
        record Scored(Long areaId, String name, double miles) {
        }
        List<Scored> scored = new ArrayList<>();
        for (AreaEntity area : subRegions) {
            List<SubRegionLocationRow> members = membersByArea.getOrDefault(area.getId(), List.of());
            if (members.isEmpty()) {
                continue;
            }
            double lat = members.stream().mapToDouble(SubRegionLocationRow::lat).average().orElseThrow();
            double lon = members.stream().mapToDouble(SubRegionLocationRow::lon).average().orElseThrow();
            scored.add(new Scored(area.getId(), area.getName(), GeoUtils.distanceMiles(homeLat, homeLon, lat, lon)));
        }
        return scored.stream()
                .sorted(Comparator.comparingDouble(Scored::miles).thenComparing(Scored::name))
                .limit(limit)
                .map(Scored::areaId)
                .toList();
    }

    /**
     * The name of a sub-region's region.
     *
     * @param area the sub-region
     * @return the region name, or null when it has none
     */
    static String regionName(AreaEntity area) {
        return area.getRegion() == null ? null : area.getRegion().getName();
    }
}
