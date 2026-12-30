package com.gregochr.goldenhour.service.runs;

import com.gregochr.goldenhour.entity.ExchangeRateEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.repository.ApiCallLogRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * A run type's spend in pounds: each run at its own recorded rate, else the stored rate of its day, summed
 * before rounding.
 */
class RunTypeSpendPoundsTest {

    private static final LocalDateTime SINCE = LocalDateTime.of(2026, 10, 1, 23, 0);

    private final ApiCallLogRepository calls = mock(ApiCallLogRepository.class);
    private final RunFxLoader loader = mock(RunFxLoader.class);
    private final RunTypeSpendPounds pounds = new RunTypeSpendPounds(calls, loader);

    private static ApiCallLogRepository.RunSpend run(LocalDateTime startedAt, Double rate, long micro) {
        ApiCallLogRepository.RunSpend row = mock(ApiCallLogRepository.RunSpend.class);
        when(row.getStartedAt()).thenReturn(startedAt);
        when(row.getRate()).thenReturn(rate);
        when(row.getMicro()).thenReturn(micro);
        return row;
    }

    @Test
    @DisplayName("each run is converted at its own rate, or its day's stored rate when it recorded none")
    void convertsRunByRun() {
        when(loader.load()).thenReturn(new RunFx(List.of(ExchangeRateEntity.builder()
                .rateDate(LocalDate.of(2026, 10, 2)).gbpPerUsd(0.75).build()), 0.9));
        List<ApiCallLogRepository.RunSpend> rows = List.of(
                run(LocalDateTime.of(2026, 10, 3, 5, 0), 0.8, 1_000_000L),
                run(LocalDateTime.of(2026, 10, 3, 6, 0), null, 2_000_000L));
        when(calls.spendPerRunByRunTypeStartedSince(RunType.ASK, SINCE)).thenReturn(rows);

        assertThat(pounds.since(RunType.ASK, SINCE)).isEqualByComparingTo("2.30");
    }

    @Test
    @DisplayName("nothing logged is nought pence")
    void nothingLogged() {
        when(loader.load()).thenReturn(new RunFx(List.of(), null));
        when(calls.spendPerRunByRunTypeStartedSince(RunType.ASK_READY, SINCE)).thenReturn(List.of());

        assertThat(pounds.since(RunType.ASK_READY, SINCE)).isEqualByComparingTo("0.00");
    }
}
