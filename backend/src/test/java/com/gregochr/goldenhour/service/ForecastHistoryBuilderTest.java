package com.gregochr.goldenhour.service;

import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.ParameterizedTest;
import com.gregochr.goldenhour.entity.LowCloudBlendDetails;
import com.gregochr.goldenhour.entity.BatchState;
import com.gregochr.goldenhour.entity.DirectionalCloudDetails;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.TriageDetails;
import com.gregochr.goldenhour.model.ForecastHistory;
import com.gregochr.goldenhour.model.ForecastHistory.Move;
import com.gregochr.goldenhour.model.ForecastHistory.Point;
import com.gregochr.goldenhour.model.ForecastHistory.State;
import com.gregochr.goldenhour.model.StabilitySkip;
import com.gregochr.goldenhour.model.TriageReason;
import com.gregochr.goldenhour.service.ForecastHistoryBuilder.Served;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Tests for {@link ForecastHistoryBuilder}.
 */
class ForecastHistoryBuilderTest {

    private static final Instant EVENT = Instant.parse("2026-12-28T08:21:00Z");

    private static Instant hoursBefore(double hours) {
        return EVENT.minus(Duration.ofMinutes(Math.round(hours * 60)));
    }

    /** A row submitted ten minutes before it was scored, {@code hours} before the event. */
    private static ForecastEvaluationEntity rated(double hours, int stars) {
        return row(hours, stars, null, null);
    }

    private static ForecastEvaluationEntity stoodDown(double hours) {
        return row(hours, null, TriageReason.HIGH_CLOUD, null);
    }

    private static ForecastEvaluationEntity row(double hours, Integer stars, TriageReason reason,
            Integer solarLow) {
        Instant scored = hoursBefore(hours);
        return ForecastEvaluationEntity.builder()
                .forecastRunAt(LocalDateTime.ofInstant(scored.minusSeconds(600), ZoneOffset.UTC))
                .scoredAt(scored)
                .rating(stars)
                .triage(reason == null ? null : TriageDetails.builder().reason(reason).build())
                .directionalCloud(solarLow == null ? null
                        : DirectionalCloudDetails.builder().solarLow(solarLow).build())
                .build();
    }

    private static Served shows(ForecastEvaluationEntity row) {
        State state = row.getRating() != null ? State.RATED : State.STOOD_DOWN;
        return new Served(state, row.getRating(), row.getScoredAt(), row);
    }

    private static ForecastHistory build(Served served, ForecastEvaluationEntity... rows) {
        return ForecastHistoryBuilder.build(List.of(rows), List.of(), EVENT, served);
    }

    private static List<Integer> stars(ForecastHistory history) {
        return history.points().stream().map(Point::stars).toList();
    }

    private static List<State> states(ForecastHistory history) {
        return history.points().stream().map(Point::state).toList();
    }

    @Test
    @DisplayName("nothing stored and nothing shown is empty")
    void nothing() {
        assertThat(ForecastHistoryBuilder.build(List.of(), List.of(), EVENT, Served.NOTHING))
                .isEqualTo(ForecastHistory.EMPTY);
    }

    @Test
    @DisplayName("each state is a point at its own instant, oldest first")
    void eachState() {
        ForecastEvaluationEntity first = rated(30, 3);
        ForecastEvaluationEntity last = stoodDown(6);

        ForecastHistory history = ForecastHistoryBuilder.build(List.of(last, first),
                List.of(new StabilitySkip(hoursBefore(18), 1)), EVENT, shows(last));

        assertThat(history.points()).containsExactly(
                new Point(hoursBefore(30), State.RATED, 3, false),
                new Point(hoursBefore(18), State.NOT_RATED, null, false),
                new Point(hoursBefore(6), State.STOOD_DOWN, null, false));
        assertThat(history.move()).isNull();
        assertThat(history.reason()).isNull();
    }

    @Test
    @DisplayName("a skip two or three days ahead is too changeable, others are not")
    void tooChangeable() {
        ForecastEvaluationEntity first = rated(60, 3);
        List<StabilitySkip> skips = List.of(new StabilitySkip(hoursBefore(50), 2),
                new StabilitySkip(hoursBefore(40), 3), new StabilitySkip(hoursBefore(30), 4),
                new StabilitySkip(hoursBefore(20), 1), new StabilitySkip(hoursBefore(10), null));

        ForecastHistory history = ForecastHistoryBuilder.build(List.of(first), skips, EVENT,
                Served.NOTHING);

        assertThat(history.points()).extracting(Point::tooChangeable)
                .containsExactly(false, true, true, false, false, false);
    }

