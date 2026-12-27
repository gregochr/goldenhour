package com.gregochr.goldenhour.util;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

/**
 * Names the authenticated caller on the current thread, so an admin's action is attributable in the log.
 */
public final class ActingUser {

    private ActingUser() {
    }

    /**
     * The caller on this thread.
     *
     * @return the caller's username, or {@code "unknown"} when there is no authenticated caller
     */
    public static String name() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        return authentication != null && authentication.getName() != null ? authentication.getName() : "unknown";
    }
}
