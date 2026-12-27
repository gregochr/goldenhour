package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.OpenRouteServiceClient;
import com.gregochr.goldenhour.client.OpenRouteServiceClient.OrsUnroutablePointException;
import com.gregochr.goldenhour.client.OpenRouteServiceClient.RouteProbe;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.exception.NoRoadRouteException;
import com.gregochr.goldenhour.model.AddLocationRequest;
import com.gregochr.goldenhour.model.DrivePoint;
import com.gregochr.goldenhour.model.ParkingSpot;
import com.gregochr.goldenhour.model.UpdateLocationRequest;
import com.gregochr.goldenhour.repository.RegionRepository;
import com.gregochr.goldenhour.util.GeoUtils;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;

/**
 * Refuses an admin save that would leave a location with a point no road route reaches (reach-scoped-card-plan R1c,
 * owner requirement), by asking OpenRouteService once, <em>before</em> the save's transaction opens.
 *
 * <h2>When it refuses</h2>
 *
 * <p>With a 422 ({@link NoRoadRouteException}) on exactly these triggers (the three below, and a new parking
 * spot, further down), and never otherwise:
 * <ul>
 *   <li><b>create</b>: the new place's routing point (its drive point, else its pin) has no route;</li>
 *   <li><b>a coordinate move</b> on a place with no drive point: the new pin has no route;</li>
 *   <li><b>clearing a drive point</b>: the pin it falls back to has no route.</li>
 * </ul>
 * Setting or changing a drive point also checks that point itself, because a drive point that cannot be routed is
 * worse than none. Every other edit (sky, mist, tide, names, region) is never refused, and neither is a place that
 * already exists and is unroutable: that is only flagged (R1b).
 *
 * <p>Other parking spots (parking-spots-plan) are checked too, but only those whose coordinates are new to the
 * location (not a stored spot's, nor the stored drive point's), all in one probe; the refusal names the spot and says
 * which row it is.
 *
 * <h2>Why it fails open</h2>
 *
 * <p>An outage must never stop an admin saving. So "no answer" of any kind is {@link Routability#UNAVAILABLE} and the
 * save goes ahead: ORS not configured, no region base to route from, no permit within {@link #PERMIT_TIMEOUT}, an ORS
 * error, a short or empty answer, or a source that itself cannot be routed from (the control destination, a point
 * known to be on a road, comes back null: an all-null row means the <em>source</em> is bad, not the target). A target
 * ORS snapped to a road but returned no duration for (a ferry-only island from a mainland base) is also unavailable:
 * a drive point would not help there. Only a target ORS could not place on a road (a null {@code destinations[]} entry,
 * or a 6010 naming it) refuses.
 *
 * <h2>Why before the transaction</h2>
 *
 * <p>The ORS call waits for a rate-limit permit and an HTTP round trip. {@code LocationService.add} and {@code update}
 * are transactional and the same rule that keeps {@code DriveDurationService} out of one applies here: no database
 * connection is pinned across a slow external call. The controller calls this first, then the service.
 */
@Service
public class DriveRoutabilityGuard {

    private static final Logger LOG = LoggerFactory.getLogger(DriveRoutabilityGuard.class);

    /**
     * The longest a save waits for an ORS permit. The nightly sweeps hold both permits for a whole matrix call, so
     * a save during one would otherwise wait on it; a few seconds is the longest an admin should wait before being
     * told nothing, and the save is then allowed.
     */
    static final Duration PERMIT_TIMEOUT = Duration.ofSeconds(5);

    /**
     * A point known to be on a road, routed alongside the target (central Birmingham, the Bull Ring). If ORS cannot
     * route even to this from the source, the source is the problem (a base on water or a ferry-only island), not
     * the target, and the answer is "unavailable".
     */
    static final double[] CONTROL_DESTINATION = {52.4776, -1.8932};

    private static final double MAX_ABS_LAT = 90.0;
    private static final double MAX_ABS_LON = 180.0;

    /** The index of the target in the request's {@code locations} array: source 0, control 1, target 2. */
    private static final int TARGET_COORDINATE_INDEX = 2;

    /** Shown when the pin itself has no route. */
    static final String PIN_MESSAGE =
            "No road route reaches this point. Add a drive point, e.g. the nearest village or car park.";

    /** Shown when the drive point has no route. */
    static final String DRIVE_POINT_MESSAGE =
            "No road route reaches that drive point. Choose a point on a road, e.g. the village centre or a car park.";

