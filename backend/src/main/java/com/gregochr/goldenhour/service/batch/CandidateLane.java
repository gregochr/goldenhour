package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.SeasonalWindow;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Which lane a candidate takes in a scheduled pass.
 *
 * @param bluebellScored       whether the bluebell condition score is present
 * @param bluebellWoodInSeason whether this is a woodland-exposure bluebell site in season
 * @param woodlandTask         whether this is a canopy site out of bluebell season
 */
record CandidateLane(boolean bluebellScored, boolean bluebellWoodInSeason, boolean woodlandTask) {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastTaskCollector.class);

    /**
     * Decides which lane a candidate belongs to, and warns when a bluebell site is misconfigured.
     *
     * @param candidate the candidate
     * @param preEval   its fetched and triaged conditions
     * @param bluebellSeason the configured bluebell season window, tested directly
     * @return the lane flags
     */
    static CandidateLane resolve(ForecastCandidate candidate, ForecastPreEvalResult preEval,
            SeasonalWindow bluebellSeason) {
        // Season is tested DIRECTLY against the configured window. It used to be
        // inferred from a non-null bluebell condition score, which is a three-way
        // conjunction the augmentor evaluates (in season AND typed BLUEBELL AND exposure
        // set). A bluebell site whose exposure column was null therefore read as
        // out-of-season, and once the woodland lane exists that routes it to the WOODLAND
        // prompt in the middle of May — the wrong prompt, silently. Production has no
        // such rows today; one admin edit would create one.
        // The bluebell lane is gated on the condition score being PRESENT, not on the
        // season alone. That is deliberate and load-bearing: BluebellPromptBuilder throws
        // without one, and the augmentor populates it under a three-way conjunction (in
        // season AND typed BLUEBELL AND exposure set). Routing on anything broader than
        // what the augmentor actually populated would submit a task the builder cannot
        // build.
        boolean bluebellScored = preEval.atmosphericData() != null
                && preEval.atmosphericData().bluebellConditionScore() != null;
        boolean canopySite = candidate.location().isWoodlandOnly();

        // ...but the season is ALSO tested directly, purely so a misconfiguration is
        // visible. Before the woodland lane existed, a BLUEBELL site with a null exposure
        // simply got no bluebell evaluation. Now it silently falls through to the woodland
        // prompt in the middle of May instead. Routing it there is the right fail-soft — a
        // wood is still a wood, and the alternative is nothing — but it must not be quiet.
        // Production has no such rows today; one admin edit would create one.
        if (bluebellSeason.isActive(candidate.date())
                && candidate.location().getLocationType() != null
                && candidate.location().getLocationType().contains(LocationType.BLUEBELL)
                && candidate.location().getBluebellExposure() == null) {
            LOG.warn("[BATCH DIAG] {} is a BLUEBELL site in season with no "
                            + "bluebell_exposure set — it will take the woodland lane "
                            + "instead. Set its exposure to restore bluebell scoring.",
                    candidate.location().getName());
        }

        boolean bluebellWoodInSeason = bluebellScored
                && candidate.location().getBluebellExposure() == BluebellExposure.WOODLAND;
        boolean woodlandTask = canopySite && !bluebellWoodInSeason;
        return new CandidateLane(bluebellScored, bluebellWoodInSeason, woodlandTask);
    }
}
