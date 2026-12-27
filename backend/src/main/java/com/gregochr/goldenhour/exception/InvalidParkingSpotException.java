package com.gregochr.goldenhour.exception;

/**
 * Thrown when a parking spot in a request, or one already stored, breaks a rule: the message names the spot and
 * {@link #spotIndex()} says which row of the list it is, so the admin form can put the sentence on that row.
 *
 * <p>Mapped to HTTP 400 {@code {error, field: parkingSpot, spotIndex}} by
 * {@link com.gregochr.goldenhour.controller.LocationFieldExceptionHandler}.
 */
public class InvalidParkingSpotException extends IllegalArgumentException {

    /** The {@code field} marker of a refusal that belongs to one parking spot row. */
    public static final String FIELD = "parkingSpot";

    private final int spotIndex;

    /**
     * Constructs the exception.
     *
     * @param message   what is wrong, naming the spot
     * @param spotIndex the spot's position in the list, from 0
     */
    public InvalidParkingSpotException(String message, int spotIndex) {
        super(message);
        this.spotIndex = spotIndex;
    }

    /**
     * Which row of the list the refusal belongs to.
     *
     * @return the position, from 0
     */
    public int spotIndex() {
        return spotIndex;
    }
}
