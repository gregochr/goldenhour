package com.gregochr.goldenhour.exception;

/**
 * Thrown when an admin save would leave a location with a point OpenRouteService cannot route to: a new place, a
 * moved pin or a cleared drive point whose pin has no road route, or a drive point that itself has none
 * (reach-scoped-card-plan R1c).
 *
 * <p>Mapped to HTTP 422 {@code {error, code: NO_ROAD_ROUTE, field: drivePoint}} by
 * {@link com.gregochr.goldenhour.controller.GlobalExceptionHandler}. The message is a plain sentence the admin UI
 * shows as is, and {@code field} tells the form to show the drive-point field as required. A refused parking spot
 * carries {@code field: parkingSpot} and {@code spotIndex} instead, so the form puts the sentence on that row.
 */
public class NoRoadRouteException extends RuntimeException {

    /** The {@code code} the 422 body carries, which the admin UI keys on. */
    public static final String CODE = "NO_ROAD_ROUTE";

    /** The form field the refusal belongs to. */
    public static final String FIELD = "drivePoint";

    private final Integer spotIndex;

    /**
     * Constructs the exception.
     *
     * @param message what is wrong and what to do about it
     */
    public NoRoadRouteException(String message) {
        super(message);
        this.spotIndex = null;
    }

    /**
     * Constructs the exception for a refused parking spot.
     *
     * @param message   what is wrong and what to do about it, naming the spot
     * @param spotIndex the spot's position in the request's list, from 0
     */
    public NoRoadRouteException(String message, int spotIndex) {
        super(message);
        this.spotIndex = spotIndex;
    }

    /**
     * Which parking spot the refusal belongs to.
     *
     * @return the position in the request's list, or null when it is about the drive point or pin
     */
    public Integer spotIndex() {
        return spotIndex;
    }

    /**
     * The {@code field} the 422 body names.
     *
     * @return {@link InvalidParkingSpotException#FIELD} for a parking spot, otherwise {@link #FIELD}
     */
    public String field() {
        return spotIndex == null ? FIELD : InvalidParkingSpotException.FIELD;
    }
}