    /** What the check found. */
    enum Routability {
        /** ORS routed to the target. */
        ROUTABLE,
        /** ORS answered, and the target has no road route. */
        UNROUTABLE,
        /** No usable answer; the save is allowed. */
        UNAVAILABLE
    }

    private final OpenRouteServiceClient orsClient;
    private final RegionRepository regionRepository;
    private final LocationService locationService;
    private final ParkingSpotService parkingSpotService;

    /**
     * Constructs the guard.
     *
     * @param orsClient        the ORS client, whose probe gives up rather than waits
     * @param regionRepository supplies the region bases routed from
     * @param locationService    supplies the stored location an update is compared with
     * @param parkingSpotService supplies the stored parking spots, so only new coordinates are checked
     */
    public DriveRoutabilityGuard(OpenRouteServiceClient orsClient, RegionRepository regionRepository,
            LocationService locationService, ParkingSpotService parkingSpotService) {
        this.parkingSpotService = parkingSpotService;
        this.orsClient = orsClient;
        this.regionRepository = regionRepository;
        this.locationService = locationService;
    }

    /**
     * Checks a create request, before it is saved.
     *
     * @param request the new location
     * @throws NoRoadRouteException     if the point drive times would be routed to has no road route
     * @throws IllegalArgumentException if the drive point is partial or out of range (HTTP 400)
     */
    public void requireRoutableOnAdd(AddLocationRequest request) {
        DrivePoint drivePoint = DrivePoint.parse(
                request.drivePointName(), request.drivePointLat(), request.drivePointLon());
        List<ParkingSpot> spots = request.parkingSpots() == null
                ? List.of() : ParkingSpot.parseList(request.parkingSpots());
        if (drivePoint != null) {
            drivePoint.requireWithinRangeOf(request.lat(), request.lon());
            require(drivePoint.lat(), drivePoint.lon(), request.regionId(), DRIVE_POINT_MESSAGE);
        } else {
            require(request.lat(), request.lon(), request.regionId(), PIN_MESSAGE);
        }
        requireRoutableSpots(spots, List.of(), request.lat(), request.lon(), request.regionId());
    }

    /**
     * Checks an update request against the stored location, before it is saved. Only the three triggers, and a new
     * parking spot, refuse; every other edit returns without calling ORS.
     *
     * @param id      the location being updated
     * @param request the update
     * @throws NoRoadRouteException             if the update leaves the routing point with no road route
     * @throws IllegalArgumentException         if the drive point is partial, out of range, or set and cleared
     * @throws java.util.NoSuchElementException if no location has that id (HTTP 404)
     */
    public void requireRoutableOnUpdate(Long id, UpdateLocationRequest request) {
        DrivePoint requested = DrivePoint.parse(
                request.drivePointName(), request.drivePointLat(), request.drivePointLon());
        boolean clear = Boolean.TRUE.equals(request.clearDrivePoint());
        rejectSetAndClear(requested, clear);
        List<ParkingSpot> spots = request.parkingSpots() == null
                ? List.of() : ParkingSpot.parseList(request.parkingSpots());
        boolean routingPointTouched = touchesRoutingPoint(requested, clear, request);
        if (!routingPointTouched && spots.isEmpty()) {
            return;
        }
        LocationEntity stored = locationService.findById(id);
        Long regionId = request.regionId() != null ? request.regionId()
                : (stored.getRegion() == null ? null : stored.getRegion().getId());

        if (requested != null) {
            requireRoutableDrivePoint(requested, request, stored, regionId);
        } else if (routingPointTouched) {
            requireRoutablePin(clear, request, stored, regionId);
        }
        if (!spots.isEmpty()) {
            requireRoutableSpots(spots, knownPoints(id, stored), pinLatOf(request, stored),
                    pinLonOf(request, stored), regionId);
        }
    }

    /** The coordinates this location already has a car park at: its stored spots and drive point. */
    private List<double[]> knownPoints(Long id, LocationEntity stored) {
        List<double[]> known = new ArrayList<>();
        parkingSpotService.forLocation(id).forEach(s -> known.add(new double[] {s.lat(), s.lon()}));
        if (stored.hasDrivePoint()) {
            known.add(new double[] {stored.getDrivePointLat(), stored.getDrivePointLon()});
        }
        return known;
    }

