package com.gregochr.goldenhour.exception;

/**
 * Thrown when a place is added to a plan that already holds the most places allowed (4).
 *
 * <p>Mapped to HTTP 409 by {@link com.gregochr.goldenhour.controller.GlobalExceptionHandler}.
 */
public class TripPlanLimitException extends RuntimeException {

    /**
     * Constructs the exception.
     *
     * @param message what to tell the reader
     */
    public TripPlanLimitException(String message) {
        super(message);
    }
}
