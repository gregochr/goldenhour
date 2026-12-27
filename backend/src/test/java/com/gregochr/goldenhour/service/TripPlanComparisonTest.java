package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.ForecastHistory;
import com.gregochr.goldenhour.model.ForecastHistory.Move;
import com.gregochr.goldenhour.model.ForecastHistory.Point;
import com.gregochr.goldenhour.model.TripPlanUpdate;
import com.gregochr.goldenhour.model.TripPlanUpdate.Before;
import com.gregochr.goldenhour.model.TripPlanUpdate.Place;
import com.gregochr.goldenhour.model.TripPlanUpdate.State;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Tests for {@link TripPlanComparison}: the baseline, what stood there, what is fresh, why, and which is best.
 */
class TripPlanComparisonTest {

    private static final LocalDate DATE = LocalDate.of(2026, 12, 28);
    /** 22:00 UK the evening before the sunrise (GMT). */
    private static final Instant BASELINE = Instant.parse("2026-12-27T22:00:00Z");
    private static final Instant EVENING = Instant.parse("2026-12-27T18:00:00Z");
    private static final Instant OVERNIGHT = Instant.parse("2026-12-28T04:30:00Z");

    private static TripPlanComparison at(Instant now) {
        return new TripPlanComparison(Clock.fixed(now, ZoneOffset.UTC));
    }

    private static TripPlanComparison morning() {
        return at(Instant.parse("2026-12-28T05:00:00Z"));
    }

    private static Point rated(Instant at, int stars) {
        return new Point(at, ForecastHistory.State.RATED, stars, false);
    }

    private static TripPlanComparison.Reading reading(long id, State state, Integer stars, Move move,
            String reason, Point... points) {
        return new TripPlanComparison.Reading(id, "Example " + id, state, stars,
                new ForecastHistory(List.of(points), move, reason));
    }

    private static TripPlanComparison.Reading star(long id, int before, int now) {
        return reading(id, State.RATED, now, null, null, rated(EVENING, before), rated(OVERNIGHT, now));
    }

    private static TripPlanUpdate sunrise(TripPlanComparison comparison, TripPlanComparison.Reading... readings) {
        return comparison.compare(DATE, TargetType.SUNRISE, List.of(readings));
    }

    @ParameterizedTest(name = "{1} {0} is compared from {2}")
    @CsvSource({
        "2026-12-28,SUNRISE,2026-12-27T22:00:00Z",
        "2026-12-28,SUNSET,2026-12-28T09:00:00Z",
        "2027-03-29,SUNRISE,2027-03-28T21:00:00Z",
        "2027-03-28,SUNRISE,2027-03-27T22:00:00Z",
        "2027-03-28,SUNSET,2027-03-28T08:00:00Z",
        "2026-10-25,SUNRISE,2026-10-24T21:00:00Z",
        "2026-10-26,SUNRISE,2026-10-25T22:00:00Z",
        "2026-10-25,SUNSET,2026-10-25T09:00:00Z"})
    @DisplayName("the baseline is UK wall-clock time either side of the clock change")
    void baseline(LocalDate date, TargetType type, Instant expected) {
        assertThat(TripPlanComparison.baselineAt(date, type)).isEqualTo(expected);
    }

    @ParameterizedTest(name = "{0} at {1} -> passed {2}")
    @CsvSource({
        "SUNRISE,2026-12-27T21:59:59Z,false",
        "SUNRISE,2026-12-27T22:00:00Z,true",
        "SUNSET,2026-12-28T08:59:59Z,false",
        "SUNSET,2026-12-28T09:00:00Z,true"})
    @DisplayName("the baseline passes at 22:00 and 09:00 exactly")
    void baselinePassed(TargetType type, Instant now, boolean passed) {
        assertThat(at(now).compare(DATE, type, List.of()).baselinePassed()).isEqualTo(passed);
    }

    @Test
    @DisplayName("before the baseline nothing is compared, but the best now is still said")
    void nothingComparedBeforeTheBaseline() {
        Point early = rated(Instant.parse("2026-12-27T12:00:00Z"), 4);
        TripPlanUpdate update = sunrise(at(EVENING), reading(1, State.RATED, 4, null, null, early));

        assertThat(update.baselineAt()).isEqualTo(BASELINE);
        assertThat(update.baselinePassed()).isFalse();
        assertThat(update.places().getFirst().before()).isNull();
        assertThat(update.places().getFirst().fresh()).isFalse();
        assertThat(update.places().getFirst().latestAt()).isEqualTo(early.at());
        assertThat(update.best()).containsExactly(1L);
        assertThat(update.bestBefore()).isEmpty();
    }

    @Test
    @DisplayName("before is the last point at or before the baseline, and a point on it counts")
    void beforeIsTheLastPointAtOrBeforeTheBaseline() {
        TripPlanUpdate update = sunrise(morning(),
                reading(1, State.RATED, 2, null, null, rated(EVENING, 5), rated(BASELINE, 4), rated(OVERNIGHT, 2)));

        assertThat(update.places().getFirst().before()).isEqualTo(new Before(State.RATED, 4));
        assertThat(update.places().getFirst().fresh()).isTrue();
    }

