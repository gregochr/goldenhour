package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static com.gregochr.goldenhour.service.nights.NightFixtures.place;
import static com.gregochr.goldenhour.service.nights.NightFixtures.region;
import static org.assertj.core.api.Assertions.assertThat;

/** Telling a live overcast template from a rating. */
class LiveAuroraScoresTest {

    private static AuroraForecastScore score(int stars, String summary) {
        return new AuroraForecastScore(place(1, "A", region(1, "R"), 21.0, 3), stars, AlertLevel.MODERATE, 100,
                summary, "");
    }

    @Test
    @DisplayName("the scorer's overcast summary is triaged; a 1-star rating is not")
    void isOvercast() {
        assertThat(LiveAuroraScores.isOvercast(score(1, "Completely overcast: aurora obscured by cloud"))).isTrue();
        assertThat(LiveAuroraScores.isOvercast(score(1, "Faint and low"))).isFalse();
        assertThat(LiveAuroraScores.isOvercast(score(1, null))).isFalse();
    }
}
