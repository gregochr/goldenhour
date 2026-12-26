package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideFetchEntity;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;

import java.time.LocalDateTime;
import java.util.List;

/**
 * Chooses the span of the next forward WorldTides fetch of a location, for
 * {@link WorldTidesIngestionService}. The choice sets both the credit cost and what gets deleted.
 */
class TideFetchWindows {

    /**
     * How long a location may go without a full re-fetch of its forward window.
     *
     * <p>The weekly refresh normally extends only the tail, because tide predictions are
     * deterministic and re-buying stored days costs credits and row churn for an identical
     * result. The one thing a tail fetch can never pick up is an upstream revision to a station's
     * harmonic constants — rare, but "never" is a strong word — so the whole window is re-seeded
     * on this cadence as cheap insurance.
     *
     * <p>⚠️ Bounded above by the almanac horizon ({@code ALMANAC_HORIZON_DAYS} on
     * {@link WorldTidesIngestionService}), and not independently choosable. The staleness clock reads the
     * oldest {@code fetched_at} among rows still inside the forward window, so its own evidence ages out
     * of its own query: a stamp can only ever be as old as the horizon. Set this above the horizon and the
     * re-seed can never fire.
     */
    private static final int RESEED_INTERVAL_DAYS = 90;

    /**
     * How far before the frontier extreme the tail fetch starts, so every weekly fetch re-buys one
     * stored week and compares it with what is stored (diff-on-write, tide-source-integrity-plan P2).
     *
     * <p>This also keeps the frontier strictly inside the requested span instead of exactly on its
     * boundary: on 2026-08-10 WorldTides did not return the extreme at exactly {@code start}, and
     * the inclusive delete had already removed it — see
     * {@code docs/engineering/tide-frontier-extreme-loss-plan.md}.
     *
     * <p>Billing is {@code ceil(days / 7)}, so the overlap costs about one extra credit per location
     * per week. The start is still clamped to {@code startOfDay}: the delete is derived from it and
     * must never reach stored history.
     */
    private static final int TAIL_OVERLAP_DAYS = 7;

    /**
     * Largest difference, in degrees, at which two coordinates still count as the same point.
     * About 0.1 m on the ground: wide enough to absorb a double that went through a database
     * column, far narrower than any deliberate move of a pin or tide point.
     */
    private static final double POINT_TOLERANCE_DEGREES = 1e-6;

    /** The reason codes of forward fetches; a history backfill is deliberately absent. */
    static final List<String> FORWARD_REASONS = List.of(
            TideFetchEntity.SEED, TideFetchEntity.RESEED, TideFetchEntity.TAIL,
            TideFetchEntity.POINT_CHANGE);

    private final TideExtremeRepository tideExtremeRepository;
    private final TideFetchRepository tideFetchRepository;

    TideFetchWindows(TideExtremeRepository tideExtremeRepository, TideFetchRepository tideFetchRepository) {
        this.tideExtremeRepository = tideExtremeRepository;
        this.tideFetchRepository = tideFetchRepository;
    }

