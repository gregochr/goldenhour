package com.gregochr.goldenhour.service;

import org.springframework.stereotype.Component;

/**
 * Who answers Ask PhotoCast's night question while the afternoon or evening cycle is ending
 * (open-meteo-savings-plan S2).
 *
 * <p>The cycle's run is marked finished before its astro step and Ask precompute run, so "no run is RUNNING" does
 * not mean the precompute is over. This holds the follow-ups still in flight, and whether an answer is owed: the
 * fallback leaves the answer to the cycle, the cycle's precompute settles it, and a cycle that ends without its
 * precompute pays it once. In memory: a restart forgets it, and the next cycle answers.
 */
@Component
public class AfternoonNightAnswer {

    private final AstroCycleCoverage coverage;
    private int followUps;
    private boolean owed;

    /**
     * Creates the holder.
     *
     * @param coverage reads whether an afternoon or evening cycle is still running
     */
    public AfternoonNightAnswer(AstroCycleCoverage coverage) {
        this.coverage = coverage;
    }

    /** A cycle is about to be marked finished, with its astro step and precompute still to come. */
    public synchronized void followUpPending() {
        followUps++;
    }

    /**
     * Runs the cycle's precompute, which settles whatever was owed before it started.
     *
     * @param precompute the Ask precompute
     */
    public void answerWith(Runnable precompute) {
        boolean settled;
        synchronized (this) {
            settled = owed;
            owed = false;
        }
        boolean answered = false;
        try {
            precompute.run();
            answered = true;
        } finally {
            if (!answered && settled) {
                synchronized (this) {
                    owed = true;
                }
            }
        }
    }

    /**
     * A follow-up is over, however it ended.
     *
     * @return true when an answer is still owed and the caller must ask for it now
     */
    public synchronized boolean followUpEnded() {
        followUps--;
        return claim();
    }

    /**
     * A cycle ended without reaching its precompute.
     *
     * @return true when an answer is owed, no other cycle will give it, and the caller must ask for it now
     */
    public synchronized boolean claim() {
        if (!owed || cyclePending()) {
            return false;
        }
        owed = false;
        return true;
    }

    /**
     * Leaves the answer to the afternoon or evening cycle when one is still to answer.
     *
     * @return true when it was left to the cycle
     */
    public synchronized boolean deferToCycle() {
        if (!cyclePending()) {
            return false;
        }
        owed = true;
        return true;
    }

    private boolean cyclePending() {
        return followUps > 0 || coverage.cycleStillRunning();
    }
}
