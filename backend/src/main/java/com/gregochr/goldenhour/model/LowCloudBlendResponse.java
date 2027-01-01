package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.LowCloudBlendSetting;

import java.time.Instant;

/**
 * The low-cloud blend settings as the Model Config screen shows them.
 *
 * @param near               today and tomorrow
 * @param further            two and three days ahead
 * @param firstRatingChangeAt when a setting that changes ratings was first saved, or null if never
 */
public record LowCloudBlendResponse(ScopeState near, ScopeState further, Instant firstRatingChangeAt) {

    /**
     * One scope's setting and its last change.
     *
     * @param setting   the setting in force
     * @param changedAt when it was saved, or null when it has never been changed
     * @param changedBy who saved it, or null
     */
    public record ScopeState(LowCloudBlendSetting setting, Instant changedAt, String changedBy) {
    }
}
