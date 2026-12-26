package com.gregochr.goldenhour.exception;

/**
 * Thrown when a paid run is asked for while the same run is still going: a second start would bill the same
 * Claude calls twice. Mapped to HTTP 409 by {@link com.gregochr.goldenhour.controller.GlobalExceptionHandler}.
 */
public class RunInProgressException extends IllegalStateException {

    /**
     * Constructs the exception.
     *
     * @param message a plain sentence naming what is already running
     */
    public RunInProgressException(String message) {
        super(message);
    }
}
