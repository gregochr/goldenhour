package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.config.CiSpendProperties;
import com.gregochr.goldenhour.config.WarningsProperties;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.exception.JobDisabledByConfigException;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Instant;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/**
 * The jobs that configuration switches off and on, named by their row's {@code config_source}, for
 * {@link DynamicSchedulerService}. A changed row is saved only by the function the service passes in, so the
 * service decides how rows are saved. It logs under the service's name.
 */
final class ConfigGatedJobs {

    private static final Logger LOG = LoggerFactory.getLogger(DynamicSchedulerService.class);

    /** Config source value that indicates dependency on aurora.enabled. */
    private static final String AURORA_CONFIG_SOURCE = "aurora.enabled";

    private final AuroraProperties auroraProperties;
    private final WarningsProperties warningsProperties;
    private final CiSpendProperties ciSpendProperties;

    /**
     * Creates the gates.
     *
     * @param auroraProperties   aurora configuration
     * @param warningsProperties weather-warnings configuration
     * @param ciSpendProperties  CI-spend configuration
     */
    ConfigGatedJobs(AuroraProperties auroraProperties, WarningsProperties warningsProperties,
            CiSpendProperties ciSpendProperties) {
        this.auroraProperties = auroraProperties;
        this.warningsProperties = warningsProperties;
        this.ciSpendProperties = ciSpendProperties;
    }

    /**
     * Aligns a job's status with the feature flag named by its {@code config_source}.
     *
     * <p>Driven by the DB column rather than a hardcoded key set. The key set only ever listed
     * {@code aurora_polling}, so {@code aurora_batch_evaluation} — which declares
     * {@code aurora.enabled} in its V73 seed — was never gated: with aurora switched off, one
     * Resume click in the Scheduler UI was all that stood between the flag and a nightly NOAA
     * fetch plus Anthropic Batch spend. ({@code doSubmitAuroraBatch} now self-gates too; this
     * makes the UI tell the truth.)
     *
     * <p>An unrecognised {@code config_source} is a no-op, not a crash — the column is free text
     * and prod rows are hand-editable.
     *
     * <p>The pre-disable status is remembered so re-enabling restores it. Restoring blindly to
     * ACTIVE would promote {@code aurora_batch_evaluation} — deliberately seeded PAUSED — into a
     * running job on the first off/on toggle, which is the very spend this method prevents.
     *
     * @param config the job configuration, updated and saved when the flag disagrees
     * @param save   stores a changed row; nothing is logged if it throws
     */
    void align(SchedulerJobConfigEntity config, Consumer<SchedulerJobConfigEntity> save) {
        BooleanSupplier gate = configGateFor(config.getConfigSource());
        if (gate == null) {
            return;
        }

        if (!gate.getAsBoolean()) {
            if (config.getStatus() != SchedulerJobStatus.DISABLED_BY_CONFIG) {
                config.setStatusBeforeConfigDisable(config.getStatus());
                config.setStatus(SchedulerJobStatus.DISABLED_BY_CONFIG);
                config.setUpdatedAt(Instant.now());
                save.accept(config);
                LOG.info("Disabled job '{}' — config gate {} is not satisfied (a switch is off or a required key"
                        + " such as an API key is missing)", LogSanitizer.sanitize(config.getJobKey()),
                        LogSanitizer.sanitize(config.getConfigSource()));
            }
        } else if (config.getStatus() == SchedulerJobStatus.DISABLED_BY_CONFIG) {
            SchedulerJobStatus restored = config.getStatusBeforeConfigDisable() != null
                    ? config.getStatusBeforeConfigDisable()
                    : SchedulerJobStatus.ACTIVE;
            config.setStatus(restored);
            config.setStatusBeforeConfigDisable(null);
            config.setUpdatedAt(Instant.now());
            save.accept(config);
            LOG.info("Re-enabled job '{}' as {} — {}=true", LogSanitizer.sanitize(config.getJobKey()), restored,
                    LogSanitizer.sanitize(config.getConfigSource()));
        }
    }

    /**
     * Refuses a change to a job that configuration has switched off.
     *
     * @param config the job configuration
     * @throws JobDisabledByConfigException if the job is DISABLED_BY_CONFIG
     */
    static void rejectIfDisabled(SchedulerJobConfigEntity config) {
        if (config.getStatus() == SchedulerJobStatus.DISABLED_BY_CONFIG) {
            throw new JobDisabledByConfigException(
                    "Job '" + config.getJobKey() + "' is disabled by config ("
                            + config.getConfigSource() + ")");
        }
    }

    /**
     * Resolves the feature flag a {@code config_source} names.
     *
     * @param configSource the DB column value, possibly null or unrecognised
     * @return the flag supplier, or {@code null} when nothing gates this job
     */
    private BooleanSupplier configGateFor(String configSource) {
        if (AURORA_CONFIG_SOURCE.equals(configSource)) {
            return auroraProperties::isEnabled;
        }
        if (DynamicSchedulerService.WARNINGS_CONFIG_SOURCE.equals(configSource)) {
            return warningsProperties::isActive;
        }
        if (DynamicSchedulerService.CI_SPEND_CONFIG_SOURCE.equals(configSource)) {
            return ciSpendProperties::isActive;
        }
        return null;
    }
}
