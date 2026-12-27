package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.exception.DrivePointTooFarException;
import com.gregochr.goldenhour.exception.InvalidParkingSpotException;
import com.gregochr.goldenhour.exception.NoRoadRouteException;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.Map;

/**
 * The answers to a refusal that belongs to one field of the location form. Ordered ahead of
 * {@link GlobalExceptionHandler}, whose {@code IllegalArgumentException} mapping would otherwise take them and lose the
 * field.
 */
@RestControllerAdvice
@Order(Ordered.HIGHEST_PRECEDENCE)
public class LocationFieldExceptionHandler {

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

    /**
     * Maps {@link DrivePointTooFarException} to HTTP 400 {@code {error, field: drivePoint}}.
     *
     * @param ex the exception
     * @return the 400 response
     */
    @ExceptionHandler(DrivePointTooFarException.class)
    public ResponseEntity<Map<String, Object>> handleDrivePointTooFar(DrivePointTooFarException ex) {
        return ResponseEntity.badRequest().body(Map.of(
                "error", ex.getMessage(),
                "field", NoRoadRouteException.FIELD));
    }
}