    /**
     * Decides what span to fetch: the whole forward window, only the tail beyond what is stored,
     * or nothing at all.
     *
     * <p>It is the half of the refresh that determines both the credit cost and what gets deleted.
     *
     * <p><strong>The tail starts {@value #TAIL_OVERLAP_DAYS} days before the frontier
     * extreme.</strong> Production showed WorldTides does not reliably return an extreme at
     * exactly {@code start} — an extremum at the window's first instant has no left-hand sample
     * to be detected against, and/or recomputation can shift it a second earlier. The delete's
     * lower bound is still {@code window.from()} and still inclusive, so the frontier row is
     * still deleted; the margin only moves that bound to sit strictly below the frontier instead
     * of on top of it, so the frontier is now genuinely inside the requested span and comes back
     * in the response regardless of WorldTides' boundary semantics. It also still prevents a
     * {@code uq_tide_extreme} violation on re-insert. Since P2 the margin is a whole stored week,
     * which the fetch compares with what is stored before replacing it, so a weekly tail spans
     * fourteen days plus up to one inter-extreme gap and bills three credits rather than two.
     *
     * <p>⚠️ Every branch returns a window whose {@code from} is at or after {@code startOfDay}.
     * The delete is derived from it, and stored history sits strictly before that bound, so the
     * merge can only ever extend forwards. Widening this backwards would destroy the 12-month
     * backfill.
     *
     * <p><strong>A moved tide point comes first.</strong> If {@code point} differs (beyond
     * {@value #POINT_TOLERANCE_DEGREES} degrees) from the request point of the location's latest
     * successful <em>forward</em> fetch, the stored window answers a different question and the
     * whole forward window is re-seeded with reason {@code POINT_CHANGE}, whatever else is true
     * (including no frontier at all, or coverage already at the horizon). A location with no
     * forward fetch on record is taken to have been fetched at its {@code pin}, so a location that
     * has never had a tide point does not re-seed on first deploy. A {@code BACKFILL} row never
     * counts: it describes history, not the forward window.
     *
     * @param locationId the location primary key
     * @param pin        the location's own coordinates
     * @param point      the coordinates WorldTides would be asked about now (the effective point)
     * @param startOfDay start of today, UTC
     * @param windowEnd  the target horizon
     * @return the span to fetch, or {@code null} when the stored tides are fresh and complete to the horizon
     */
    WorldTidesIngestionService.FetchWindow resolve(Long locationId, LocationEntity.TidePoint pin,
            LocationEntity.TidePoint point, LocalDateTime startOfDay, LocalDateTime windowEnd) {
        if (!samePoint(lastFetchedPoint(locationId, pin), point)) {
            return new WorldTidesIngestionService.FetchWindow(startOfDay, windowEnd,
                    TideFetchEntity.POINT_CHANGE, "re-seed — tide point changed");
        }

        LocalDateTime frontier = tideExtremeRepository
                .findLatestEventTimeFrom(locationId, startOfDay);
        if (frontier == null) {
            // No forward data: a new coastal location, or one whose data has aged out. Same path
            // for both rather than two that can drift apart.
            return new WorldTidesIngestionService.FetchWindow(startOfDay, windowEnd, TideFetchEntity.SEED,
                    "seed — no forward data");
        }

        LocalDateTime oldestFetch = tideExtremeRepository
                .findOldestFetchedAtFrom(locationId, startOfDay);
        // The null arm is unreachable today — fetched_at is NOT NULL and both queries share a
        // predicate, so a non-null frontier guarantees a row here. Kept as the safe default if
        // that column ever becomes nullable: unknown age means re-seed, not skip.
        if (oldestFetch == null || oldestFetch.isBefore(startOfDay.minusDays(RESEED_INTERVAL_DAYS))
                && !reseededSince(locationId, startOfDay.minusDays(RESEED_INTERVAL_DAYS))) {
            return new WorldTidesIngestionService.FetchWindow(startOfDay, windowEnd, TideFetchEntity.RESEED,
                    "re-seed — forward window is stale");
        }

        if (freshAndComplete(locationId, frontier, windowEnd)) {
            // Happens when the refresh runs again the same day. Returning null skips the API call
            // entirely rather than buying the same week twice.
            return null;
        }
        LocalDateTime from = frontier.minusDays(TAIL_OVERLAP_DAYS);
        if (from.isBefore(startOfDay)) {
            from = startOfDay;          // preserves the "never reaches backwards" invariant
        }
        return new WorldTidesIngestionService.FetchWindow(from, windowEnd, TideFetchEntity.TAIL,
                "tail — extending stored coverage");
    }

    /**
     * The point the latest successful forward fetch asked about, or the {@code pin} when none is on record.
     *
     * @param locationId the location primary key
     * @param pin        the location's own coordinates
     * @return the point the stored forward tides describe
     */
    LocationEntity.TidePoint lastFetchedPoint(Long locationId, LocationEntity.TidePoint pin) {
        return tideFetchRepository
                .findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(locationId, FORWARD_REASONS)
                .filter(row -> row.getRequestLat() != null && row.getRequestLng() != null)
                .map(row -> new LocationEntity.TidePoint(row.getRequestLat(), row.getRequestLng()))
                .orElse(pin);
    }

    /**
     * Whether the whole window was successfully re-seeded at or after {@code since}. Old rows can outlive a
     * re-seed that answered short, and their age alone would buy it again every week.
     */
    private boolean reseededSince(Long locationId, LocalDateTime since) {
        return tideFetchRepository
                .findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(
                        locationId, List.of(TideFetchEntity.RESEED))
                .filter(row -> !row.getFetchedAt().isBefore(since))
                .isPresent();
    }

    /**
     * Whether a tail fetch would buy nothing new: the last stored tide is the last one before the horizon,
     * and the week the tail would re-buy is already covered. The last tide of an answer falls short of the
     * horizon by up to one inter-tide interval, so "reaches the horizon" allows that much.
     */
    private boolean freshAndComplete(Long locationId, LocalDateTime frontier, LocalDateTime windowEnd) {
        if (frontier.isBefore(windowEnd.minus(TideCoverage.LONGEST_GAP))) {
            return false;
        }
        LocalDateTime tailFrom = windowEnd.minusDays(TAIL_OVERLAP_DAYS);
        List<LocalDateTime> held = tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                        locationId, tailFrom.minus(TideCoverage.LONGEST_GAP), windowEnd).stream()
                .map(TideExtremeEntity::getEventTime).toList();
        return TideCoverage.covers(held, tailFrom, windowEnd);
    }

    /** Whether two coordinates are the same point, to within {@value #POINT_TOLERANCE_DEGREES} degrees. */
    static boolean samePoint(LocationEntity.TidePoint a, LocationEntity.TidePoint b) {
        return Math.abs(a.lat() - b.lat()) <= POINT_TOLERANCE_DEGREES
                && Math.abs(a.lng() - b.lng()) <= POINT_TOLERANCE_DEGREES;
    }
}
