package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.LocationEntity;

/**
 * Which lane a candidate takes in a scheduled pass. It depends on the place alone, never on the date.
 *
 * @param woodlandTask whether this is a canopy site, which takes the woodland prompt instead of the sky one
 */
record CandidateLane(boolean woodlandTask) {

    /**
     * Decides which lane a location belongs to.
     *
     * @param location the candidate's location
     * @return the lane
     */
    static CandidateLane resolve(LocationEntity location) {
        return new CandidateLane(location.isWoodlandOnly());
    }
}
