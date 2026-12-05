package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BluebellConditionScore;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.SeasonalWindow;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.MonthDay;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins {@link CandidateLane#resolve}: which lane a candidate takes and the fail-soft routing of a
 * misconfigured bluebell site.
 */
class CandidateLaneTest {

    private static final SeasonalWindow SEASON =
            new SeasonalWindow(MonthDay.of(4, 10), MonthDay.of(5, 20), "BLUEBELL");
    private static final LocalDate IN_SEASON = LocalDate.of(2026, 5, 1);
    private static final LocalDate OUT_OF_SEASON = LocalDate.of(2026, 8, 1);
    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 5, 1, 5, 30);

    private static LocationEntity location(Set<LocationType> types, BluebellExposure exposure) {
        LocationEntity loc = new LocationEntity();
        loc.setId(1L);
        loc.setName("Wood");
        loc.setLocationType(types);
        loc.setBluebellExposure(exposure);
        return loc;
    }

    private static ForecastPreEvalResult preEval(LocationEntity loc, LocalDate date, boolean withScore) {
        TestAtmosphericData builder = TestAtmosphericData.builder()
                .locationName(loc.getName()).solarEventTime(EVENT).targetType(TargetType.SUNRISE);
        if (withScore) {
            builder = builder.bluebellConditionScore(new BluebellConditionScore(
                    7, true, true, true, false, false, true, loc.getBluebellExposure(), "ok"));
        }
        return new ForecastPreEvalResult(false, null, null, builder.build(), loc, date,
                TargetType.SUNRISE, EVENT, 60, 0, EvaluationModel.HAIKU, Set.of(), "k", null);
    }

    private static ForecastPreEvalResult triagedWithoutData(LocationEntity loc, LocalDate date) {
        return new ForecastPreEvalResult(true, "cloud", null, null, loc, date,
                TargetType.SUNRISE, EVENT, 60, 0, EvaluationModel.HAIKU, Set.of(), "k", null);
    }

    private static CandidateLane lane(LocationEntity loc, ForecastPreEvalResult preEval, LocalDate date) {
        return CandidateLane.resolve(new ForecastCandidate(loc, date, TargetType.SUNRISE), preEval, SEASON);
    }

    @Test
    void ordinarySkySite_takesNeitherSpecialLane() {
        LocationEntity loc = location(Set.of(LocationType.LANDSCAPE), null);

        assertThat(lane(loc, preEval(loc, OUT_OF_SEASON, false), OUT_OF_SEASON))
                .isEqualTo(new CandidateLane(false, false, false));
    }

    @Test
    void canopySiteOutOfSeason_takesTheWoodlandLane() {
        LocationEntity loc = location(Set.of(LocationType.WOODLAND), BluebellExposure.WOODLAND);

        assertThat(lane(loc, preEval(loc, OUT_OF_SEASON, false), OUT_OF_SEASON))
                .isEqualTo(new CandidateLane(false, false, true));
    }

    @Test
    void woodlandBluebellSiteInSeasonWithScore_takesTheBluebellLaneNotWoodland() {
        LocationEntity loc = location(
                Set.of(LocationType.WOODLAND, LocationType.BLUEBELL), BluebellExposure.WOODLAND);

        assertThat(lane(loc, preEval(loc, IN_SEASON, true), IN_SEASON))
                .isEqualTo(new CandidateLane(true, true, false));
    }

    @Test
    void openFellBluebellSiteWithScore_isScoredButNotWoodInSeason() {
        LocationEntity loc = location(
                Set.of(LocationType.LANDSCAPE, LocationType.BLUEBELL), BluebellExposure.OPEN_FELL);

        assertThat(lane(loc, preEval(loc, IN_SEASON, true), IN_SEASON))
                .isEqualTo(new CandidateLane(true, false, false));
    }

    @Test
    void triagedPreEvalWithNoAtmosphericData_isNotBluebellScored() {
        LocationEntity loc = location(Set.of(LocationType.WOODLAND), BluebellExposure.WOODLAND);

        assertThat(lane(loc, triagedWithoutData(loc, IN_SEASON), IN_SEASON))
                .isEqualTo(new CandidateLane(false, false, true));
    }

    @Test
    void bluebellSiteInSeasonWithNoExposure_failsSoftToTheWoodlandLane() {
        LocationEntity loc = location(Set.of(LocationType.WOODLAND, LocationType.BLUEBELL), null);

        assertThat(lane(loc, preEval(loc, IN_SEASON, false), IN_SEASON))
                .isEqualTo(new CandidateLane(false, false, true));
    }

    @Test
    void siteWithNoLocationType_isAnOrdinarySkySite() {
        LocationEntity loc = location(null, null);

        assertThat(lane(loc, preEval(loc, IN_SEASON, false), IN_SEASON))
                .isEqualTo(new CandidateLane(false, false, false));
    }
}
