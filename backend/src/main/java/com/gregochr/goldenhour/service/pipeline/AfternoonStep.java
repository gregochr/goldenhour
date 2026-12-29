package com.gregochr.goldenhour.service.pipeline;

/** What the afternoon cycle runs after its briefing, ahead of its Ask precompute. */
interface AfternoonStep {

    /** The run is about to be marked finished, with the step still to come. */
    void begin();

    /**
     * @param runId      the finished cycle
     * @param precompute the Ask precompute, which the step runs
     */
    void run(Long runId, Runnable precompute);

    /** The step is over, or could not be queued. Called once for every {@link #begin}. */
    void end();
}
