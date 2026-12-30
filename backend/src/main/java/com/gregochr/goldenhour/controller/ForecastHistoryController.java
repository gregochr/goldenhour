package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.ForecastHistory;
import com.gregochr.goldenhour.service.ForecastHistoryService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;

/**
 * {@code GET /api/forecast/history}: how one place's sunrise or sunset forecast has moved. PRO and
 * Admin only, refused in the security chain.
 */
@RestController
@RequestMapping("/api/forecast")
public class ForecastHistoryController {

    private final ForecastHistoryService historyService;

    /**
     * Creates the controller.
     *
     * @param historyService reads a slot's history
     */
    public ForecastHistoryController(ForecastHistoryService historyService) {
        this.historyService = historyService;
    }

    /**
     * One slot's history. Read only.
     *
     * @param locationId the place
     * @param date       the event date, ISO {@code yyyy-MM-dd}
     * @param type       {@code SUNRISE} or {@code SUNSET}
     * @return the history
     * @throws IllegalArgumentException if the date or type is not one of those forms (400)
     */
    @GetMapping("/history")
    public ForecastHistory history(@RequestParam("locationId") long locationId,
            @RequestParam("date") String date, @RequestParam("type") String type) {
        return historyService.history(locationId, parseDate(date), parseType(type));
    }

    private static LocalDate parseDate(String date) {
        try {
            return LocalDate.parse(date);
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("date must be yyyy-MM-dd");
        }
    }

    private static TargetType parseType(String type) {
        for (TargetType solar : new TargetType[] {TargetType.SUNRISE, TargetType.SUNSET}) {
            if (solar.name().equals(type)) {
                return solar;
            }
        }
        throw new IllegalArgumentException("type must be SUNRISE or SUNSET");
    }
}
