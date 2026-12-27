package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.exception.InvalidParkingSpotException;
import com.gregochr.goldenhour.util.GeoUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Another place to park at a location (docs/engineering/parking-spots-plan.md): the request and response shape of one
 * entry of {@code parkingSpots}.
 *
 * <p>{@link #parseList} is the one place a list's shape is read, shared by the routing guard (before the transaction)
 * and the service (inside it), and {@link #requireFits} the one place the rules that depend on the location are.
 *
 * @param name        the spot's name, required, at most 120 characters
 * @param lat         WGS84 latitude, required
 * @param lon         WGS84 longitude, required
 * @param whenToUse   when to use it, optional, at most 80 characters
 * @param walkMinutes the walk from it in minutes, optional, 0 to 180
 */
public record ParkingSpot(String name, Double lat, Double lon, String whenToUse, Integer walkMinutes) {

    /** Most spots a location may have beside its drive point. */
    public static final int MAX_SPOTS = 4;

    /** Longest accepted {@code whenToUse}; the column is {@code VARCHAR(80)}. */
    public static final int MAX_WHEN_TO_USE_LENGTH = 80;

    /** Longest walk that may be recorded, in minutes. */
    public static final int MAX_WALK_MINUTES = 180;

    private static final double MIN_LAT = -90.0;
    private static final double MAX_LAT = 90.0;
    private static final double MIN_LON = -180.0;
    private static final double MAX_LON = 180.0;

    /**
     * Reads a request's list: names trimmed, a blank {@code whenToUse} read as none, and each spot's own fields
     * checked. Rules that depend on the location are {@link #requireFits}.
     *
     * @param requested the request's list, never null
     * @return the list as it would be stored, in the same order
     * @throws InvalidParkingSpotException if a spot is incomplete or out of range (HTTP 400)
     * @throws IllegalArgumentException    if there are more than {@link #MAX_SPOTS} spots (HTTP 400)
     */
    public static List<ParkingSpot> parseList(List<ParkingSpot> requested) {
        if (requested.size() > MAX_SPOTS) {
            throw new IllegalArgumentException("A location can have at most " + MAX_SPOTS + " other parking spots");
        }
        List<ParkingSpot> parsed = new ArrayList<>(requested.size());
        for (int i = 0; i < requested.size(); i++) {
            parsed.add(parse(requested.get(i), i));
        }
        return List.copyOf(parsed);
    }

    private static ParkingSpot parse(ParkingSpot spot, int index) {
        String name = spot == null || spot.name() == null ? "" : spot.name().trim();
        if (name.isEmpty()) {
            throw refusal(index, "Parking spot " + (index + 1) + " needs a name");
        }
        String called = "Parking spot '" + name + "'";
        if (name.length() > DrivePoint.MAX_NAME_LENGTH) {
            throw refusal(index, called + ": the name must be at most " + DrivePoint.MAX_NAME_LENGTH
                    + " characters");
        }
        requireCoordinates(spot, index, called);
        String when = spot.whenToUse() == null ? "" : spot.whenToUse().trim();
        requireShortAndWalkable(when, spot.walkMinutes(), index, called);
        return new ParkingSpot(name, spot.lat(), spot.lon(), when.isEmpty() ? null : when, spot.walkMinutes());
    }

    private static void requireCoordinates(ParkingSpot spot, int index, String called) {
        if (spot.lat() == null || spot.lon() == null) {
            throw refusal(index, called + " needs a latitude and a longitude");
        }
        if (!inRange(spot.lat(), spot.lon())) {
            throw refusal(index, called + ": the coordinates are out of range");
        }
    }

    private static void requireShortAndWalkable(String when, Integer walk, int index, String called) {
        if (when.length() > MAX_WHEN_TO_USE_LENGTH) {
            throw refusal(index, called + ": 'when to use' must be at most " + MAX_WHEN_TO_USE_LENGTH
                    + " characters");
        }
        if (walk != null && (walk < 0 || walk > MAX_WALK_MINUTES)) {
            throw refusal(index, called + ": the walk must be between 0 and " + MAX_WALK_MINUTES + " minutes");
        }
    }

    private static boolean inRange(double lat, double lon) {
        return Double.isFinite(lat) && Double.isFinite(lon)
                && lat >= MIN_LAT && lat <= MAX_LAT && lon >= MIN_LON && lon <= MAX_LON;
    }

    /**
     * Checks a parsed list against the location as the request leaves it: every spot within 25 km of the pin, names
     * unique (ignoring case) and different from the main spot's, and no spot on the main spot's exact coordinates.
     *
     * @param spots  the list, as {@link #parseList} returned it (or as stored)
     * @param pinLat the location's latitude
     * @param pinLon the location's longitude
     * @param main   the drive point, or null when there is none
     * @throws InvalidParkingSpotException naming the first spot that does not fit (HTTP 400)
     */
    public static void requireFits(List<ParkingSpot> spots, double pinLat, double pinLon, DrivePoint main) {
        List<String> taken = new ArrayList<>();
        if (main != null) {
            taken.add(nameKey(main.name()));
        }
        for (int i = 0; i < spots.size(); i++) {
            ParkingSpot spot = spots.get(i);
            String called = "Parking spot '" + spot.name() + "'";
            if (taken.contains(nameKey(spot.name()))) {
                throw refusal(i, called + ": each parking spot needs a different name, and not the main spot's");
            }
            taken.add(nameKey(spot.name()));
            if (main != null && spot.isAt(main.lat(), main.lon())) {
                throw refusal(i, called + " is at the main spot's coordinates");
            }
            if (GeoUtils.distanceKm(pinLat, pinLon, spot.lat(), spot.lon()) > DrivePoint.MAX_DISTANCE_KM) {
                throw refusal(i, called + " must be within 25 km of the location — move or remove it");
            }
        }
    }

    /**
     * Whether this spot is at exactly these coordinates.
     *
     * @param otherLat a latitude
     * @param otherLon a longitude
     * @return true when both match exactly
     */
    public boolean isAt(double otherLat, double otherLon) {
        return Double.compare(lat, otherLat) == 0 && Double.compare(lon, otherLon) == 0;
    }

    private static String nameKey(String name) {
        return name.trim().toLowerCase(Locale.ROOT);
    }

    private static InvalidParkingSpotException refusal(int index, String message) {
        return new InvalidParkingSpotException(message, index);
    }
}
