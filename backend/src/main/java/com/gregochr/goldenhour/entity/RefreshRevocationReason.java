package com.gregochr.goldenhour.entity;

/**
 * Why a refresh token was revoked. Stored by name in {@code refresh_token.revoked_reason}; a NULL
 * there means the reason was not recorded (the row was revoked before the column existed).
 */
public enum RefreshRevocationReason {
    /** A renewal swapped it for a new token. */
    ROTATED,
    /** It was an unused replacement, set aside when its predecessor was renewed once more. */
    SUPERSEDED,
    /** A sign-out ended it. */
    LOGGED_OUT,
    /** A password change or reset, or an admin's temporary password or disable, ended it. */
    CREDENTIAL_CHANGE,
    /** It was ended with every other session of the account, after a used token was presented. */
    THEFT
}