    /**
     * Probes, in one call, every spot whose coordinates are new to the location, and refuses the first that no road
     * reaches. Fails open exactly as the single-point check does.
     */
    private void requireRoutableSpots(List<ParkingSpot> spots, List<double[]> known, double pinLat, double pinLon,
            Long regionId) {
        List<Integer> fresh = new ArrayList<>();
        for (int i = 0; i < spots.size(); i++) {
            ParkingSpot spot = spots.get(i);
            if (known.stream().noneMatch(p -> spot.isAt(p[0], p[1]))) {
                fresh.add(i);
            }
        }
        if (fresh.isEmpty()) {
            return;
        }
        Optional<RegionEntity> source = sourceFor(pinLat, pinLon, regionId);
        if (source.isEmpty()) {
            return;
        }
        List<double[]> destinations = new ArrayList<>();
        destinations.add(CONTROL_DESTINATION);
        fresh.forEach(i -> destinations.add(new double[] {spots.get(i).lat(), spots.get(i).lon()}));
        Optional<RouteProbe> probe;
        try {
            probe = orsClient.probe(source.get().getBaseLat(), source.get().getBaseLon(), destinations,
                    PERMIT_TIMEOUT);
        } catch (OrsUnroutablePointException e) {
            // 6010 names the coordinate: source 0, control 1, then the spots in order.
            int freshIndex = e.getCoordinateIndex() - TARGET_COORDINATE_INDEX;
            if (freshIndex >= 0 && freshIndex < fresh.size()) {
                throw spotRefusal(spots, fresh.get(freshIndex));
            }
            return;
        } catch (RuntimeException e) {
            LOG.warn("Routability check could not reach ORS: {}", LogSanitizer.sanitize(e.getMessage()));
            return;
        }
        requireEverySpotSnapped(probe, destinations.size(), spots, fresh);
    }

    /** Refuses the first spot ORS could not place on a road, unless the answer says nothing about the targets. */
    private static void requireEverySpotSnapped(Optional<RouteProbe> probe, int destinationCount,
            List<ParkingSpot> spots, List<Integer> fresh) {
        if (probe.isEmpty() || probe.get().durations().size() < destinationCount || !controlRouted(probe.get())) {
            return;
        }
        for (int i = 0; i < fresh.size(); i++) {
            if (!probe.get().snapped().get(i + 1)) {
                throw spotRefusal(spots, fresh.get(i));
            }
        }
    }

    private static NoRoadRouteException spotRefusal(List<ParkingSpot> spots, int index) {
        return new NoRoadRouteException("No road route reaches the parking spot '" + spots.get(index).name()
                + "'. Choose a point on a road, e.g. a car park or lay-by.", index);
    }

    private static void rejectSetAndClear(DrivePoint requested, boolean clear) {
        if (clear && requested != null) {
            throw new IllegalArgumentException("Clear the drive point or set it, not both");
        }
    }

    /** Whether the update can change the routing point at all; an edit that cannot never calls ORS. */
    private static boolean touchesRoutingPoint(DrivePoint requested, boolean clear, UpdateLocationRequest request) {
        return requested != null || clear || request.lat() != null || request.lon() != null;
    }

    /** A drive point being set or changed: it must sit near the pin, and (unless unchanged) must be routable. */
    private void requireRoutableDrivePoint(DrivePoint requested, UpdateLocationRequest request,
            LocationEntity stored, Long regionId) {
        requested.requireWithinRangeOf(pinLatOf(request, stored),
                pinLonOf(request, stored));
        boolean unchanged = stored.hasDrivePoint()
                && requested.equals(new DrivePoint(stored.getDrivePointName(), stored.getDrivePointLat(),
                        stored.getDrivePointLon()));
        if (!unchanged) {
            require(requested.lat(), requested.lon(), regionId, DRIVE_POINT_MESSAGE);
        }
    }

    /** No drive point in the request: the pin is the routing point when it is cleared back to or moved. */
    private void requireRoutablePin(boolean clear, UpdateLocationRequest request, LocationEntity stored,
            Long regionId) {
        double pinLat = pinLatOf(request, stored);
        double pinLon = pinLonOf(request, stored);
        boolean moved = Double.compare(pinLat, stored.getLat()) != 0 || Double.compare(pinLon, stored.getLon()) != 0;
        if (clear && stored.hasDrivePoint()) {
            // The pin becomes the routing point again, wherever this same request leaves it.
            require(pinLat, pinLon, regionId, PIN_MESSAGE);
        } else if (moved && !stored.hasDrivePoint()) {
            require(pinLat, pinLon, regionId, PIN_MESSAGE);
        }
        // A pin move behind a drive point leaves the routing point where it was; nothing to check.
    }

