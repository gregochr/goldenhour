package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LowCloudBlendScope;
import com.gregochr.goldenhour.entity.LowCloudBlendSetting;
import com.gregochr.goldenhour.exception.RunInProgressException;
import com.gregochr.goldenhour.model.LowCloudBlendResponse;
import com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService;
import org.springframework.stereotype.Service;

import java.util.Arrays;

/**
 * An admin's change to a low-cloud blend setting, used by the controller only: refused while a forecast run is
 * sending its requests, to keep a change from landing in the middle of one. The guard is the submission's own,
 * which the nightly, intraday, evening and admin region runs hold. It is not atomic with the save, so it does not
 * promise that a run never sees two settings.
 *
 * <p>Kept apart from {@link LowCloudBlendSettingsService}, which the batch classes depend on.
 */
@Service
public class LowCloudBlendSwitchService {

    private final LowCloudBlendSettingsService settingsService;
    private final ScheduledBatchEvaluationService batchEvaluationService;

    /**
     * Constructs the service.
     *
     * @param settingsService        saves the setting
     * @param batchEvaluationService says whether a run is submitting
     */
    public LowCloudBlendSwitchService(LowCloudBlendSettingsService settingsService,
            ScheduledBatchEvaluationService batchEvaluationService) {
        this.settingsService = settingsService;
        this.batchEvaluationService = batchEvaluationService;
    }

    /**
     * Changes one setting.
     *
     * @param scope     the scope's name
     * @param setting   the setting's name
     * @param changedBy the admin's username
     * @return the settings after the save
     * @throws IllegalArgumentException for an unknown scope or setting, or a setting of the other scope
     * @throws RunInProgressException   while a forecast run is submitting; nothing is written
     */
    public LowCloudBlendResponse change(String scope, String setting, String changedBy) {
        LowCloudBlendScope parsedScope = parse(LowCloudBlendScope.values(), scope, "scope");
        LowCloudBlendSetting parsedSetting = parse(LowCloudBlendSetting.values(), setting, "setting");
        if (!parsedScope.allows(parsedSetting)) {
            throw new IllegalArgumentException(parsedSetting + " is not a setting of " + parsedScope);
        }
        if (batchEvaluationService.isForecastSubmissionRunning()) {
            throw new RunInProgressException("A forecast run is sending its requests, so the low-cloud setting "
                    + "was not changed. Try again when it has finished.");
        }
        settingsService.save(parsedScope, parsedSetting, changedBy);
        return settingsService.describe();
    }

    private static <E extends Enum<E>> E parse(E[] values, String text, String field) {
        return Arrays.stream(values)
                .filter(value -> value.name().equals(text))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException(
                        "Unknown " + field + "; expected one of " + Arrays.toString(values)));
    }
}
