package com.gregochr.goldenhour.model;

import java.time.Instant;
import java.time.LocalDate;

/**
 * Response DTO for the user settings endpoint.
 *
 * @param username                 the user's login name
 * @param email                    the user's email address
 * @param role                     the user's role (e.g. "ADMIN", "PRO_USER")
 * @param homePostcode             the user's home postcode, or null
 * @param homeLatitude             the user's home latitude, or null
 * @param homeLongitude            the user's home longitude, or null
 * @param homePlaceName            the resolved place name, or null
 * @param localRadiusMiles      the caller's Close to home radius in miles, or null when never
 *                              chosen (the service applies the default)
 * @param driveTimesCalculatedAt   when drive times were last calculated, or null
 * @param comingUpLastSeenDate     the Europe/London civil date the caller last opened the "Coming
 *                                 up" tab, or null when they never have. A DATE, not the stored
 *                                 instant, deliberately (plan D3): the client compares it against
 *                                 each entry's {@code enteredWindow} as two ISO date strings, so
 *                                 the timezone rule stays server-side ({@code ForecastHorizon
 *                                 .civilDate}) and the timestamp column remains the durable truth.
 * @param mapTideMode              which tide cues the phone Map tab shows — {@code "auto"},
 *                                 {@code "always"} or {@code "off"}, or null when never chosen.
 *                                 Raw pass-through, deliberately not defaulted here: a later stage needs
 *                                 to tell "never chose" from "explicitly chose" (map-mobile-sheet-plan.md M4).
 * @param postcodePromptDue        whether the app should ask this caller for a home postcode now:
 *                                 {@code true} exactly when they have no home postcode AND have
 *                                 never dismissed the prompt. Computed on the server for every
 *                                 response, never inferred by a client, so an existing account
 *                                 without a postcode is asked once and a postcode saved anywhere
 *                                 ends the question (login-registration plan §2 #3)
 * @param placesHintDue            whether the one-time "Your places appear here" hint is still
 *                                 to be shown: {@code true} until the caller dismisses it or makes their
 *                                 first favourite of any kind (screen-spec D8). Computed on the server,
 *                                 never inferred by a client
 * @param marketingEmailOptIn     whether the caller has consented to marketing email (feature updates and
 *                                 photography tips), read from the user row; false for an account that
 *                                 never ticked the registration box. Personal data, so it rides this
 *                                 never-cached path and no shared payload
 * @param nightSkyEvents           whether the caller wants night sky events; true unless they turned it off
 * @param darkSkyNights            whether the caller wants dark sky nights; false unless they turned it on
 * @param interestsAsked           whether the caller has answered or dismissed the one-time interests
 *                                 question; false means ask them
 */
public record UserSettingsResponse(
        String username,
        String email,
        String role,
        String homePostcode,
        Double homeLatitude,
        Double homeLongitude,
        String homePlaceName,
        Integer localRadiusMiles,
        Instant driveTimesCalculatedAt,
        LocalDate comingUpLastSeenDate,
        String mapTideMode,
        boolean postcodePromptDue,
        boolean placesHintDue,
        boolean marketingEmailOptIn,
        boolean nightSkyEvents,
        boolean darkSkyNights,
        boolean interestsAsked) {
}
