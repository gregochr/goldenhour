package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.TargetType;

import java.time.LocalDate;

/**
 * In-memory record of one candidate's outcome during forecast task collection,
 * emitted by {@code ForecastTaskCollector} as the collector iterates briefing
 * slots and triages survivors.
 *
 * <p>Not a JPA entity. The corresponding
 * {@code ForecastRunDispositionEntity} is built and persisted once the cycle's
 * first job run has been created (after the first non-empty bucket has been
 * submitted to the Anthropic Batch API). At that point a list of these is
 * handed to {@code ForecastDispositionService.persist(jobRunId, list)}.
 *
 * @param locationId      resolved location id, or {@code null} for past-date,
 *                        cached, and unknown-location dispositions
 * @param locationName    location name from the briefing slot (always populated)
 * @param evaluationDate  date of the briefing slot
 * @param eventType       SUNRISE or SUNSET
 * @param daysAhead       days from today to {@code evaluationDate} —
 *                        negative for past-date dispositions, may be null
 * @param category        disposition outcome — see {@link DispositionCategory}
 * @param detail          human-readable reason for skip dispositions and for
 *                        {@link DispositionCategory#SUBMISSION_FAILED}. Null for a plain
 *                        {@code EVALUATED} row. Never null for {@code FORCE_EVALUATED} — it
 *                        always carries {@code "Force-evaluated best-bet headline candidate"}
 *                        ({@code ForecastTaskCollector#includeDisposition}). A paired candidate
 *                        (OPEN_FELL sky+bluebell) whose OTHER bucket failed to submit while this
 *                        one succeeded gets a partial-loss note APPENDED to whatever detail was
 *                        already there — never replacing a forced candidate's own reason (see
 *                        {@code ScheduledBatchEvaluationService#applySubmissionFailures})
 * @param solarLowCloud   low cloud (percent) at the solar-horizon point (113 km) triage read for this
 *                        candidate, or {@code null} when triage did not run or the place had no
 *                        directional-cloud sample
 * @param farSolarLowCloud low cloud (percent) at the far solar point (226 km) triage read, or
 *                        {@code null} when triage did not run or the point was not sampled
 * @param lowCloud        observer-point low cloud (percent) triage read, or {@code null} when triage
 *                        did not run
 */
public record CandidateDisposition(
        Long locationId,
        String locationName,
        LocalDate evaluationDate,
        TargetType eventType,
        Integer daysAhead,
        DispositionCategory category,
        String detail,
        Integer solarLowCloud,
        Integer farSolarLowCloud,
        Integer lowCloud) {

    /**
     * Convenience constructor for a disposition triage never ran for: the three low-cloud readings
     * are {@code null}.
     *
     * @param locationId     resolved location id, or {@code null}
     * @param locationName   location name from the briefing slot
     * @param evaluationDate date of the briefing slot
     * @param eventType      SUNRISE or SUNSET
     * @param daysAhead      days from today to {@code evaluationDate}, may be null
     * @param category       disposition outcome
     * @param detail         human-readable reason, or {@code null}
     */
    public CandidateDisposition(Long locationId, String locationName, LocalDate evaluationDate,
            TargetType eventType, Integer daysAhead, DispositionCategory category, String detail) {
        this(locationId, locationName, evaluationDate, eventType, daysAhead, category, detail,
                null, null, null);
    }

    /**
     * Returns a copy carrying the low-cloud readings triage used for this candidate.
     *
     * <p>A {@code null} result, a {@code null} atmospheric payload, a {@code null}
     * {@code directionalCloud} or a {@code null} far-point reading each leave the matching field
     * {@code null}.
     *
     * @param preEval the candidate's pre-evaluation result, or {@code null} when triage did not run
     * @return this disposition with the three readings filled from {@code preEval}
     */
    public CandidateDisposition withTriageInputs(ForecastPreEvalResult preEval) {
        AtmosphericData data = preEval == null ? null : preEval.atmosphericData();
        if (data == null) {
            return this;
        }
        DirectionalCloudData directional = data.directionalCloud();
        return new CandidateDisposition(locationId, locationName, evaluationDate, eventType, daysAhead,
                category, detail,
                directional == null ? null : Integer.valueOf(directional.solarLowCloudPercent()),
                directional == null ? null : directional.farSolarLowCloudPercent(),
                data.cloud() == null ? null : Integer.valueOf(data.cloud().lowCloudPercent()));
    }
}
