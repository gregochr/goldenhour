package com.gregochr.goldenhour.model;

/**
 * What the history backfill of one location amounted to.
 *
 * @param chunks how many 7-day chunks were fetched and stored
 * @param end    how the backfill ended
 */
public record TideBackfillResult(int chunks, End end) {

    /** How a location's backfill ended. */
    public enum End {
        /** Every chunk was asked for or already stored, though a lone chunk may have failed. */
        COMPLETED,
        /** WorldTides refused this place; its later chunks were not asked for. */
        PLACE_REFUSED,
        /** Several requests in a row failed; the later chunks were not asked for. */
        REPEATED_FAILURES,
        /** WorldTides refused the account; nothing more should be asked for any location. */
        ACCOUNT_REFUSED
    }
}
