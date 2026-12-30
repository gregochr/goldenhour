package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TriageDetails;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.ForecastHistory;
import com.gregochr.goldenhour.model.ForecastHistory.Point;
import com.gregochr.goldenhour.model.ForecastHistory.State;
import com.gregochr.goldenhour.model.LocationEvaluationView;
import com.gregochr.goldenhour.model.LocationEvaluationView.Source;
import com.gregochr.goldenhour.model.StabilitySkip;
import com.gregochr.goldenhour.model.TriageReason;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.ForecastRunDispositionRepository;
import com.gregochr.goldenhour.service.AsOfEventResolver.AsOfEvent;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Tests for {@link ForecastHistoryService}: the last point is what the card shows.
 */
@ExtendWith(MockitoExtension.class)
class ForecastHistoryServiceTest {

    private static final LocalDate DATE = LocalDate.of(2026, 12, 28);
    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 12, 28, 8, 21);
    private static final Instant EVENT_INSTANT = EVENT.toInstant(ZoneOffset.UTC);
    private static final Instant BEFORE = Instant.parse("2026-12-27T12:00:00Z");
    /** Two days ahead of the event, where the settledness rule still skips it. */
    private static final Instant TWO_BEFORE = Instant.parse("2026-12-26T12:00:00Z");
    private static final Instant AFTER = Instant.parse("2026-12-28T12:00:00Z");
    private static final Instant SCORED = Instant.parse("2026-12-27T02:00:00Z");
    private static final Instant CACHED = Instant.parse("2026-12-27T06:00:00Z");

    private static final LocationEntity FARM = LocationEntity.builder()
            .id(7L).name("Example Farm shore").lat(55).lon(-1.6).build();

    @Mock
    private LocationService locationService;
    @Mock
    private SolarEventFreshness solarEventFreshness;
    @Mock
    private EvaluationViewService evaluationViewService;
    @Mock
    private AsOfEventResolver asOfEventResolver;
    @Mock
    private ForecastEvaluationRepository forecastEvaluationRepository;
    @Mock
    private ForecastRunDispositionRepository dispositionRepository;

    private ForecastHistoryService service(Instant now) {
        return new ForecastHistoryService(locationService, solarEventFreshness, evaluationViewService,
                asOfEventResolver, forecastEvaluationRepository, dispositionRepository,
                Clock.fixed(now, ZoneOffset.UTC));
    }

    private void given(List<ForecastEvaluationEntity> rows, List<StabilitySkip> skips) {
        lenient().when(locationService.findAllEnabled()).thenReturn(List.of(FARM));
        when(solarEventFreshness.eventTime(FARM, DATE, TargetType.SUNRISE)).thenReturn(EVENT);
        when(forecastEvaluationRepository.findScoredByEventInstant(List.of(7L), DATE, TargetType.SUNRISE,
                EVENT_INSTANT)).thenReturn(rows);
        when(dispositionRepository.findStabilitySkipsOfSlot("Example Farm shore", DATE, "SUNRISE",
                EVENT_INSTANT)).thenReturn(skips);
    }

    private static ForecastEvaluationEntity row(Integer stars, TriageReason reason) {
        return ForecastEvaluationEntity.builder()
                .forecastRunAt(LocalDateTime.of(2026, 12, 27, 1, 50))
                .scoredAt(SCORED)
                .rating(stars)
                .triage(reason == null ? null : TriageDetails.builder().reason(reason).build())
                .build();
    }

    private static LocationEvaluationView view(Source source, Integer rating, TriageReason reason,
            Instant at) {
        return new LocationEvaluationView(7L, "Example Farm shore", null, null, DATE, TargetType.SUNRISE,
                source, rating, null, null, null, reason, null, null, at, DisplayVerdict.AWAITING,
                null, null, null, null);
    }

    private void serves(LocationEvaluationView view) {
        when(evaluationViewService.forLocation(7L, DATE, TargetType.SUNRISE)).thenReturn(view);
    }

    private ForecastHistory live() {
        return service(BEFORE).history(7L, DATE, TargetType.SUNRISE);
    }

    private ForecastHistory past() {
        return service(AFTER).history(7L, DATE, TargetType.SUNRISE);
    }

    @Test
    @DisplayName("an unknown or disabled place is not found")
    void unknownPlace() {
        when(locationService.findAllEnabled()).thenReturn(List.of(FARM));

        assertThatThrownBy(() -> service(BEFORE).history(8L, DATE, TargetType.SUNRISE))
                .isInstanceOf(NoSuchElementException.class);
    }

    @ParameterizedTest
    @EnumSource(names = {"WOODLAND", "BLUEBELL", "WILDLIFE"})
    @DisplayName("woodland, bluebell and pure wildlife places have no history")
    void placesWithNoHistory(LocationType type) {
        when(locationService.findAllEnabled()).thenReturn(List.of(LocationEntity.builder()
                .id(9L).name("Example Wood").locationType(Set.of(type)).build()));

        assertThat(service(BEFORE).history(9L, DATE, TargetType.SUNRISE)).isEqualTo(ForecastHistory.EMPTY);
        verifyNoInteractions(forecastEvaluationRepository, evaluationViewService, asOfEventResolver);
    }

    @Test
    @DisplayName("a slot with no event time has no history")
    void noEventTime() {
        when(locationService.findAllEnabled()).thenReturn(List.of(FARM));

        assertThat(service(BEFORE).history(7L, DATE, TargetType.SUNRISE)).isEqualTo(ForecastHistory.EMPTY);
        verifyNoInteractions(forecastEvaluationRepository);
    }

    @Test
    @DisplayName("live: a cached rating that differs from the row is the last point, at its own instant")
    void liveCacheAppended() {
        given(List.of(row(4, null)), List.of());
        serves(view(Source.CACHED_EVALUATION, 3, null, CACHED));

        assertThat(live().points()).containsExactly(new Point(SCORED, State.RATED, 4, false),
                new Point(CACHED, State.RATED, 3, false));
    }

    @Test
    @DisplayName("live: a served rating with no row at all is the only point")
    void liveServedWithNoRow() {
        given(List.of(), List.of());
        serves(view(Source.CACHED_EVALUATION, 4, null, CACHED));

        assertThat(live().points()).containsExactly(new Point(CACHED, State.RATED, 4, false));
    }

    @Test
    @DisplayName("live: a cached stand-down and a cached entry with no opinion")
    void liveCachedStandDownAndNothing() {
        given(List.of(), List.of());
        serves(view(Source.CACHED_EVALUATION, null, TriageReason.HIGH_CLOUD, CACHED));
        assertThat(live().points()).containsExactly(new Point(CACHED, State.STOOD_DOWN, null, false));

        serves(view(Source.CACHED_EVALUATION, null, null, CACHED));
        assertThat(live()).isEqualTo(ForecastHistory.EMPTY);
    }

    @Test
    @DisplayName("live: a view won by a row is dated by that row's scoring")
    void liveRowWon() {
        ForecastEvaluationEntity row = row(3, null);
        Instant submitted = EvaluationViewService.forecastRunInstant(row);
        given(List.of(row), List.of());
        serves(view(Source.FORECAST_EVALUATION_SCORED, 3, null, submitted));

        assertThat(live().points()).containsExactly(new Point(SCORED, State.RATED, 3, false));
    }

    @Test
    @DisplayName("live: a view won by a row that was never scored has no honest instant")
    void liveRowWithoutScoredInstant() {
        given(List.of(row(4, null)), List.of());
        serves(view(Source.FORECAST_EVALUATION_SCORED, 2, null, Instant.parse("2026-12-27T05:00:00Z")));
        assertThat(live()).isEqualTo(ForecastHistory.EMPTY);

        serves(view(Source.FORECAST_EVALUATION_SCORED, 2, null,
                EvaluationViewService.forecastRunInstant(row(4, null))));
        assertThat(live()).isEqualTo(ForecastHistory.EMPTY);
    }

    @Test
    @DisplayName("live: nothing served matches a trailing skip")
    void liveRetracted() {
        given(List.of(row(4, null)), List.of(new StabilitySkip(CACHED, 1)));
        serves(view(Source.NONE, null, null, null));

        assertThat(live().points()).containsExactly(new Point(SCORED, State.RATED, 4, false),
                new Point(CACHED, State.NOT_RATED, null, false));
    }

    @Test
    @DisplayName("past: the served result is the last point")
    void pastResult() {
        given(List.of(row(4, null)), List.of());
        BriefingEvaluationResult result = new BriefingEvaluationResult("Example Farm shore", 3, null, null,
                null).withEvaluatedAt(CACHED);
        when(asOfEventResolver.resolve(FARM, DATE, TargetType.SUNRISE, EVENT_INSTANT))
                .thenReturn(new AsOfEvent(result, null, CACHED, null, 3, null));

        assertThat(past().points()).containsExactly(new Point(SCORED, State.RATED, 4, false),
                new Point(CACHED, State.RATED, 3, false));
    }

    @Test
    @DisplayName("past: the as-of-event row, rated or stood down, speaks without a result")
    void pastRow() {
        ForecastEvaluationEntity rated = row(5, null);
        given(List.of(rated), List.of());
        when(asOfEventResolver.resolve(FARM, DATE, TargetType.SUNRISE, EVENT_INSTANT))
                .thenReturn(new AsOfEvent(null, 1L, SCORED, null, 5, rated));
        assertThat(past().points()).containsExactly(new Point(SCORED, State.RATED, 5, false));

        ForecastEvaluationEntity down = row(null, TriageReason.HIGH_CLOUD);
        given(List.of(down), List.of());
        when(asOfEventResolver.resolve(FARM, DATE, TargetType.SUNRISE, EVENT_INSTANT))
                .thenReturn(new AsOfEvent(null, 1L, SCORED, null, null, down));
        assertThat(past().points()).containsExactly(new Point(SCORED, State.STOOD_DOWN, null, false));
    }

    @Test
    @DisplayName("past: nothing shown at the event gives nothing")
    void pastNothing() {
        given(List.of(row(4, null)), List.of());
        when(asOfEventResolver.resolve(FARM, DATE, TargetType.SUNRISE, EVENT_INSTANT))
                .thenReturn(AsOfEvent.NONE);

        assertThat(past()).isEqualTo(ForecastHistory.EMPTY);
    }

    @Test
    @DisplayName("read gives the served state and star with the history, whose last point they match")
    void readGivesTheCardsStar() {
        given(List.of(row(4, null)), List.of());
        serves(view(Source.CACHED_EVALUATION, 3, null, CACHED));

        ForecastHistoryService.Reading reading = service(BEFORE).read(FARM, DATE, TargetType.SUNRISE);

        assertThat(reading.state()).isEqualTo(State.RATED);
        assertThat(reading.stars()).isEqualTo(3);
        assertThat(reading.history().points().getLast().stars()).isEqualTo(reading.stars());
    }

    @Test
    @DisplayName("read keeps the state where there is no honest history to give")
    void readKeepsStateWithAnEmptyHistory() {
        given(List.of(), List.of());
        serves(view(Source.CACHED_EVALUATION, 4, null, null));

        ForecastHistoryService.Reading reading = service(BEFORE).read(FARM, DATE, TargetType.SUNRISE);

        assertThat(reading.history()).isEqualTo(ForecastHistory.EMPTY);
        assertThat(reading.state()).isEqualTo(State.RATED);
        assertThat(reading.stars()).isEqualTo(4);
    }

    @Test
    @DisplayName("read of a slot with no history is not rated, and looks up no place")
    void readWithNothingToShow() {
        assertThat(service(BEFORE).read(FARM, DATE, TargetType.SUNRISE)).isEqualTo(
                new ForecastHistoryService.Reading(State.NOT_RATED, null, ForecastHistory.EMPTY, false));
        verifyNoInteractions(locationService);
    }

    @ParameterizedTest(name = "latest skip {0} days ahead -> {1}")
    @CsvSource({"3,true", "2,true", "1,false", "4,false"})
    @DisplayName("a slot only ever skipped has no history but keeps the latest skip's flag")
    void onlySkippedKeepsTooChangeable(int daysAhead, boolean expected) {
        given(List.of(), List.of(new StabilitySkip(SCORED.minusSeconds(3600), 3),
                new StabilitySkip(SCORED, daysAhead), new StabilitySkip(AFTER, 3 - (expected ? 0 : 1))));
        serves(view(Source.NONE, null, null, null));

        ForecastHistoryService.Reading reading = service(TWO_BEFORE).read(FARM, DATE, TargetType.SUNRISE);

        assertThat(reading.history()).isEqualTo(ForecastHistory.EMPTY.withTooChangeable(expected));
        assertThat(reading.tooChangeable()).isEqualTo(expected);
    }

    @Test
    @DisplayName("a slot sent to Claude since the skip is waiting for its answer, so the weather is not blamed")
    void sentSinceTheSkipIsNotTooChangeable() {
        given(List.of(), List.of(new StabilitySkip(SCORED, 3)));
        serves(view(Source.NONE, null, null, null));
        when(forecastEvaluationRepository.existsSubmittedSince(7L, DATE, TargetType.SUNRISE,
                LocalDateTime.ofInstant(SCORED, ZoneOffset.UTC))).thenReturn(true);

        ForecastHistoryService.Reading reading = service(TWO_BEFORE).read(FARM, DATE, TargetType.SUNRISE);

        assertThat(reading.tooChangeable()).isFalse();
        assertThat(reading.history().tooChangeable()).isFalse();
    }

    @Test
    @DisplayName("a tide-only stand-down is not the weather being changeable")
    void standDownIsNotTooChangeable() {
        given(List.of(), List.of(new StabilitySkip(SCORED, 3)));
        serves(view(Source.CACHED_EVALUATION, null, TriageReason.TIDE_MISALIGNED, CACHED));

        assertThat(service(TWO_BEFORE).read(FARM, DATE, TargetType.SUNRISE).tooChangeable()).isFalse();
    }

    @Test
    @DisplayName("a rated slot is never too changeable, whatever was skipped before")
    void ratedIsNeverTooChangeable() {
        given(List.of(), List.of(new StabilitySkip(SCORED, 3)));
        serves(view(Source.CACHED_EVALUATION, 4, null, CACHED));

        assertThat(service(TWO_BEFORE).read(FARM, DATE, TargetType.SUNRISE).tooChangeable()).isFalse();
    }

    @ParameterizedTest(name = "read at {0}")
    @CsvSource({"2026-12-27T12:00:00Z", "2026-12-28T06:00:00Z"})
    @DisplayName("a slot skipped two days off but read nearer than that is not blamed on changeable weather")
    void nearerThanTwoDaysIsNotTooChangeable(String readAt) {
        given(List.of(), List.of(new StabilitySkip(SCORED.minusSeconds(86_400), 2)));
        serves(view(Source.NONE, null, null, null));

        ForecastHistoryService.Reading reading = service(Instant.parse(readAt)).read(FARM, DATE, TargetType.SUNRISE);

        assertThat(reading.tooChangeable()).isFalse();
        assertThat(reading.history().tooChangeable()).isFalse();
    }

    @Test
    @DisplayName("a failed forecast since the skip is why there is no rating, not the weather")
    void errorSinceTheSkipIsNotTooChangeable() {
        given(List.of(), List.of(new StabilitySkip(SCORED, 3)));
        serves(view(Source.NONE, null, null, null));
        when(dispositionRepository.existsSkippedErrorSince("Example Farm shore", DATE, "SUNRISE", SCORED))
                .thenReturn(true);

        ForecastHistoryService.Reading reading = service(TWO_BEFORE).read(FARM, DATE, TargetType.SUNRISE);

        assertThat(reading.tooChangeable()).isFalse();
        assertThat(reading.history().tooChangeable()).isFalse();
    }
}