    @Test
    @DisplayName("a move down and a move up")
    void moves() {
        ForecastEvaluationEntity four = rated(20, 4);
        ForecastEvaluationEntity three = rated(5, 3);

        assertThat(build(shows(three), four, three).move())
                .isEqualTo(new Move(4, 3, hoursBefore(5), false));
        assertThat(build(shows(four), rated(30, 2), four).move())
                .isEqualTo(new Move(2, 4, hoursBefore(20), false));
    }

    @Test
    @DisplayName("4, 3, 3 is still a move, at the first of the final run")
    void moveSurvivesARepeat() {
        ForecastEvaluationEntity last = rated(5, 3);

        ForecastHistory history = build(shows(last), rated(30, 4), rated(12, 3), last);

        assertThat(history.move()).isEqualTo(new Move(4, 3, hoursBefore(12), false));
        assertThat(stars(history)).containsExactly(4, 3, 3);
    }

    @Test
    @DisplayName("a gap between the two stars marks the move and gives no reason; a gap elsewhere does not")
    void gapAcrossTheMove() {
        ForecastEvaluationEntity four = row(30, 4, null, 0);
        ForecastEvaluationEntity three = row(5, 3, null, 90);

        ForecastHistory across = ForecastHistoryBuilder.build(List.of(four, three),
                List.of(new StabilitySkip(hoursBefore(15), 1)), EVENT, shows(three));
        assertThat(across.move()).isEqualTo(new Move(4, 3, hoursBefore(5), true));
        assertThat(across.reason()).isNull();

        ForecastHistory before = ForecastHistoryBuilder.build(List.of(four, three),
                List.of(new StabilitySkip(hoursBefore(40), 2)), EVENT, shows(three));
        assertThat(before.move()).isEqualTo(new Move(4, 3, hoursBefore(5), false));
        assertThat(before.reason()).isEqualTo(ForecastHistoryBuilder.MORE_LOW_CLOUD);
    }

    @Test
    @DisplayName("leading not-rated points are dropped, and only leading ones")
    void leadingGapsDropped() {
        ForecastEvaluationEntity three = rated(20, 3);

        ForecastHistory history = ForecastHistoryBuilder.build(List.of(three),
                List.of(new StabilitySkip(hoursBefore(70), 4), new StabilitySkip(hoursBefore(46), 2),
                        new StabilitySkip(hoursBefore(10), 1)),
                EVENT, Served.NOTHING);

        assertThat(states(history)).containsExactly(State.RATED, State.NOT_RATED);
    }

    @Test
    @DisplayName("only skips and nothing shown is empty")
    void onlySkips() {
        assertThat(ForecastHistoryBuilder.build(List.of(), List.of(new StabilitySkip(hoursBefore(70), 3)),
                EVENT, Served.NOTHING)).isEqualTo(ForecastHistory.EMPTY);
    }

    @Test
    @DisplayName("rows after the event and before the four-day window are dropped")
    void windowBounds() {
        ForecastEvaluationEntity inside = rated(96, 2);
        ForecastEvaluationEntity last = rated(0, 3);

        ForecastHistory history = build(shows(last), rated(96.5, 1), inside, last, rated(-1, 5));

        assertThat(stars(history)).containsExactly(2, 3);
    }

    @Test
    @DisplayName("PENDING, ABANDONED, unscored and silent rows are never points")
    void rowsThatSayNothing() {
        ForecastEvaluationEntity pending = rated(20, 1);
        pending.setBatchState(BatchState.PENDING);
        ForecastEvaluationEntity abandoned = rated(18, 1);
        abandoned.setBatchState(BatchState.ABANDONED);
        ForecastEvaluationEntity unscored = rated(16, 1);
        unscored.setScoredAt(null);
        ForecastEvaluationEntity silent = row(14, null, null, null);
        ForecastEvaluationEntity last = rated(5, 3);
        last.setBatchState(BatchState.SCORED);

        ForecastHistory history = build(shows(last), pending, abandoned, unscored, silent, last);

        assertThat(stars(history)).containsExactly(3);
    }

    @Test
    @DisplayName("a late batch is dropped and the normal row beside it kept")
    void lateRow() {
        ForecastEvaluationEntity normal = rated(20, 4);
        ForecastEvaluationEntity late = rated(8, 1);
        late.setForecastRunAt(normal.getForecastRunAt().minusHours(3));

        ForecastHistory history = build(shows(normal), normal, late);

        assertThat(stars(history)).containsExactly(4);
        assertThat(history.move()).isNull();
    }

