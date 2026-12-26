package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.stereotype.Component;

/**
 * Fails the sky-rating eval runs a restart cut off. It runs while the application is still starting, before the web
 * server takes requests and before the scheduler arms a job, so no new run can be mistaken for an old one. It
 * assumes one backend process per database: a second would have its running evals failed.
 */
@Component
class SkyRatingEvalRestartCleanup implements SmartInitializingSingleton {

    private static final Logger LOG = LoggerFactory.getLogger(SkyRatingEvalRestartCleanup.class);

    private final SkyRatingEvalService evalService;

    SkyRatingEvalRestartCleanup(SkyRatingEvalService evalService) {
        this.evalService = evalService;
    }

    /** A scheduled run may have been cut off between sending its batch and saving the id. */
    private static String reason(SkyRatingEvalRunEntity run) {
        return run.getTriggerSource() == SkyRatingEvalTrigger.SCHEDULED
                ? "Interrupted by a restart. A batch may already have been sent: look before pressing again"
                : "Interrupted by a restart";
    }

    @Override
    public void afterSingletonsInstantiated() {
        try {
            // A run with a batch id is left for the reconciler; anything else lost its carrier with the process.
            evalService.findRunning().stream()
                    .filter(run -> run.getBatchId() == null || run.getBatchId().isBlank())
                    .forEach(run -> evalService.abandon(run, reason(run)));
        } catch (RuntimeException e) {
            LOG.error("Could not look for sky-rating eval runs cut off by a restart; start-up continues", e);
        }
    }
}
