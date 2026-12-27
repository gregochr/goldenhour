package com.gregochr.goldenhour.exception;

/**
 * Thrown when a drive point is further from the location's pin than a drive point may be.
 *
 * <p>Mapped to HTTP 400 {@code {error, field: drivePoint}} by
 * {@link com.gregochr.goldenhour.controller.LocationFieldExceptionHandler}, so the form says it at the drive point.
 */
public class DrivePointTooFarException extends IllegalArgumentException {

    /**
     * Constructs the exception.
     *
     * @param message what is wrong
     */
    public DrivePointTooFarException(String message) {
        super(message);
    }
}