    @Test
    @DisplayName("an older submission scored before a newer one was recorded is kept")
    void overlappingButNotLate() {
        ForecastEvaluationEntity older = rated(20, 4);
        ForecastEvaluationEntity newer = rated(19.95, 3);

        assertThat(stars(build(shows(newer), older, newer))).containsExactly(4, 3);
    }

    @Test
    @DisplayName("two rows scored together: the later submission speaks")
    void scoredAtTheSameInstant() {
        ForecastEvaluationEntity older = rated(10, 4);
        ForecastEvaluationEntity newer = rated(10, 3);
        older.setForecastRunAt(older.getForecastRunAt().minusHours(1));

        assertThat(stars(build(shows(newer), older, newer))).containsExactly(3);
    }

    @Test
    @DisplayName("a stability skip between a row's submission and its scoring makes it late")
    void skipBeforeScoring() {
        ForecastEvaluationEntity first = rated(30, 4);
        ForecastEvaluationEntity late = rated(10, 1);
        late.setForecastRunAt(LocalDateTime.ofInstant(hoursBefore(20), ZoneOffset.UTC));

        ForecastHistory history = ForecastHistoryBuilder.build(List.of(first, late),
                List.of(new StabilitySkip(hoursBefore(15), 1)), EVENT, Served.NOTHING);

        assertThat(states(history)).containsExactly(State.RATED, State.NOT_RATED);
        assertThat(stars(history)).containsExactly(4, null);
    }

    @Test
    @DisplayName("a skip at the instant a row was scored counts against it; one at its submission does not")
    void skipBoundaries() {
        ForecastEvaluationEntity first = rated(30, 4);
        ForecastEvaluationEntity second = rated(10, 3);

        ForecastHistory atScoring = ForecastHistoryBuilder.build(List.of(first, second),
                List.of(new StabilitySkip(second.getScoredAt(), 1)), EVENT, Served.NOTHING);
        assertThat(stars(atScoring)).containsExactly(4, null);

        Instant submitted = second.getForecastRunAt().toInstant(ZoneOffset.UTC);
        ForecastHistory atSubmission = ForecastHistoryBuilder.build(List.of(first, second),
                List.of(new StabilitySkip(submitted, 1)), EVENT, shows(second));
        assertThat(stars(atSubmission)).containsExactly(4, null, 3);
    }

    @Test
    @DisplayName("a served rating with no row is the only point")
    void servedWithNoRow() {
        ForecastHistory history = ForecastHistoryBuilder.build(List.of(), List.of(), EVENT,
                new Served(State.RATED, 4, hoursBefore(6), null));

        assertThat(history.points()).containsExactly(new Point(hoursBefore(6), State.RATED, 4, false));
    }

    @Test
    @DisplayName("a served state newer than the rows is added at its own instant")
    void servedAppended() {
        ForecastHistory history = build(new Served(State.RATED, 2, hoursBefore(3), null), rated(20, 4));

        assertThat(stars(history)).containsExactly(4, 2);
        assertThat(history.move()).isEqualTo(new Move(4, 2, hoursBefore(3), false));
        assertThat(history.reason()).isNull();
    }

    @Test
    @DisplayName("a served state older than disagreeing points removes what the reader never saw")
    void servedOlderThanStored() {
        ForecastHistory replaced = build(new Served(State.RATED, 2, hoursBefore(12), null),
                rated(20, 4), rated(5, 5));
        assertThat(stars(replaced)).containsExactly(4, 2);

        ForecastHistory alreadyThere = build(new Served(State.RATED, 4, hoursBefore(19.9), null),
                rated(20, 4), rated(5, 5));
        assertThat(stars(alreadyThere)).containsExactly(4);
    }

    @Test
    @DisplayName("a served state at or before every point replaces them all")
    void servedOlderThanEverything() {
        ForecastHistory history = build(new Served(State.RATED, 2, hoursBefore(20), null), rated(20, 4));

        assertThat(stars(history)).containsExactly(2);
    }

    @Test
    @DisplayName("no honest instant for a disagreeing served state gives nothing")
    void noHonestInstant() {
        assertThat(build(new Served(State.RATED, 2, null, null), rated(20, 4)))
                .isEqualTo(ForecastHistory.EMPTY);
        assertThat(build(new Served(State.RATED, 2, hoursBefore(-1), null), rated(20, 4)))
                .isEqualTo(ForecastHistory.EMPTY);
        assertThat(build(Served.NOTHING, rated(20, 4))).isEqualTo(ForecastHistory.EMPTY);
    }

