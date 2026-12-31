package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.DriveStatus;
import com.gregochr.goldenhour.model.ReachEntry;

import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The reader's drive to each place, read once per request, and the drive tiers measured over it.
 *
 * <p>The tiers and the in-reach rule are {@code ReachVerdictService}'s: a stored drive is compared with the
 * tier; with none, only a confirmed {@code UNROUTABLE} place is out. {@code NightReachAgreementTest} pins the tiers.
 */
final class NightReach {

    /** The drive tiers in minutes, the same as {@code ReachVerdictService.TIERS}. */
    static final List<Integer> TIERS = List.of(45, 90, 150);

    /** {@code DriveTimeRefreshJob.ROSTER_VISIBILITY_MARGIN}; {@code NightReachAgreementTest} pins them. */
    static final Duration ROSTER_VISIBILITY_MARGIN = Duration.ofHours(1);

    private static final NightReach NONE = new NightReach(Map.of());

    private record Cell(Integer minutes, DriveStatus status) {
    }

    private final Map<Long, Cell> cells;

    private NightReach(Map<Long, Cell> cells) {
        this.cells = cells;
    }

    /**
     * No drive knowledge at all: what a LITE reader has, since drive time is Pro.
     *
     * @return the empty reach
     */
    static NightReach none() {
        return NONE;
    }

    /**
     * Drives from the reader's home.
     *
     * @param entries the caller's reach
     * @return the reach
     */
    static NightReach home(List<ReachEntry> entries) {
        Map<Long, Cell> cells = new HashMap<>();
        for (ReachEntry entry : entries) {
            cells.put(entry.locationId(), new Cell(entry.driveMinutes(), entry.driveStatus()));
        }
        return new NightReach(cells);
    }

    /**
     * Drives from an away origin's base.
     *
     * @param origin the origin region
     * @param row    the base-to-place minutes for that region
     * @param places the places to stamp
     * @return the reach
     */
    static NightReach away(RegionEntity origin, Map<Long, Integer> row, List<LocationEntity> places) {
        Map<Long, Cell> cells = new HashMap<>();
        for (LocationEntity place : places) {
            cells.put(place.getId(), new Cell(row.get(place.getId()),
                    DriveStatus.of(row.containsKey(place.getId()), origin.getDrivesMeasuredAt(),
                            place.getDriveTargetChangedAt(), ROSTER_VISIBILITY_MARGIN)));
        }
        return new NightReach(cells);
    }

    /**
     * Whether any drive has been measured, the condition for serving tiers.
     *
     * @return true when at least one place has minutes
     */
    boolean measured() {
        return cells.values().stream().anyMatch(cell -> cell.minutes() != null);
    }

    /**
     * The measured minutes by location id.
     *
     * @return only the places with minutes
     */
    Map<Long, Integer> minutes() {
        Map<Long, Integer> minutes = new HashMap<>();
        cells.forEach((id, cell) -> {
            if (cell.minutes() != null) {
                minutes.put(id, cell.minutes());
            }
        });
        return minutes;
    }

    /**
     * Whether a place is inside a tier. A place this reach knows nothing about is kept.
     *
     * @param locationId the place
     * @param tier       the tier in minutes
     * @return true when in reach
     */
    boolean inReach(Long locationId, int tier) {
        Cell cell = cells.get(locationId);
        if (cell == null) {
            return true;
        }
        if (cell.minutes() != null) {
            return cell.minutes() <= tier;
        }
        return cell.status() != DriveStatus.UNROUTABLE;
    }
}