    @Test
    @DisplayName("four, three, four overnight is no change: before and now are both four and no reason is given")
    void netChangeNotTheLastMove() {
        Instant middle = Instant.parse("2026-12-28T01:00:00Z");
        TripPlanUpdate update = sunrise(morning(), reading(1, State.RATED, 4,
                new Move(3, 4, OVERNIGHT, false), "less cloud",
                rated(EVENING, 4), rated(middle, 3), rated(OVERNIGHT, 4)));

        Place place = update.places().getFirst();
        assertThat(place.before().stars()).isEqualTo(4);
        assertThat(place.stars()).isEqualTo(4);
        assertThat(place.reason()).isNull();
    }

    @Test
    @DisplayName("the reason is given only when its move is exactly from before to now")
    void reasonOnlyForTheExactChange() {
        Move move = new Move(4, 3, OVERNIGHT, false);
        TripPlanComparison.Reading exact = reading(1, State.RATED, 3, move, "why",
                rated(EVENING, 4), rated(OVERNIGHT, 3));
        TripPlanComparison.Reading otherFrom = reading(2, State.RATED, 3, move, "why",
                rated(EVENING, 5), rated(OVERNIGHT, 3));
        TripPlanComparison.Reading otherTo = reading(3, State.RATED, 2, move, "why",
                rated(EVENING, 4), rated(OVERNIGHT, 2));
        TripPlanComparison.Reading noStarNow = reading(4, State.STOOD_DOWN, null, move, "why",
                rated(EVENING, 4));
        TripPlanComparison.Reading noStarBefore = reading(5, State.RATED, 3, move, "why",
                new Point(EVENING, ForecastHistory.State.STOOD_DOWN, null, false), rated(OVERNIGHT, 3));
        TripPlanComparison.Reading noMove = reading(6, State.RATED, 3, null, null, rated(EVENING, 4));
        TripPlanComparison.Reading noBefore = reading(7, State.RATED, 3, move, "why", rated(OVERNIGHT, 3));

        assertThat(sunrise(morning(), exact, otherFrom, otherTo, noStarNow, noStarBefore, noMove, noBefore)
                .places()).extracting(Place::reason)
                .containsExactly("why", null, null, null, null, null, null);
    }

    @Test
    @DisplayName("no point at or before the baseline is nothing to compare, not no change")
    void noEarlierPoint() {
        TripPlanUpdate update = sunrise(morning(),
                reading(1, State.RATED, 4, null, null, rated(OVERNIGHT, 4)));

        assertThat(update.places().getFirst().before()).isNull();
        assertThat(update.places().getFirst().fresh()).isTrue();
        assertThat(update.bestBefore()).isEmpty();
    }

    @Test
    @DisplayName("freshness is per place, and the latest forecast is the newest point of any")
    void oneFreshAndOneNot() {
        TripPlanUpdate update = sunrise(morning(), star(1, 4, 3),
                reading(2, State.RATED, 4, null, null, rated(EVENING, 4)),
                reading(3, State.NOT_RATED, null, null, null));

        assertThat(update.places()).extracting(Place::fresh).containsExactly(true, false, false);
        assertThat(update.places()).extracting(Place::latestAt).containsExactly(OVERNIGHT, EVENING, null);
        assertThat(update.latestForecastAt()).isEqualTo(OVERNIGHT);
    }

    @Test
    @DisplayName("a point exactly at the baseline is not fresh")
    void baselinePointIsNotFresh() {
        TripPlanUpdate update = sunrise(morning(), reading(1, State.RATED, 4, null, null, rated(BASELINE, 4)));

        assertThat(update.places().getFirst().fresh()).isFalse();
    }

    @Test
    @DisplayName("the best is the highest star, ties in the order added, and before is judged the same way")
    void bestAndTies() {
        TripPlanUpdate update = sunrise(morning(), star(1, 4, 2), star(2, 2, 4), star(3, 4, 4),
                reading(4, State.STOOD_DOWN, null, null, null));

        assertThat(update.best()).containsExactly(2L, 3L);
        assertThat(update.bestBefore()).containsExactly(1L, 3L);
    }

    @Test
    @DisplayName("with no rating anywhere there is no best and no latest forecast")
    void noneRated() {
        TripPlanUpdate update = sunrise(morning(), reading(1, State.NOT_RATED, null, null, null),
                reading(2, State.UNAVAILABLE, null, null, null));

        assertThat(update.best()).isEmpty();
        assertThat(update.bestBefore()).isEmpty();
        assertThat(update.latestForecastAt()).isNull();
    }

    @Test
    @DisplayName("too changeable is said only for a place not rated because of a changeable skip")
    void tooChangeable() {
        Point skip = new Point(OVERNIGHT, ForecastHistory.State.NOT_RATED, null, true);
        Point plainSkip = new Point(OVERNIGHT, ForecastHistory.State.NOT_RATED, null, false);

        TripPlanUpdate update = sunrise(morning(),
                reading(1, State.NOT_RATED, null, null, null, rated(EVENING, 4), skip),
                reading(2, State.NOT_RATED, null, null, null, rated(EVENING, 4), plainSkip),
                reading(3, State.NOT_RATED, null, null, null, rated(EVENING, 4)),
                reading(4, State.NOT_RATED, null, null, null),
                reading(5, State.RATED, 4, null, null, skip));

        assertThat(update.places()).extracting(Place::tooChangeable)
                .containsExactly(true, false, false, false, false);
    }
}
