package com.gregochr.goldenhour.repository;

import static org.assertj.core.api.Assertions.tuple;
import com.gregochr.goldenhour.entity.LowCloudBlendDetails;
import com.gregochr.goldenhour.entity.CloudApproachDetails;
import com.gregochr.goldenhour.entity.CloudVerificationEntity;
import com.gregochr.goldenhour.entity.DirectionalCloudDetails;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CloudVerificationPair;
import com.gregochr.goldenhour.model.VerificationCandidate;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.data.domain.Limit;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Repository slice tests for {@link CloudVerificationRepository}.
 *
 * <p>These exist mainly to execute the JPQL: both queries project through {@code @Embeddable}
 * paths ({@code e.directionalCloud.solarLow}, {@code e.cloudApproach.upwindDistanceKm}) into
 * record constructors, and a wrong path or arity compiles fine and only fails at runtime.
 */
@DataJpaTest
class CloudVerificationRepositoryTest {

    private static final LocalDate DATE = LocalDate.of(2026, 5, 10);

    @Autowired
    private CloudVerificationRepository repository;

    @Autowired
    private ForecastEvaluationRepository evaluationRepository;

    @Autowired
    private LocationRepository locationRepository;

    private LocationEntity durham;

    @BeforeEach
    void setUp() {
        durham = locationRepository.save(LocationEntity.builder()
                .name("Durham UK")
                .lat(54.7753)
                .lon(-1.5849)
                .createdAt(LocalDateTime.of(2026, 1, 1, 0, 0))
                .build());
    }

    @Test
    @DisplayName("findUnverified returns evaluations that have directional data and no verification")
    void findUnverified_returnsUnverifiedCandidates() {
        ForecastEvaluationEntity evaluation = evaluationRepository.save(evaluation(DATE, 30, true));

        List<VerificationCandidate> candidates =
                repository.findUnverified(DATE.plusDays(1), Limit.of(10));

        assertThat(candidates).hasSize(1);
        VerificationCandidate candidate = candidates.getFirst();
        assertThat(candidate.evaluationId()).isEqualTo(evaluation.getId());
        assertThat(candidate.lat()).isEqualTo(54.7753);
        assertThat(candidate.azimuthDeg()).isEqualTo(250);
        assertThat(candidate.targetType()).isEqualTo(TargetType.SUNSET);
    }

    @Test
    @DisplayName("findUnverified orders by date, then location, so duplicates of one event are adjacent")
    void findUnverified_ordersByDateThenLocation_keepingDuplicatesAdjacent() {
        LocationEntity other = locationRepository.save(LocationEntity.builder()
                .name("Whitby UK")
                .lat(54.4858)
                .lon(-0.6206)
                .createdAt(LocalDateTime.of(2026, 1, 1, 0, 0))
                .build());
        // Ids interleave the two locations, as consecutive forecast runs would write them.
        Long durhamFirst = evaluationRepository.save(evaluationAt(durham, DATE)).getId();
        Long otherFirst = evaluationRepository.save(evaluationAt(other, DATE)).getId();
        Long durhamSecond = evaluationRepository.save(evaluationAt(durham, DATE)).getId();
        Long otherSecond = evaluationRepository.save(evaluationAt(other, DATE)).getId();
        Long earlierDate = evaluationRepository.save(evaluationAt(other, DATE.minusDays(1))).getId();

        List<VerificationCandidate> candidates =
                repository.findUnverified(DATE.plusDays(1), Limit.of(10));

        assertThat(candidates).extracting(VerificationCandidate::evaluationId)
                .containsExactly(earlierDate, durhamFirst, durhamSecond, otherFirst, otherSecond);
    }

    @Test
    @DisplayName("findUnverified excludes already-verified evaluations, so backfill is resumable")
    void findUnverified_excludesVerified() {
        ForecastEvaluationEntity evaluation = evaluationRepository.save(evaluation(DATE, 30, true));
        repository.save(verification(evaluation.getId(), 80, 55, 40));

        assertThat(repository.findUnverified(DATE.plusDays(1), Limit.of(10))).isEmpty();
    }

    @Test
    @DisplayName("findUnverified excludes rows past the cutoff and rows without directional data")
    void findUnverified_excludesIneligibleRows() {
        // Too recent for the archive.
        evaluationRepository.save(evaluation(DATE.plusDays(10), 30, true));
        // No directional reading to compare against.
        evaluationRepository.save(evaluation(DATE, null, true));

        assertThat(repository.findUnverified(DATE.plusDays(1), Limit.of(10))).isEmpty();
    }

