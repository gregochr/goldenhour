package com.gregochr.goldenhour.config;

/**
 * Holds the current Terms &amp; Conditions version string.
 *
 * <p>When the Terms are updated, change {@link #CURRENT_TERMS_VERSION} to the "Last updated:" date in
 * {@code landing/terms.html} ({@code TermsConstantsTest} fails when they differ). The version is recorded on
 * a new account; nothing asks existing users on an older version to accept again.
 */
public final class TermsConstants {

    /** The version identifier for the current Terms &amp; Conditions (matches the landing page date). */
    public static final String CURRENT_TERMS_VERSION = "November 2026";

    private TermsConstants() {
    }
}
