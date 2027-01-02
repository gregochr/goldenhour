package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.model.SeasonDto;
import com.gregochr.goldenhour.service.SeasonCalendar;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * The seasons every signed-in reader sees. Shared and role-free, so it is ETag-safe.
 */
@RestController
@RequestMapping("/api/seasons")
public class SeasonController {

    private final SeasonCalendar calendar;

    /**
     * Constructs the controller.
     *
     * @param calendar the season calendar
     */
    public SeasonController(SeasonCalendar calendar) {
        this.calendar = calendar;
    }

    /**
     * Enabled seasons that have at least one enabled place, by start day.
     *
     * @return the served seasons
     */
    @GetMapping
    public List<SeasonDto> getSeasons() {
        return calendar.served();
    }
}