    @Test
    @DisplayName("findUnverified honours the limit so one pass is bounded")
    void findUnverified_honoursLimit() {
        evaluationRepository.save(evaluation(DATE, 30, true));
        evaluationRepository.save(evaluation(DATE.minusDays(1), 40, true));
        evaluationRepository.save(evaluation(DATE.minusDays(2), 50, true));

        assertThat(repository.findUnverified(DATE.plusDays(1), Limit.of(2))).hasSize(2);
    }

    @Test
    @DisplayName("deleteIncompleteVerifications frees masked evaluations without touching real ones")
    void deleteIncompleteVerifications_returnsEvaluationsToTheCandidatePool() {
        ForecastEvaluationEntity blank = evaluationRepository.save(evaluation(DATE, 30, true));
        ForecastEvaluationEntity real =
                evaluationRepository.save(evaluation(DATE.minusDays(1), 40, true));
        // A row written during an outage: it records an attempt but carries no observation, and
        // because candidate selection is an anti-join it masks its evaluation permanently.
        repository.save(verification(blank.getId(), null, null, null));
        repository.save(verification(real.getId(), 80, 55, 40));

        assertThat(repository.findUnverified(DATE.plusDays(1), Limit.of(10))).isEmpty();

        assertThat(repository.deleteIncompleteVerifications()).isEqualTo(1);

        // The blank one is a candidate again; the real one stays verified.
        assertThat(repository.findUnverified(DATE.plusDays(1), Limit.of(10)))
                .extracting(VerificationCandidate::evaluationId)
                .containsExactly(blank.getId());
    }

    @Test
    @DisplayName("deleteIncompleteVerifications re-verifies rows that predate the measurement pass")
    void deleteIncompleteVerifications_clearsPreUpgradeRows() {
        ForecastEvaluationEntity preUpgrade = evaluationRepository.save(evaluation(DATE, 30, true));
        // A row exactly as the pre-measurement-pass backfill wrote it: horizon mean present, but
        // no cone extremes and no far-solar reading. It answered the old questions; it cannot
        // answer the new ones, so it must return to the candidate pool.
        repository.save(CloudVerificationEntity.builder()
                .forecastEvaluationId(preUpgrade.getId())
                .horizonSampleLat(54.0)
                .horizonSampleLon(-3.0)
                .horizonLowCloud(80)
                .observerMidCloud(55)
                .observerHighCloud(40)
                .observedAt(LocalDateTime.of(2026, 5, 10, 21, 0))
                .verifiedAt(LocalDateTime.of(2026, 5, 17, 9, 0))
                .build());

        assertThat(repository.deleteIncompleteVerifications()).isEqualTo(1);
        assertThat(repository.findUnverified(DATE.plusDays(1), Limit.of(10)))
                .extracting(VerificationCandidate::evaluationId)
                .containsExactly(preUpgrade.getId());
    }

    @Test
    @DisplayName("deleteIncompleteVerifications keeps a row with the far low but none of the V175 far fields")
    void deleteIncompleteVerifications_keepsRowWithFarLowButNoNewFarFields() {
        ForecastEvaluationEntity evaluation = evaluationRepository.save(evaluation(DATE, 30, true));
        // Exactly the shape verification() builds: every column the current sampling requires, the
        // far low included, and all five far mid/high/dark-side columns left null. Those columns
        // are deliberately not part of "incomplete", or the whole history would be re-walked.
        CloudVerificationEntity row = verification(evaluation.getId(), 80, 55, 40);
        assertThat(row.getFarLowCloud()).isNotNull();
        assertThat(row.getFarMidCloud()).isNull();
        assertThat(row.getFarHighCloud()).isNull();
        assertThat(row.getFarLowCloudDark()).isNull();
        assertThat(row.getFarMidCloudDark()).isNull();
        assertThat(row.getFarHighCloudDark()).isNull();
        repository.save(row);

        assertThat(repository.deleteIncompleteVerifications()).isZero();
        assertThat(repository.findUnverified(DATE.plusDays(1), Limit.of(10))).isEmpty();
    }

