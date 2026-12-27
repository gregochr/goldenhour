package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.exception.InvalidParkingSpotException;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.Map;

/**
 * The answer to a refused parking spot. Ordered ahead of {@link GlobalExceptionHandler}, whose
 * {@code IllegalArgumentException} mapping would otherwise take it and lose the row it belongs to.
 */
@RestControllerAdvice
@Order(Ordered.HIGHEST_PRECEDENCE)
public class ParkingSpotExceptionHandler {

    /**
     * Maps {@link InvalidParkingSpotException} to HTTP 400 {@code {error, field: parkingSpot, spotIndex}}, so the
     * form can put the sentence on the spot's row.
     *
     * @param ex the exception, whose message names the spot
     * @return the 400 response
     */
    @ExceptionHandler(InvalidParkingSpotException.class)
    public ResponseEntity<Map<String, Object>> handleInvalidParkingSpot(InvalidParkingSpotException ex) {
        return ResponseEntity.badRequest().body(Map.of(
                "error", ex.getMessage(),
                "field", InvalidParkingSpotException.FIELD,
                "spotIndex", ex.spotIndex()));
    }
}