    @Test
    @DisplayName("a served state older than the window is still the last point")
    void servedBeforeWindow() {
        ForecastHistory history = build(new Served(State.RATED, 3, hoursBefore(120), null));

        assertThat(history.points()).containsExactly(new Point(hoursBefore(120), State.RATED, 3, false));
    }

    @Test
    @DisplayName("a stood down served state agrees with a stood down row")
    void servedStandDownMatches() {
        ForecastEvaluationEntity last = stoodDown(4);

        ForecastHistory history = build(new Served(State.STOOD_DOWN, null, null, null), rated(20, 3), last);

        assertThat(states(history)).containsExactly(State.RATED, State.STOOD_DOWN);
    }

    @Test
    @DisplayName("less low cloud explains a rise; an appended row supplies its own cloud")
    void reasonForARise() {
        ForecastEvaluationEntity two = row(30, 2, null, 70);
        ForecastEvaluationEntity four = row(5, 4, null, 50);

        assertThat(build(shows(four), two, four).reason())
                .isEqualTo(ForecastHistoryBuilder.LESS_LOW_CLOUD);
        assertThat(build(new Served(State.RATED, 4, hoursBefore(5), four), two).reason())
                .isEqualTo(ForecastHistoryBuilder.LESS_LOW_CLOUD);
    }

    @Test
    @DisplayName("no reason when the cloud moved the wrong way, too little, or is missing")
    void noReason() {
        assertThat(reasonBetween(4, 50, 3, 69)).isNull();
        assertThat(reasonBetween(4, 50, 3, 70)).isEqualTo(ForecastHistoryBuilder.MORE_LOW_CLOUD);
        assertThat(reasonBetween(4, 80, 3, 20)).isNull();
        assertThat(reasonBetween(2, 20, 3, 80)).isNull();
        assertThat(reasonBetween(2, 50, 3, 31)).isNull();
        assertThat(reasonBetween(4, null, 3, 70)).isNull();
        assertThat(reasonBetween(4, 50, 3, null)).isNull();
    }

    private static String reasonBetween(int from, Integer fromLow, int to, Integer toLow) {
        ForecastEvaluationEntity before = row(20, from, null, fromLow);
        ForecastEvaluationEntity after = row(5, to, null, toLow);
        return build(shows(after), before, after).reason();
    }

    @Test
    @DisplayName("twelve points are not thinned")
    void twelveKept() {
        List<ForecastEvaluationEntity> rows = new ArrayList<>();
        for (int i = 12; i >= 1; i--) {
            rows.add(rated(i, 3));
        }

        ForecastHistory history = ForecastHistoryBuilder.build(rows, List.of(), EVENT, shows(rows.getLast()));

        assertThat(history.points()).hasSize(12);
    }

    @Test
    @DisplayName("thinning removes the oldest middles of runs and keeps every change")
    void thinningKeepsChanges() {
        int[] sequence = {4, 4, 4, 4, 4, 4, 4, 2, 2, 2, 2, 2, 3, 3};
        List<ForecastEvaluationEntity> rows = new ArrayList<>();
        for (int i = 0; i < sequence.length; i++) {
            rows.add(rated(40 - i, sequence[i]));
        }

        ForecastHistory history = ForecastHistoryBuilder.build(rows, List.of(), EVENT, shows(rows.getLast()));

        assertThat(stars(history)).containsExactly(4, 4, 4, 4, 4, 2, 2, 2, 2, 2, 3, 3);
        assertThat(history.points().getFirst().at()).isEqualTo(hoursBefore(40));
        assertThat(history.points().get(1).at()).isEqualTo(hoursBefore(37));
        assertThat(history.move()).isEqualTo(new Move(2, 3, hoursBefore(28), false));
    }

    @Test
    @DisplayName("more changes than twelve drops the oldest, and never opens on a gap")
    void tooManyChanges() {
        List<ForecastEvaluationEntity> rows = new ArrayList<>();
        for (int i = 0; i < 13; i++) {
            rows.add(rated(60 - (i * 2), 2 + (i % 2)));
        }
        List<StabilitySkip> skips = List.of(new StabilitySkip(hoursBefore(57), 1));

        ForecastHistory history = ForecastHistoryBuilder.build(rows, skips, EVENT, shows(rows.getLast()));

        assertThat(history.points()).hasSize(11);
        assertThat(history.points().getFirst().state()).isEqualTo(State.RATED);
        assertThat(history.points().getLast().at()).isEqualTo(rows.getLast().getScoredAt());
    }

