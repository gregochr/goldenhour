package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.DisplayVerdict;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static com.gregochr.goldenhour.service.nights.NightFixtures.place;
import static com.gregochr.goldenhour.service.nights.NightFixtures.region;
import static org.assertj.core.api.Assertions.assertThat;

/** The sunset verdict rule applied to a night. */
class NightVerdictRuleTest {

    private static final LocalDate DATE = LocalDate.of(2027, 3, 10);

    private final List<LocationEntity> roster = new ArrayList<>();
    private final Map<Long, NightRating> ratings = new HashMap<>();
    private long nextId = 1;

    /** Adds a region of {@code size} places; the first {@code rated} get {@code stars}, the next are triaged. */
    private void region_(RegionEntity region, int size, int rated, int stars, int triaged) {
        for (int i = 0; i < size; i++) {
            long id = nextId++;
            roster.add(place(id, "P" + id, region, 21.0, 3));
            if (i < rated) {
                ratings.put(id, new NightRating(stars, false, null));
            } else if (i < rated + triaged) {
                ratings.put(id, new NightRating(1, true, null));
            }
        }
    }

    private DisplayVerdict verdict() {
        return NightVerdictRule.verdictOf(DATE, roster, ratings);
    }

    @Test
    @DisplayName("five rated of ten clears the gate and the mean bands the word")
    void gatePassed_bandsByMean() {
        region_(region(1, "Dales"), 10, 5, 4, 0);

        assertThat(verdict()).isEqualTo(DisplayVerdict.WORTH_IT);
    }

    @Test
    @DisplayName("four rated is below the gate: UNRATED, never AWAITING")
    void belowMinimumRated_unrated() {
        region_(region(1, "Dales"), 6, 4, 5, 0);

        assertThat(verdict()).isEqualTo(DisplayVerdict.UNRATED);
    }

    @Test
    @DisplayName("five rated of eleven is under half the roster: UNRATED")
    void belowHalfExamined_unrated() {
        region_(region(1, "Dales"), 11, 5, 5, 0);

        assertThat(verdict()).isEqualTo(DisplayVerdict.UNRATED);
    }

    @Test
    @DisplayName("triaged places count as examined but not as ratings or in the mean")
    void triaged_examinedButNotRated() {
        // 5 rated 3 stars of 16: the triaged 3 make 8 examined = half; a counted 1 would drag the mean below 2.5.
        region_(region(1, "Dales"), 16, 5, 3, 3);

        assertThat(verdict()).isEqualTo(DisplayVerdict.MAYBE);
    }

    @Test
    @DisplayName("a region at least half examined with nothing rated stands down")
    void allTriaged_standDown() {
        region_(region(1, "Dales"), 6, 0, 0, 3);

        assertThat(verdict()).isEqualTo(DisplayVerdict.STAND_DOWN);
    }

    @Test
    @DisplayName("less than half triaged with nothing rated is UNRATED")
    void minorityTriaged_unrated() {
        region_(region(1, "Dales"), 7, 0, 0, 3);

        assertThat(verdict()).isEqualTo(DisplayVerdict.UNRATED);
    }

    @Test
    @DisplayName("the night wears the word of the highest-mean region that passed the gate")
    void topRegion_byMean() {
        region_(region(1, "Alpha"), 5, 5, 2, 0);
        region_(region(2, "Beta"), 5, 5, 4, 0);
        region_(region(3, "Gamma"), 3, 3, 5, 0);

        assertThat(verdict()).isEqualTo(DisplayVerdict.WORTH_IT);
    }

    @Test
    @DisplayName("a stood-down region does not outvote an unrated one")
    void standDownBesideUnrated_unrated() {
        region_(region(1, "Alpha"), 4, 0, 0, 4);
        region_(region(2, "Beta"), 4, 2, 5, 0);

        assertThat(verdict()).isEqualTo(DisplayVerdict.UNRATED);
    }

    @Test
    @DisplayName("places with no region do not vote")
    void noRegion_doesNotVote() {
        region_(null, 6, 6, 5, 0);

        assertThat(verdict()).isEqualTo(DisplayVerdict.UNRATED);
    }
}
