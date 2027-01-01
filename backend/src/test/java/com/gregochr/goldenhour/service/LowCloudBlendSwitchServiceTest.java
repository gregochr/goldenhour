package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LowCloudBlendScope;
import com.gregochr.goldenhour.entity.LowCloudBlendSetting;
import com.gregochr.goldenhour.exception.RunInProgressException;
import com.gregochr.goldenhour.model.LowCloudBlendResponse;
import com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link LowCloudBlendSwitchService}.
 */
@ExtendWith(MockitoExtension.class)
class LowCloudBlendSwitchServiceTest {

    @Mock
    private LowCloudBlendSettingsService settingsService;
    @Mock
    private ScheduledBatchEvaluationService batchEvaluationService;
    @InjectMocks
    private LowCloudBlendSwitchService switchService;

    @Test
    @DisplayName("with no run submitting, the parsed setting is saved and the saved state answered")
    void saves() {
        LowCloudBlendResponse saved = new LowCloudBlendResponse(null, null, null);
        when(settingsService.describe()).thenReturn(saved);

        assertThat(switchService.change("FURTHER", "TWO_DAYS", "greg")).isSameAs(saved);

        verify(settingsService).save(LowCloudBlendScope.FURTHER, LowCloudBlendSetting.TWO_DAYS, "greg");
    }

    @Test
    @DisplayName("while a run is submitting the change is refused and nothing is written")
    void refusedWhileSubmitting() {
        when(batchEvaluationService.isForecastSubmissionRunning()).thenReturn(true);

        assertThatThrownBy(() -> switchService.change("NEAR", "OFF", "greg"))
                .isInstanceOf(RunInProgressException.class)
                .hasMessage("A forecast run is sending its requests, so the low-cloud setting was not changed. "
                        + "Try again when it has finished.");
        verifyNoInteractions(settingsService);
    }

    @ParameterizedTest
    @CsvSource(value = {
        "near, RECORD, 'Unknown scope; expected one of [NEAR, FURTHER]'",
        "null, RECORD, 'Unknown scope; expected one of [NEAR, FURTHER]'",
        "NEAR, ON, 'Unknown setting; expected one of [OFF, RECORD, RESCUE, TWO_DAYS, TWO_AND_THREE_DAYS]'",
        "NEAR, null, 'Unknown setting; expected one of [OFF, RECORD, RESCUE, TWO_DAYS, TWO_AND_THREE_DAYS]'",
        "NEAR, TWO_DAYS, TWO_DAYS is not a setting of NEAR",
        "NEAR, TWO_AND_THREE_DAYS, TWO_AND_THREE_DAYS is not a setting of NEAR",
        "FURTHER, RESCUE, RESCUE is not a setting of FURTHER"}, nullValues = "null")
    @DisplayName("an unknown or wrong-scope name is refused, even while a run is submitting")
    void badNames(String scope, String setting, String message) {
        assertThatThrownBy(() -> switchService.change(scope, setting, "greg"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage(message);
        verifyNoInteractions(settingsService, batchEvaluationService);
    }
}
