package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideFetchEntity;
import com.gregochr.goldenhour.model.TideDiff;
import com.gregochr.goldenhour.model.TideSourceChange;
import com.gregochr.goldenhour.model.WorldTidesResponse;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;

/**
 * Compares a forward WorldTides fetch with what came before it, for
 * {@link WorldTidesIngestionService}: the stored extremes it is about to replace and the source
 * (atlas, station, response point) of the previous forward fetch. Writes nothing and never calls
 * WorldTides.
 */
class TideSourceComparison {

    /** The {@link TideService} category, for the reason {@link WorldTidesIngestionService} gives. */
    private static final Logger LOG = LoggerFactory.getLogger(TideService.class);

    private final TideExtremeRepository tideExtremeRepository;
    private final TideFetchRepository tideFetchRepository;

    TideSourceComparison(TideExtremeRepository tideExtremeRepository, TideFetchRepository tideFetchRepository) {
        this.tideExtremeRepository = tideExtremeRepository;
        this.tideFetchRepository = tideFetchRepository;
    }

    /**
     * The latest successful forward fetch of the location, read before this fetch's own row exists.
     * Never throws: without it a source change cannot be seen, which is better than no fetch.
     */
    Optional<TideFetchEntity> previousForwardFetch(LocationEntity location) {
        try {
            return tideFetchRepository.findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(
                    location.getId(), TideFetchWindows.FORWARD_REASONS);
        } catch (RuntimeException e) {
            LOG.warn("Could not read the previous WorldTides fetch of {} — source-change detection skipped",
                    location.getName(), e);
            return Optional.empty();
        }
    }

    /**
     * Compares the stored extremes about to be deleted with the ones just fetched, over the window
     * about to be replaced. Skipped (returns {@code null}) for {@code SEED}, where nothing is stored, and
     * {@code POINT_CHANGE}, where a difference is expected. Never throws.
     */
    TideDiff diffAgainstStored(LocationEntity location, WorldTidesIngestionService.FetchWindow window,
            List<TideExtremeEntity> fresh) {
        if (TideFetchEntity.SEED.equals(window.code()) || TideFetchEntity.POINT_CHANGE.equals(window.code())) {
            return null;
        }
        try {
            List<TideExtremeEntity> stored = tideExtremeRepository
                    .findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                            location.getId(), window.from(), window.to());
            return TideDiff.compute(stored, fresh);
        } catch (RuntimeException e) {
            LOG.warn("Tide diff failed for {} — the merge proceeds without it", location.getName(), e);
            return null;
        }
    }

    /**
     * Decides whether this fetch is worth an admin alert, and builds its entry. Alert state lives in
     * the provenance log itself: a difference is reported only when the previous successful forward
     * fetch did not already show one, and a source change only when it differs from that previous
     * fetch at the same request point. The next fetch then reads this fetch's row, so a persisting
     * difference is not repeated until a fetch has shown none.
     */
    TideSourceChange detectChange(LocationEntity location, LocationEntity.TidePoint point,
            WorldTidesResponse response, TideFetchEntity previous, TideDiff diff) {
        String sourceChange = describeSourceChange(previous, point, response);
        boolean timingChange = diff != null && diff.changed()
                && (previous == null || !previous.showedChange());
        if (sourceChange == null && !timingChange) {
            return null;
        }
        List<String> examples = timingChange
                ? diff.examples().stream().map(TideSourceComparison::describePair).toList()
                : List.of();
        return new TideSourceChange(location.getName(), sourceChange, examples);
    }

    /**
     * Describes an atlas, station or response-point change against the previous forward fetch, or
     * returns {@code null}. Only meaningful at the same request point, and only when the previous row
     * recorded a source at all.
     */
    private static String describeSourceChange(TideFetchEntity previous, LocationEntity.TidePoint point,
            WorldTidesResponse response) {
        if (!comparableSource(previous, point)) {
            return null;
        }
        List<String> parts = new ArrayList<>();
        if (!Objects.equals(previous.getAtlas(), response.getAtlas())) {
            parts.add("atlas " + previous.getAtlas() + " -> " + response.getAtlas());
        }
        if (!Objects.equals(previous.getStation(), response.getStation())) {
            parts.add("station " + previous.getStation() + " -> " + response.getStation());
        }
        if (responsePointMoved(previous, response)) {
            parts.add("response point (" + previous.getResponseLat() + ", " + previous.getResponseLng()
                    + ") -> (" + response.getResponseLat() + ", " + response.getResponseLon() + ")");
        }
        return parts.isEmpty() ? null : String.join("; ", parts);
    }

    /**
     * Whether the previous forward fetch can be compared with this one: it exists, was made at the
     * same request point, and recorded a source (atlas, station or response point) at all.
     */
    private static boolean comparableSource(TideFetchEntity previous, LocationEntity.TidePoint point) {
        return previous != null && previous.getRequestLat() != null && previous.getRequestLng() != null
                && TideFetchWindows.samePoint(
                        new LocationEntity.TidePoint(previous.getRequestLat(), previous.getRequestLng()), point)
                && (previous.getAtlas() != null || previous.getStation() != null
                        || previous.getResponseLat() != null);
    }

    /**
     * Whether both fetches recorded a response point and the two differ by more than the point
     * tolerance. A missing coordinate on either side is not a move.
     */
    private static boolean responsePointMoved(TideFetchEntity previous, WorldTidesResponse response) {
        return previous.getResponseLat() != null && previous.getResponseLng() != null
                && response.getResponseLat() != null && response.getResponseLon() != null
                && !TideFetchWindows.samePoint(
                        new LocationEntity.TidePoint(previous.getResponseLat(), previous.getResponseLng()),
                        new LocationEntity.TidePoint(response.getResponseLat(), response.getResponseLon()));
    }

    private static String describePair(TideDiff.Pair pair) {
        long lagMinutes = Duration.between(pair.beforeTime(), pair.afterTime()).toMinutes();
        return String.format(Locale.ROOT, "%s %s UTC -> %s UTC (%+d min), %s m -> %s m",
                pair.type(), pair.beforeTime(), pair.afterTime(), lagMinutes,
                pair.beforeHeight().toPlainString(), pair.afterHeight().toPlainString());
    }
}
