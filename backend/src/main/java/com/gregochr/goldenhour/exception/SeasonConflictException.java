package com.gregochr.goldenhour.exception;

/**
 * Thrown when a season cannot be changed as asked because of what depends on it (HTTP 409).
 */
public class SeasonConflictException extends RuntimeException {

    /**
     * Constructs the exception.
     *
     * @param message what is in the way, and what to do about it
     */
    public SeasonConflictException(String message) {
        super(message);
    }
}
