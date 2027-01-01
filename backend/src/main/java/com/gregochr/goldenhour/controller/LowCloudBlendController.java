package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.model.LowCloudBlendChangeRequest;
import com.gregochr.goldenhour.model.LowCloudBlendResponse;
import com.gregochr.goldenhour.service.LowCloudBlendSettingsService;
import com.gregochr.goldenhour.service.LowCloudBlendSwitchService;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The admin checkboxes for the low-cloud blend on Model Config (low-cloud-blend-switches-plan.md). ADMIN
 * only; {@code HttpCachingConfig} is an explicit allow-list, so this path is never cached. Kept apart from
 * {@code GET /api/models}, whose payload the screen replaces wholesale.
 */
@RestController
@RequestMapping("/api/models/low-cloud-blend")
@PreAuthorize("hasRole('ADMIN')")
public class LowCloudBlendController {

    private final LowCloudBlendSettingsService settingsService;
    private final LowCloudBlendSwitchService switchService;

    /**
     * Constructs the controller.
     *
     * @param settingsService reads the settings
     * @param switchService   changes them
     */
    public LowCloudBlendController(LowCloudBlendSettingsService settingsService,
            LowCloudBlendSwitchService switchService) {
        this.settingsService = settingsService;
        this.switchService = switchService;
    }

    /**
     * Each scope's setting and last change, and the first time ratings were changed.
     *
     * @return the settings
     */
    @GetMapping
    public LowCloudBlendResponse get() {
        return settingsService.describe();
    }

    /**
     * Changes one scope's setting (400 for an unknown or wrong-scope one, 409 while a forecast run is
     * submitting).
     *
     * @param request the scope and setting
     * @param auth    the current authentication context
     * @return the settings after the save
     */
    @PutMapping
    public LowCloudBlendResponse put(@RequestBody LowCloudBlendChangeRequest request, Authentication auth) {
        return switchService.change(request.scope(), request.setting(), auth.getName());
    }
}
