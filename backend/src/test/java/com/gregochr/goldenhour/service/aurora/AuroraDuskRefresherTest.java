package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TonightWindow;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * The one guard of {@link AuroraDuskRefresher} a replayed night cannot reach: an unexpected failure never
 * fails the poll. Its timing and rules are replayed in {@link AuroraDuskRefreshCycleTest}.
 */
@ExtendWith(MockitoExtension.class)
class AuroraDuskRefresherTest {

    @Mock
    private AuroraStateCache stateCache;
    @Mock
    private AuroraAlertSnapshotStore snapshotStore;
    @Mock
    private AuroraNotifyScorer scorer;
    @Mock
    private AuroraNightWindows nightWindows;

    @Test
    @DisplayName("an unexpected exception is swallowed: the poll carries on, nothing refreshed")
    void unexpectedFailure_isSwallowed() {
        ZonedDateTime dusk = ZonedDateTime.of(2027, 1, 14, 17, 25, 0, 0, ZoneOffset.UTC);
        TonightWindow night = new TonightWindow(dusk, dusk.plusHours(13));
        AuroraNotifyScorer.PollNight poll = new AuroraNotifyScorer.PollNight(night, Instant.from(dusk));
        when(stateCache.realAlertView()).thenThrow(new IllegalStateException("boom"));
        SpaceWeatherData data = new SpaceWeatherData(List.of(), List.of(), null, List.of(), List.of());

        boolean refreshed = new AuroraDuskRefresher(stateCache, snapshotStore, scorer, nightWindows)
                .refreshIfDue(new AuroraDuskRefresher.Poll(poll, LocalDate.of(2027, 1, 14), AlertLevel.MODERATE,
                        TriggerType.FORECAST_LOOKAHEAD, 5.33, () -> data));

        assertThat(refreshed).isFalse();
        verifyNoInteractions(scorer);
    }
}
