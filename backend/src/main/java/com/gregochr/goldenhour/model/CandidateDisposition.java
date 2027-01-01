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
 *                        (one with two requests) whose OTHER bucket failed to submit while this
 *                        one succeeded gets a partial-loss note APPENDED to whatever detail was
 *                        already there — never replacing a forced candidate's own reason (see
 *                        {@code SubmissionDispositions#applySubmissionFailures})
 * @param solarLowCloud   low cloud (percent) at the solar-horizon point (113 km) triage read for this
 *                        candidate, or {@code null} when triage did not run or the place had no
 *                        directional-cloud sample
 * @param farSolarLowCloud low cloud (percent) at the far solar point (226 km) triage read, or
 *                        {@code null} when triage did not run or the point was not sampled
 * @param lowCloud        observer-point low cloud (percent) triage read, or {@code null} when triage
 *                        did not run
 * @param blend           what the low-cloud blend said about the candidate, or {@code null} when it was
 *                        not recorded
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
        Integer lowCloud,
        LowCloudBlendRecord blend) {

    /**
     * Constructor at the arity that predates the low-cloud blend: {@code blend} is {@code null}.
     *
     * @param locationId       resolved location id, or {@code null}
     * @param locationName     location name from the briefing slot
     * @param evaluationDate   date of the briefing slot
     * @param eventType        SUNRISE or SUNSET
     * @param daysAhead        days from today to {@code evaluationDate}, may be null
     * @param category         disposition outcome
     * @param detail           human-readable reason, or {@code null}
     * @param solarLowCloud    low cloud at the solar-horizon point, or {@code null}
     * @param farSolarLowCloud low cloud at the far solar point, or {@code null}
     * @param lowCloud         observer-point low cloud, or {@code null}
     */
    public CandidateDisposition(Long locationId, String locationName, LocalDate evaluationDate,
            TargetType eventType, Integer daysAhead, DispositionCategory category, String detail,
            Integer solarLowCloud, Integer farSolarLowCloud, Integer lowCloud) {
        this(locationId, locationName, evaluationDate, eventType, daysAhead, category, detail,
                solarLowCloud, farSolarLowCloud, lowCloud, null);
    }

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
                null, null, null, null);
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
                data.cloud() == null ? null : Integer.valueOf(data.cloud().lowCloudPercent()),
                data.lowCloudBlend());
    }

    /**
     * Today's solar-horizon low cloud for this candidate, which {@code solarLowCloud} no longer holds
     * once a slot is rescued.
     *
     * @return the percent, or {@code null} when the blend was not recorded
     */
    public Integer metSolarLowCloud() {
        return blend == null ? null : blend.metSolarLowCloud();
    }

    /**
     * The blended cone for this candidate.
     *
     * @return the percent, or {@code null} when the blend was not recorded or there was none
     */
    public Integer blendSolarLowCloud() {
        return blend == null ? null : blend.blendSolarLowCloud();
    }

    /**
     * Whether the blend's figures were used for this candidate.
     *
     * @return the flag, or {@code null} when the blend was not recorded
     */
    public Boolean blendUsed() {
        return blend == null ? null : blend.used();
    }

    /**
     * Whether the blend would have rescued this candidate.
     *
     * @return the flag, or {@code null} when the blend was not recorded, there was none, or the slot is two
     *         or three days ahead
     */
    public Boolean blendRescue() {
        return blend == null ? null : blend.rescue();
    }
}
