package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.model.AdminSeasonDto;
import com.gregochr.goldenhour.model.SeasonRequest;
import com.gregochr.goldenhour.service.SeasonService;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * The admin's season list.
 */
@RestController
@RequestMapping("/api/admin/seasons")
@PreAuthorize("hasRole('ADMIN')")
public class AdminSeasonController {

    private final SeasonService seasonService;

    /**
     * Constructs the controller.
     *
     * @param seasonService the season list
     */
    public AdminSeasonController(SeasonService seasonService) {
        this.seasonService = seasonService;
    }

    /**
     * Every season, switched-off ones included.
     *
     * @return the admin rows
     */
    @GetMapping
    public List<AdminSeasonDto> list() {
        return seasonService.list();
    }

    /**
     * Adds a season.
     *
     * @param request the season
     * @return the new row (HTTP 201)
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public AdminSeasonDto create(@RequestBody SeasonRequest request) {
        return seasonService.create(request);
    }

    /**
     * Replaces a season's values.
     *
     * @param code    the season
     * @param request the new values
     * @return the updated row
     */
    @PutMapping("/{code}")
    public AdminSeasonDto update(@PathVariable String code, @RequestBody SeasonRequest request) {
        return seasonService.update(code, request);
    }

    /**
     * Deletes a season no place has (HTTP 409 otherwise).
     *
     * @param code the season
     */
    @DeleteMapping("/{code}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable String code) {
        seasonService.delete(code);
    }
}