    @Test
    @DisplayName("V187: deleteIncompleteVerifications keeps a row with no observer temperature or dew "
            + "point - the saturation proxy is recorded, never required, so no history is re-walked")
    void deleteIncompleteVerifications_keepsRowWithoutTheSaturationProxy() {
        ForecastEvaluationEntity bare = evaluationRepository.save(evaluation(DATE, 30, true));
        ForecastEvaluationEntity withProxy = evaluationRepository.save(evaluation(DATE.minusDays(1), 40, true));
        CloudVerificationEntity noProxy = verification(bare.getId(), 80, 55, 40);
        assertThat(noProxy.getObserverTempC()).isNull();
        assertThat(noProxy.getObserverDewPointC()).isNull();
        repository.save(noProxy);
        CloudVerificationEntity proxy = verification(withProxy.getId(), 80, 55, 40);
        proxy.setObserverTempC(7.4);
        proxy.setObserverDewPointC(6.9);
        repository.save(proxy);

        assertThat(repository.deleteIncompleteVerifications()).isZero();
        assertThat(repository.findUnverified(DATE.plusDays(1), Limit.of(10))).isEmpty();
        assertThat(repository.findAll()).extracting(CloudVerificationEntity::getObserverTempC)
                .containsExactlyInAnyOrder(null, 7.4);
    }

    @Test
    @DisplayName("findVerifiedPairs projects both cloud claims and both veto triggers")
    void findVerifiedPairs_projectsClaimsAndTriggers() {
        ForecastEvaluationEntity evaluation = evaluationRepository.save(evaluation(DATE, 30, true));
        repository.save(verification(evaluation.getId(), 80, 55, 40));

        List<CloudVerificationPair> pairs = repository.findVerifiedPairs(DATE, DATE);

        assertThat(pairs).hasSize(1);
        CloudVerificationPair pair = pairs.getFirst();
        assertThat(pair.locationName()).isEqualTo("Durham UK");
        // Gap: forecast said 30% low cloud at the horizon, the archive says 80% — it closed.
        assertThat(pair.forecastGapLow()).isEqualTo(30);
        assertThat(pair.observedGapLow()).isEqualTo(80);
        assertThat(pair.gapError()).isEqualTo(-50);
        // Canvas: forecast 60/40 (stronger 60) vs observed 55/40 (stronger 55).
        assertThat(pair.canvasError()).isEqualTo(5);
        // Veto triggers came through the embeddable path.
        assertThat(pair.solarTrendBuilding()).isTrue();
        assertThat(pair.upwindCurrentLowCloud()).isEqualTo(70);
        assertThat(pair.vetoFired()).isTrue();
        assertThat(pair.upwindDistanceKm()).isEqualTo(200);
        assertThat(pair.upwindCapped()).isTrue();
        // 250 solar azimuth vs 240 wind-from = aligned flow.
        assertThat(pair.windSunAngle()).isEqualTo(10);
        // Measurement-pass projections: the forecast's far claim and the analysed extremes.
        assertThat(pair.forecastFarLow()).isEqualTo(20);
        assertThat(pair.observedGapLowMin()).isEqualTo(60);
        assertThat(pair.observedGapLowMax()).isEqualTo(95);
        assertThat(pair.observedFarLow()).isEqualTo(35);
        assertThat(pair.coneSpread()).isEqualTo(35);
        // Near 80 vs far 35 — the corridor clears with distance.
        assertThat(pair.farDrop()).isEqualTo(45);
        assertThat(pair.farError()).isEqualTo(-15);
    }

    @Test
    @DisplayName("findVerifiedPairs and countVerifiedInWindow bound on the target date")
    void findVerifiedPairs_respectsWindow() {
        ForecastEvaluationEntity inside = evaluationRepository.save(evaluation(DATE, 30, true));
        repository.save(verification(inside.getId(), 80, 55, 40));
        ForecastEvaluationEntity outside =
                evaluationRepository.save(evaluation(DATE.plusDays(20), 30, true));
        repository.save(verification(outside.getId(), 10, 55, 40));

        assertThat(repository.findVerifiedPairs(DATE, DATE)).hasSize(1);
        assertThat(repository.countVerifiedInWindow(DATE, DATE)).isEqualTo(1);
        assertThat(repository.findVerifiedPairs(DATE, DATE.plusDays(30))).hasSize(2);
        assertThat(repository.countVerifiedInWindow(DATE, DATE.plusDays(30))).isEqualTo(2);
    }

