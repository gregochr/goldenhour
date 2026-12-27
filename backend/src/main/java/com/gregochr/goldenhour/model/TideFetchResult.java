package com.gregochr.goldenhour.model;

/**
 * What one WorldTides fetch for one location amounted to, so the scheduled tide refresh can tell a stored
 * fetch from "already covered" and from a swallowed failure (scheduler-redesign-plan.md S2).
 *
 * @param status the outcome
 * @param change the source change the fetch detected (only for {@link Status#STORED}), or {@code null}
 * @param refusal the status WorldTides refused with (only for {@link Status#ACCOUNT_REFUSED}), or {@code null}
 */
public record TideFetchResult(Status status, TideSourceChange change, Integer refusal) {

    /** The outcome of a fetch. */
    public enum Status {
        /** Extremes were fetched and merged. */
        STORED,
        /** Stored coverage already reached the horizon, so no fetch was made. */
        UNCHANGED,
        /**
         * The API call failed, returned no usable data, or the merge threw. Stored data is preserved, except
         * after a tide point move of more than 2 km.
         */
        FAILED,
        /**
         * WorldTides refused the account (key, credits or rate limit), so nothing was stored and no other
         * location should be asked for.
         */
        ACCOUNT_REFUSED,
        /** The WorldTides API key is not configured, so nothing was attempted. */
        NOT_CONFIGURED
    }

    /**
     * A stored fetch.
     *
     * @param change the source change detected, or {@code null}
     * @return the result
     */
    public static TideFetchResult stored(TideSourceChange change) {
        return new TideFetchResult(Status.STORED, change, null);
    }

    /**
     * A fetch that was not needed.
     *
     * @return the result
     */
    public static TideFetchResult unchanged() {
        return new TideFetchResult(Status.UNCHANGED, null, null);
    }

    /**
     * A failed fetch.
     *
     * @return the result
     */
    public static TideFetchResult failed() {
        return new TideFetchResult(Status.FAILED, null, null);
    }

    /**
     * A fetch WorldTides refused on the account's behalf.
     *
     * @param refusal the status refused with
     * @return the result
     */
    public static TideFetchResult accountRefused(int refusal) {
        return new TideFetchResult(Status.ACCOUNT_REFUSED, null, refusal);
    }

    /**
     * A fetch that was not attempted because no key is configured.
     *
     * @return the result
     */
    public static TideFetchResult notConfigured() {
        return new TideFetchResult(Status.NOT_CONFIGURED, null, null);
    }
}
