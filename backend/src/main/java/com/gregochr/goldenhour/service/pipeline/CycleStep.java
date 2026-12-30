package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.entity.CycleType;

/** What the afternoon and evening cycles run after their briefing, ahead of their Ask precompute. */
interface CycleStep {

    /** The run is about to be marked finished, with the step still to come. */
    void begin();

    /**
     * @param runId      the finished cycle
     * @param cycleType  which cycle it is
     * @param precompute the Ask precompute, which the step runs
     */
    void run(Long runId, CycleType cycleType, Runnable precompute);

    /** The step is over, or could not be queued. Called once for every {@link #begin}. */
    void end();
}
