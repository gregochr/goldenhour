package com.gregochr.goldenhour.service.runs;

import com.gregochr.goldenhour.model.runs.RunWeatherCallsResponse;
import com.gregochr.goldenhour.service.OpenMeteoSource;
import com.gregochr.goldenhour.service.OpenMeteoUsageStore;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** The Weather calls figures. */
class RunsWeatherCallsServiceTest {

    private static final Instant NOW = Instant.parse("2026-12-29T14:00:00Z");
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 29);

    private final OpenMeteoUsageStore store = mock(OpenMeteoUsageStore.class);
    private final RunsWeatherCallsService service =
            new RunsWeatherCallsService(store, Clock.fixed(NOW, ZoneOffset.UTC));

    private final Map<LocalDate, Map<String, Double>> totals = new HashMap<>();
    private final Map<LocalDate, Instant> refused = new HashMap<>();

    private void day(int ago, OpenMeteoSource source, double calls) {
        totals.computeIfAbsent(TODAY.minusDays(ago), d -> new HashMap<>()).put(source.key(), calls);
    }

    private RunWeatherCallsResponse serve(String days, Integer firstDaysAgo) {
        LocalDate first = firstDaysAgo == null ? null : TODAY.minusDays(firstDaysAgo);
        int range = days == null || days.isBlank() ? 30 : Integer.parseInt(days);
        when(store.read(TODAY.minusDays(Math.max(range - 1, 14))))
                .thenReturn(new OpenMeteoUsageStore.Figures(totals, refused, first));
        return service.weatherCalls(days);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @DisplayName("the range defaults to 30 days, oldest first and ending today")
    void defaultRange(String days) {
        RunWeatherCallsResponse response = serve(days, null);

        assertThat(response.days()).isEqualTo(30);
        assertThat(response.daily()).hasSize(30);
        assertThat(response.daily().getFirst().date()).isEqualTo(TODAY.minusDays(29));
        assertThat(response.daily().getLast().date()).isEqualTo(TODAY);
    }

    @ParameterizedTest
    @ValueSource(strings = {"14", "30", "60"})
    @DisplayName("14, 30 and 60 are served")
    void ranges(String days) {
        assertThat(serve(days, null).daily()).hasSize(Integer.parseInt(days));
    }

    @ParameterizedTest
    @ValueSource(strings = {"7", "0", "-14", "90", "all", "14.5"})
    @DisplayName("any other range is refused")
    void badRange(String days) {
        assertThatThrownBy(() -> service.weatherCalls(days))
                .isInstanceOf(RunsRequestException.class)
                .hasMessage("days must be one of 14, 30 or 60");
    }

    @Test
    @DisplayName("an empty table serves nulls, never zeros, for days, typical, busiest and expected")
    void empty() {
        RunWeatherCallsResponse response = serve("14", null);

        assertThat(response.asOf()).isEqualTo(NOW);
        assertThat(response.dailyLimit()).isEqualTo(10_000);
        assertThat(response.usedToday()).isZero();
        assertThat(response.expectedByMidnight()).isNull();
        assertThat(response.busiestDay()).isNull();
        assertThat(response.typicalDay()).isNull();
        assertThat(response.limitReachedAt()).isNull();
        assertThat(response.daily()).allSatisfy(d -> {
            assertThat(d.total()).isNull();
            assertThat(d.groups()).isNull();
            assertThat(d.bySource()).isNull();
        });
        assertThat(response.daily().getLast().partial()).isTrue();
        assertThat(response.jobs()).hasSize(OpenMeteoSource.values().length).allSatisfy(j -> {
            assertThat(j.callsPerDay()).isNull();
            assertThat(j.share()).isNull();
        });
    }

    @Test
    @DisplayName("typical and busiest leave out today, the first day and days with no count")
    void fullDaysOnly() {
        day(6, OpenMeteoSource.OVERNIGHT, 9_999);
        day(4, OpenMeteoSource.OVERNIGHT, 1_000);
        day(3, OpenMeteoSource.OVERNIGHT, 4_000);
        day(2, OpenMeteoSource.OVERNIGHT, 2_000);
        day(1, OpenMeteoSource.OVERNIGHT, 3_000);
        day(0, OpenMeteoSource.OVERNIGHT, 20_000);

        RunWeatherCallsResponse response = serve("14", 6);

        assertThat(response.typicalDay()).isEqualTo(2_500.0);
        assertThat(response.busiestDay().date()).isEqualTo(TODAY.minusDays(3));
        assertThat(response.busiestDay().weightedCalls()).isEqualTo(4_000.0);
        assertThat(response.daily()).filteredOn(RunWeatherCallsResponse.Day::partial)
                .extracting(RunWeatherCallsResponse.Day::date)
                .containsExactly(TODAY.minusDays(6), TODAY);
        assertThat(response.daily().get(response.daily().size() - 6).total()).isNull();
    }

    @Test
    @DisplayName("an odd number of full days takes the middle one")
    void oddMedian() {
        day(3, OpenMeteoSource.ASTRO, 100);
        day(2, OpenMeteoSource.ASTRO, 900);
        day(1, OpenMeteoSource.ASTRO, 300);

        assertThat(serve("14", 10).typicalDay()).isEqualTo(300.0);
    }

    @Test
    @DisplayName("expected is used today plus, per source, its usual day less what it has used")
    void expected() {
        for (int ago = 1; ago <= 3; ago++) {
            day(ago, OpenMeteoSource.OVERNIGHT, 3_000);
            day(ago, OpenMeteoSource.SNOW, 900);
        }
        day(1, OpenMeteoSource.ADMIN_RUN, 500);
        day(0, OpenMeteoSource.OVERNIGHT, 3_200);
        day(0, OpenMeteoSource.SNOW, 300);

        RunWeatherCallsResponse response = serve("14", 10);

        // 3500 used, plus nothing for overnight (ran dearer than usual), 600 for snow, nothing for the
        // admin run (its usual day is zero).
        assertThat(response.usedToday()).isEqualTo(3_500.0);
        assertThat(response.expectedByMidnight()).isEqualTo(4_100.0);
    }

    @Test
    @DisplayName("expected needs three full days, and reads only the last fourteen")
    void expectedHistory() {
        day(2, OpenMeteoSource.SNOW, 900);
        day(1, OpenMeteoSource.SNOW, 900);
        assertThat(serve("14", 30).expectedByMidnight()).isNull();

        day(20, OpenMeteoSource.SNOW, 900);
        assertThat(serve("60", 30).expectedByMidnight()).isNull();

        day(14, OpenMeteoSource.SNOW, 900);
        assertThat(serve("14", 30).expectedByMidnight()).isEqualTo(900.0);
    }

    @Test
    @DisplayName("jobs are calls a full day and share, most first; groups fold night, snow, wildlife and other")
    void jobsAndGroups() {
        day(2, OpenMeteoSource.OVERNIGHT, 3_000);
        day(1, OpenMeteoSource.OVERNIGHT, 3_000);
        day(1, OpenMeteoSource.ASTRO, 640);
        day(1, OpenMeteoSource.SNOW, 290);
        day(1, OpenMeteoSource.WILDLIFE, 10);
        day(1, OpenMeteoSource.AURORA, 20);
        day(1, OpenMeteoSource.BRIEFING, 40);

        RunWeatherCallsResponse response = serve("14", 10);

        assertThat(response.jobs().getFirst().source()).isEqualTo("overnight");
        assertThat(response.jobs().getFirst().label()).isEqualTo("Overnight cycle");
        assertThat(response.jobs().getFirst().callsPerDay()).isEqualTo(3_000.0);
        assertThat(response.jobs().getFirst().share()).isCloseTo(6_000 / 7_000.0, within(1e-9));
        assertThat(response.jobs().get(1).source()).isEqualTo("astro");
        assertThat(response.jobs().get(1).callsPerDay()).isEqualTo(320.0);
        RunWeatherCallsResponse.Day yesterday = response.daily().get(response.daily().size() - 2);
        assertThat(yesterday.total()).isEqualTo(4_000.0);
        assertThat(yesterday.groups()).containsExactly(
                Map.entry("overnight", 3_000.0), Map.entry("afternoon", 0.0), Map.entry("evening", 0.0),
                Map.entry("night_snow_wildlife", 940.0), Map.entry("other", 60.0));
        assertThat(yesterday.bySource()).containsOnlyKeys("overnight", "astro", "snow", "wildlife", "aurora",
                "briefing");
    }

    @Test
    @DisplayName("limit reached is today's first refusal, and each day carries its own")
    void limitReached() {
        refused.put(TODAY, Instant.parse("2026-12-29T13:07:00Z"));
        refused.put(TODAY.minusDays(1), Instant.parse("2026-12-28T21:00:00Z"));

        RunWeatherCallsResponse response = serve("14", 2);

        assertThat(response.limitReachedAt()).isEqualTo(Instant.parse("2026-12-29T13:07:00Z"));
        assertThat(response.daily().get(response.daily().size() - 2).limitReachedAt())
                .isEqualTo(Instant.parse("2026-12-28T21:00:00Z"));
        verify(store).read(TODAY.minusDays(14));
    }
}