    /** A row the blend rescued: today's figure was 85, the row holds the blend's {@code solarLow}. */
    private static ForecastEvaluationEntity rescued(double hours, int stars, int solarLow) {
        ForecastEvaluationEntity row = row(hours, stars, null, solarLow);
        row.setLowCloudBlend(LowCloudBlendDetails.builder().metSolarLowCloud(85).blendSolarLowCloud(solarLow)
                .blendFarSolarLowCloud(20).rescue(true).build());
        return row;
    }

    @Test
    @DisplayName("a move between today's figure and a blended one has no cloud reason, either way round")
    void noCloudReasonAcrossTheBlend() {
        ForecastEvaluationEntity refused = row(30, 2, null, 85);
        ForecastEvaluationEntity after = rescued(5, 4, 40);

        ForecastHistory up = build(shows(after), refused, after);

        assertThat(up.move()).isEqualTo(new Move(2, 4, hoursBefore(5), false));
        assertThat(up.reason()).isNull();

        ForecastEvaluationEntity before = rescued(30, 4, 40);
        ForecastEvaluationEntity later = row(5, 2, null, 85);
        assertThat(build(shows(later), before, later).reason()).isNull();
    }

    @Test
    @DisplayName("a served state added at its own instant carries its row's blend with it")
    void servedRowCarriesTheBlend() {
        ForecastEvaluationEntity refused = row(30, 2, null, 85);

        ForecastHistory history = build(shows(rescued(5, 4, 40)), refused);

        assertThat(history.move()).isEqualTo(new Move(2, 4, hoursBefore(5), false));
        assertThat(history.reason()).isNull();
    }

    @ParameterizedTest
    @CsvSource({"30, 55", "55, 30"})
    @DisplayName("two blended rows still give their cloud reason")
    void cloudReasonBetweenTwoBlendedRows(int first, int second) {
        int from = first < second ? 4 : 3;
        int to = first < second ? 3 : 4;
        ForecastEvaluationEntity before = rescued(30, from, first);
        ForecastEvaluationEntity after = rescued(5, to, second);

        assertThat(build(shows(after), before, after).reason()).isEqualTo(
                first < second ? ForecastHistoryBuilder.MORE_LOW_CLOUD : ForecastHistoryBuilder.LESS_LOW_CLOUD);
    }

    /** A further-ahead row the blend replaced: no rescue flag, and the figure may equal today's. */
    private static ForecastEvaluationEntity swapped(double hours, int stars, int solarLow, int met) {
        ForecastEvaluationEntity row = row(hours, stars, null, solarLow);
        row.setLowCloudBlend(LowCloudBlendDetails.builder().metSolarLowCloud(met).blendSolarLowCloud(solarLow)
                .used(true).build());
        return row;
    }

    @ParameterizedTest
    @CsvSource({"40, 85", "40, 40"})
    @DisplayName("further ahead, a used row and today's row give no cloud reason, even with an equal cone")
    void noCloudReasonForASwappedRow(int solarLow, int met) {
        ForecastEvaluationEntity refused = row(30, 2, null, 85);
        ForecastEvaluationEntity after = swapped(5, 4, solarLow, met);
        ForecastEvaluationEntity earlier = swapped(30, 4, solarLow, met);
        ForecastEvaluationEntity later = row(5, 2, null, 85);

        assertThat(build(shows(after), refused, after).reason()).isNull();
        assertThat(build(shows(later), earlier, later).reason()).isNull();
    }

    @Test
    @DisplayName("a further-ahead row the blend did not replace compares as today's")
    void notUsedRowsCompareAsBefore() {
        ForecastEvaluationEntity before = row(30, 2, null, 85);
        ForecastEvaluationEntity after = row(5, 4, null, 40);
        after.setLowCloudBlend(LowCloudBlendDetails.builder().metSolarLowCloud(40).blendSolarLowCloud(30)
                .used(false).build());

        assertThat(build(shows(after), before, after).reason())
                .isEqualTo(ForecastHistoryBuilder.LESS_LOW_CLOUD);
    }

    @Test
    @DisplayName("a row that only would have been rescued (record mode) compares as today's")
    void recordModeRowsCompareAsBefore() {
        ForecastEvaluationEntity before = row(30, 2, null, 85);
        before.setLowCloudBlend(new LowCloudBlendDetails(85, 40, 20, true, null, null, null, null, null, null, null));
        ForecastEvaluationEntity after = row(5, 4, null, 40);

        assertThat(build(shows(after), before, after).reason())
                .isEqualTo(ForecastHistoryBuilder.LESS_LOW_CLOUD);
    }
}
