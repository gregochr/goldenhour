package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.exception.SeasonConflictException;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * The season list's own refusal. Ordered ahead of {@link GlobalExceptionHandler}, whose catch-all would otherwise
 * answer 500.
 */
@RestControllerAdvice
@Order(Ordered.HIGHEST_PRECEDENCE)
public class SeasonExceptionHandler {

    /**
     * Maps {@link SeasonConflictException} to HTTP 409: a season that places still have.
     *
     * @param ex the exception
     * @return the error body
     */
    @ExceptionHandler(SeasonConflictException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public GlobalExceptionHandler.ErrorResponse handleSeasonConflict(SeasonConflictException ex) {
        return new GlobalExceptionHandler.ErrorResponse(ex.getMessage());
    }
}
