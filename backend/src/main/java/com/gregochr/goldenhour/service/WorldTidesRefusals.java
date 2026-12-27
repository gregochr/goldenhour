package com.gregochr.goldenhour.service;

import java.util.Set;

/**
 * Which WorldTides status codes mean "stop asking", and about what. The same rule applies to an HTTP
 * status and to the {@code status} WorldTides writes inside a 200 reply.
 */
final class WorldTidesRefusals {

    /** Key missing or wrong (401, 403), credits used up (402) or too many requests (429). */
    private static final Set<Integer> ACCOUNT = Set.of(401, 402, 403, 429);

    /** Too many requests: it passes by itself, so it is not worth an email. */
    private static final int TOO_MANY_REQUESTS = 429;

    /** A request WorldTides would not accept, such as coordinates it cannot answer for. */
    private static final int BAD_REQUEST = 400;

    private WorldTidesRefusals() {
    }

    /**
     * Whether the status refuses the account, so that every other place would be refused too.
     *
     * @param status the status, or {@code null} when there was none
     * @return whether to stop the whole run
     */
    static boolean refusesAccount(Integer status) {
        return status != null && ACCOUNT.contains(status);
    }

    /**
     * Whether the status refuses the key or the credits (401, 402 or 403), which stays so until someone acts.
     * Which of the two it is cannot be told from the status.
     *
     * @param status the status, or {@code null} when there was none
     * @return whether an admin needs telling
     */
    static boolean needsAnAdmin(Integer status) {
        return refusesAccount(status) && status != TOO_MANY_REQUESTS;
    }

    /**
     * Whether the status refuses this place only, so its further requests would be refused too.
     *
     * @param status the status, or {@code null} when there was none
     * @return whether to stop this place
     */
    static boolean refusesPlace(Integer status) {
        return status != null && status == BAD_REQUEST;
    }
}
