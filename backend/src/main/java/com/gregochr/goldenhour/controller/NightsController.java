package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.model.NightsResponse;
import com.gregochr.goldenhour.service.nights.NightsService;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * What each night in the horizon is worth: every authenticated role may read it.
 *
 * <p>The body is personal (drive times and Lite picks), so it is sent {@code no-store} and must never join
 * {@code HttpCachingConfig}'s list.
 */
@RestController
@RequestMapping("/api/nights")
public class NightsController {

    private final NightsService nightsService;

    /**
     * Constructs the controller.
     *
     * @param nightsService builds the nights
     */
    public NightsController(NightsService nightsService) {
        this.nightsService = nightsService;
    }

    /**
     * Returns the nights.
     *
     * @param origin the away origin's region id, or absent for home; an unknown or disabled region is a 404, one
     *               with no base a 400
     * @param auth   the caller
     * @return the nights, {@code Cache-Control: no-store}
     */
    @GetMapping
    public ResponseEntity<NightsResponse> getNights(@RequestParam(required = false) Long origin,
            Authentication auth) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(nightsService.nights(auth, origin));
    }
}