    @Test
    @DisplayName("findVerifiedPairs projects the blend columns, null on a row without them")
    void findVerifiedPairs_projectsTheBlend() {
        ForecastEvaluationEntity rescuedRow = evaluation(DATE, 40, true);
        rescuedRow.setLowCloudBlend(LowCloudBlendDetails.builder().metSolarLowCloud(85).blendSolarLowCloud(40)
                .blendFarSolarLowCloud(22).rescue(true).build());
        rescuedRow = evaluationRepository.save(rescuedRow);
        repository.save(verification(rescuedRow.getId(), 80, 55, 40));
        ForecastEvaluationEntity plain = evaluationRepository.save(evaluation(DATE, 30, true));
        repository.save(verification(plain.getId(), 10, 55, 40));

        List<CloudVerificationPair> pairs = repository.findVerifiedPairs(DATE, DATE);

        assertThat(pairs).extracting(CloudVerificationPair::forecastGapLow,
                        CloudVerificationPair::blendRescue, CloudVerificationPair::metSolarLowCloud,
                        CloudVerificationPair::usedBlend)
                .containsExactlyInAnyOrder(tuple(40, true, 85, true), tuple(30, null, null, false));
    }

    @Test
    @DisplayName("findVerifiedPairs projects the used flag, which answers for an equal figure and no rescue")
    void findVerifiedPairs_projectsTheUsedFlag() {
        ForecastEvaluationEntity swapped = evaluation(DATE, 40, true);
        swapped.setLowCloudBlend(LowCloudBlendDetails.builder().metSolarLowCloud(40).used(true).build());
        swapped = evaluationRepository.save(swapped);
        repository.save(verification(swapped.getId(), 80, 55, 40));

        assertThat(repository.findVerifiedPairs(DATE, DATE))
                .extracting(CloudVerificationPair::blendUsed, CloudVerificationPair::usedBlend)
                .containsExactly(tuple(true, true));
    }

    /** Same shape as the default evaluation, but at the given location. */
    private ForecastEvaluationEntity evaluationAt(LocationEntity location, LocalDate date) {
        ForecastEvaluationEntity entity = evaluation(date, 30, true);
        entity.setLocation(location);
        return entity;
    }

    private ForecastEvaluationEntity evaluation(LocalDate date, Integer solarLow,
            boolean building) {
        return ForecastEvaluationEntity.builder()
                .locationLat(new BigDecimal("54.775300"))
                .locationLon(new BigDecimal("-1.584900"))
                .location(durham)
                .targetDate(date)
                .targetType(TargetType.SUNSET)
                .forecastRunAt(date.atTime(1, 0))
                .daysAhead(0)
                .solarEventTime(date.atTime(21, 37))
                .azimuthDeg(250)
                .windDirection(240)
                .midCloud(60)
                .highCloud(40)
                .rating(2)
                .evaluationModel(EvaluationModel.HAIKU)
                .directionalCloud(DirectionalCloudDetails.builder()
                        .solarLow(solarLow)
                        .farSolarLow(solarLow == null ? null : 20)
                        .build())
                .cloudApproach(CloudApproachDetails.builder()
                        .solarTrendBuilding(building)
                        .upwindCurrentLowCloud(70)
                        .upwindDistanceKm(200)
                        .build())
                .summary("Test evaluation.")
                .build();
    }

    private CloudVerificationEntity verification(Long evaluationId, Integer horizonLow,
            Integer observerMid, Integer observerHigh) {
        // A complete row carries every column the current sampling records — the cone extremes
        // and the far reading included — or deleteIncompleteVerifications would reclaim it.
        return CloudVerificationEntity.builder()
                .forecastEvaluationId(evaluationId)
                .horizonSampleLat(54.0)
                .horizonSampleLon(-3.0)
                .horizonLowCloud(horizonLow)
                .horizonLowMin(horizonLow == null ? null : 60)
                .horizonLowMax(horizonLow == null ? null : 95)
                .farLowCloud(horizonLow == null ? null : 35)
                .observerMidCloud(observerMid)
                .observerHighCloud(observerHigh)
                .observedAt(LocalDateTime.of(2026, 5, 10, 21, 0))
                .verifiedAt(LocalDateTime.of(2026, 5, 17, 9, 0))
                .build();
    }
}