    /** The pin latitude as this request leaves it; the stored one is read only when the request does not move it. */
    private static double pinLatOf(UpdateLocationRequest request, LocationEntity stored) {
        return request.lat() != null ? request.lat() : stored.getLat();
    }

    /** The pin longitude as this request leaves it; the stored one is read only when the request does not move it. */
    private static double pinLonOf(UpdateLocationRequest request, LocationEntity stored) {
        return request.lon() != null ? request.lon() : stored.getLon();
    }

    private void require(double lat, double lon, Long regionId, String refusal) {
        if (check(lat, lon, regionId) == Routability.UNROUTABLE) {
            throw new NoRoadRouteException(refusal);
        }
    }

    /**
     * Asks ORS whether a point can be routed to. Never throws for an ORS problem.
     *
     * @param lat      the target latitude
     * @param lon      the target longitude
     * @param regionId the location's region, whose base is the source; null or baseless falls back to the nearest
     *                 base
     * @return the answer; {@link Routability#UNAVAILABLE} for anything short of a clear one
     */
    Routability check(double lat, double lon, Long regionId) {
        if (!(Math.abs(lat) <= MAX_ABS_LAT && Math.abs(lon) <= MAX_ABS_LON)) {
            // Not a place (NaN fails the test too): don't ask ORS, and let the service refuse it in its own words.
            return Routability.UNAVAILABLE;
        }
        Optional<RegionEntity> source = sourceFor(lat, lon, regionId);
        if (source.isEmpty()) {
            return Routability.UNAVAILABLE;
        }
        return askOrs(source.get(), lat, lon);
    }

    /** Probes the control and the target from {@code base}; any ORS failure is an answer or "unavailable". */
    private Routability askOrs(RegionEntity base, double lat, double lon) {
        List<double[]> destinations = List.of(CONTROL_DESTINATION, new double[] {lat, lon});
        Optional<RouteProbe> probe;
        try {
            probe = orsClient.probe(base.getBaseLat(), base.getBaseLon(), destinations, PERMIT_TIMEOUT);
        } catch (OrsUnroutablePointException e) {
            // 6010 names the coordinate it could not place: only the target (index 2) is an answer. The source or
            // the control being unplaceable says nothing about the target.
            return e.getCoordinateIndex() == TARGET_COORDINATE_INDEX
                    ? Routability.UNROUTABLE : Routability.UNAVAILABLE;
        } catch (RuntimeException e) {
            LOG.warn("Routability check could not reach ORS: {}", LogSanitizer.sanitize(e.getMessage()));
            return Routability.UNAVAILABLE;
        }
        return readProbe(probe, destinations.size());
    }

    /** Turns an ORS answer into a {@link Routability}; anything short of a clear answer is unavailable. */
    static Routability readProbe(Optional<RouteProbe> probe, int destinationCount) {
        if (probe.isEmpty() || probe.get().durations().size() < destinationCount) {
            return Routability.UNAVAILABLE;
        }
        RouteProbe result = probe.get();
        if (!controlRouted(result)) {
            // An all-null row: the source is bad, so nothing was learned about the target.
            return Routability.UNAVAILABLE;
        }
        if (!result.snapped().get(1)) {
            // ORS could not place the target on a road at all: a drive point (a place on a road) would help.
            return Routability.UNROUTABLE;
        }
        // Snapped but no duration, with the control routed: the target is on a road network the source cannot drive to
        // (a ferry-only island from a mainland base). A drive point would not help, so the save is allowed.
        return result.durations().get(1) != null ? Routability.ROUTABLE : Routability.UNAVAILABLE;
    }

    private static boolean controlRouted(RouteProbe result) {
        return result.durations().get(0) != null && result.snapped().get(0);
    }

    /**
     * The base to route from: the location's own region's when it has one, else the nearest base of any region.
     */
    private Optional<RegionEntity> sourceFor(double lat, double lon, Long regionId) {
        if (regionId != null) {
            Optional<RegionEntity> own = regionRepository.findById(regionId)
                    .filter(RegionDriveDurationService::hasBase);
            if (own.isPresent()) {
                return own;
            }
        }
        return regionRepository.findAll().stream()
                .filter(RegionDriveDurationService::hasBase)
                .min(Comparator.comparingDouble(r -> GeoUtils.distanceKm(lat, lon, r.getBaseLat(), r.getBaseLon())));
    }
}
