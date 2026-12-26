package com.gregochr.goldenhour.service.evaluation.visitor;

import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.entity.ForecastType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TideContext;
import com.gregochr.goldenhour.model.TideSnapshot;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;
import java.util.OptionalInt;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The tide-good rule on the final star (tide-water-level-plan.md §3): the real sky and tide visitors through
 * the real {@link RatingCombiner}.
 */
class TideGoodRatingTest {

    /** The kinds of tide the rule distinguishes. */
    private enum Water { ALIGNED, GOOD_BY_LEVEL, NEAR_MISS, POOR }

    private static TideContext tide(Water water, LunarTideType lunar) {
        boolean aligned = water == Water.ALIGNED;
        boolean widened = aligned || water == Water.NEAR_MISS;
        boolean good = aligned || water == Water.GOOD_BY_LEVEL;
        return new TideContext(new TideSnapshot(TideState.MID, null, null, null, null,
                aligned, null, null, lunar, null, null, null), widened, good);
    }

    private static LocationEntity coastal(BluebellExposure exposure) {
        LocationEntity location = new LocationEntity();
        location.setName("Shore");
        location.setTideType(Set.of(TideType.HIGH));
        location.setBluebellExposure(exposure);
        return location;
    }

    private static int star(int sky, TideContext tide, Visitor... extra) {
        List<Visitor> visitors = new java.util.ArrayList<>(List.of(new SkyVisitor(), new TideVisitor()));
        visitors.addAll(List.of(extra));
        return new RatingCombiner(visitors)
                .combine(coastal(extra.length == 0 ? null : BluebellExposure.OPEN_FELL),
                        new VisitorContext(new SunsetEvaluation(sky, 60, 60, "sky"), tide))
                .rating();
    }

    private static Visitor bluebell(int score) {
        return new Visitor() {
            @Override
            public boolean appliesTo(LocationEntity location) {
                return true;
            }

            @Override
            public OptionalInt evaluate(LocationEntity location, VisitorContext context) {
                return OptionalInt.of(score);
            }

            @Override
            public ForecastType type() {
                return ForecastType.BLUEBELL;
            }
        };
    }

    @ParameterizedTest(name = "{0} {1}: stars for sky 1..5")
    @CsvSource({
        "ALIGNED,       REGULAR_TIDE, 1, 2, 3, 4, 5",
        "ALIGNED,       SPRING_TIDE,  1, 2, 3, 5, 5",
        "ALIGNED,       KING_TIDE,    1, 2, 3, 5, 5",
        "GOOD_BY_LEVEL, REGULAR_TIDE, 1, 2, 3, 4, 5",
        "GOOD_BY_LEVEL, SPRING_TIDE,  1, 2, 3, 5, 5",
        "GOOD_BY_LEVEL, KING_TIDE,    1, 2, 3, 5, 5",
        "NEAR_MISS,     REGULAR_TIDE, 1, 2, 3, 4, 4",
        "NEAR_MISS,     SPRING_TIDE,  1, 2, 3, 4, 4",
        "NEAR_MISS,     KING_TIDE,    1, 2, 3, 4, 4",
        "POOR,          REGULAR_TIDE, 1, 2, 2, 3, 4",
        "POOR,          SPRING_TIDE,  1, 2, 2, 3, 4",
        "POOR,          KING_TIDE,    1, 2, 2, 3, 4"
    })
    void finalStarTable(Water water, LunarTideType lunar, int s1, int s2, int s3, int s4, int s5) {
        int[] expected = {s1, s2, s3, s4, s5};
        for (int sky = 1; sky <= 5; sky++) {
            assertThat(star(sky, tide(water, lunar))).as("sky %d", sky).isEqualTo(expected[sky - 1]);
        }
    }

    @Test
    @DisplayName("no tide scores lower than under the old timing-only rule, with or without a bluebell peer")
    void neverLowerThanTheTimingRule() {
        for (Water water : Water.values()) {
            for (LunarTideType lunar : LunarTideType.values()) {
                TideContext now = tide(water, lunar);
                // The two-argument context is the old rule: good exactly when aligned.
                TideContext before = new TideContext(now.snapshot(), now.widenedAligned());
                for (int sky = 1; sky <= 5; sky++) {
                    assertThat(star(sky, now)).as("%s %s sky %d", water, lunar, sky)
                            .isGreaterThanOrEqualTo(star(sky, before));
                    for (int flowers = 1; flowers <= 5; flowers++) {
                        assertThat(star(sky, now, bluebell(flowers)))
                                .as("%s %s sky %d flowers %d", water, lunar, sky, flowers)
                                .isGreaterThanOrEqualTo(star(sky, before, bluebell(flowers)));
                    }
                }
            }
        }
    }

    @ParameterizedTest
    @CsvSource({
        "KING_TIDE,    'King tide, and the water level suits this spot at the event', 5",
        "SPRING_TIDE,  'Spring tide, and the water level suits this spot at the event', 5",
        "REGULAR_TIDE, 'The water level suits this spot at the event', 4"
    })
    @DisplayName("a tide good by level only never claims timing")
    void goodByLevelClause(LunarTideType lunar, String clause, int score) {
        TideVisitor visitor = new TideVisitor();
        VisitorContext context = new VisitorContext(new SunsetEvaluation(3, 60, 60, "sky"),
                tide(Water.GOOD_BY_LEVEL, lunar));

        assertThat(visitor.summary(coastal(null), context)).contains(clause);
        assertThat(visitor.evaluate(coastal(null), context)).isEqualTo(OptionalInt.of(score));
    }
}
