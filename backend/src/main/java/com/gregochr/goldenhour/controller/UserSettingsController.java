package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.model.DriveTimeRefreshResponse;
import com.gregochr.goldenhour.model.InterestsRequest;
import com.gregochr.goldenhour.model.MapTideModeRequest;
import com.gregochr.goldenhour.model.PostcodeLookupRequest;
import com.gregochr.goldenhour.model.PostcodeLookupResult;
import com.gregochr.goldenhour.model.ReverseLookupRequest;
import com.gregochr.goldenhour.model.SaveHomeRequest;
import com.gregochr.goldenhour.model.TodaysLightResponse;
import com.gregochr.goldenhour.model.UserSettingsResponse;
import com.gregochr.goldenhour.model.ReachEntry;
import com.gregochr.goldenhour.model.ReachVerdictResponse;
import com.gregochr.goldenhour.service.ReachService;
import com.gregochr.goldenhour.service.ReachVerdictService;
import com.gregochr.goldenhour.service.TodaysLightService;
import com.gregochr.goldenhour.service.UserSettingsService;
import com.gregochr.goldenhour.service.ask.AskService;
import com.gregochr.goldenhour.service.ask.AskSettingsResponse;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * REST controller for user profile settings — home location and per-user drive times.
 */
@RestController
@RequestMapping("/api/user/settings")
@PreAuthorize("isAuthenticated()")
public class UserSettingsController {

    private final UserSettingsService settingsService;
    private final ReachService reachService;
    private final ReachVerdictService reachVerdictService;
    private final TodaysLightService todaysLightService;
    private final AskService askService;

    /**
     * Constructs a {@code UserSettingsController}.
     *
     * @param settingsService    the user settings service
     * @param reachService       the caller's reach over the whole roster
     * @param reachVerdictService the Plan headline recomputed for each drive tier
     * @param todaysLightService today's light at the caller's home, for the masthead
     * @param askService         the caller's Ask allowance
     */
    public UserSettingsController(UserSettingsService settingsService,
            ReachService reachService,
            ReachVerdictService reachVerdictService,
            TodaysLightService todaysLightService,
            AskService askService) {
        this.settingsService = settingsService;
        this.reachService = reachService;
        this.reachVerdictService = reachVerdictService;
        this.todaysLightService = todaysLightService;
        this.askService = askService;
    }

    /**
     * The caller's Ask allowance today and whether typed questions are available right now (plan
     * §2.9), so the empty state can show the count before any question is asked. <b>Always 200</b>:
     * with Ask switched off it is {@code enabled: false} and zeros. Personal (it names the caller's
     * own count), so it lives under this prefix, which {@code HttpCachingConfig} never filters.
     *
     * @param auth the current authentication context
     * @return the allowance
     */
    @GetMapping("/ask")
    public AskSettingsResponse getAskSettings(Authentication auth) {
        return askService.settings(auth);
    }

    /**
     * Returns the current user's profile and settings.
     *
     * @param auth the current authentication context
     * @return the user settings response
     */
    @GetMapping
    public UserSettingsResponse getSettings(Authentication auth) {
        return settingsService.getSettings(auth);
    }

    /**
     * Validates and geocodes a UK postcode without persisting.
     *
     * @param request the postcode to look up
     * @return the resolved coordinates and place name
     */
    @PostMapping("/home/lookup")
    public PostcodeLookupResult lookupPostcode(@Valid @RequestBody PostcodeLookupRequest request) {
        return settingsService.lookupPostcode(request.postcode());
    }

    /**
     * Finds the nearest UK postcode to a point ("Use my location") without persisting anything.
     *
     * <p>Bearer, with no role gate and no rate limit of its own: a LITE account may save a home
     * postcode, so it may find one, and the lookup is as cheap as {@code /home/lookup}. Never ETag'd:
     * it sits under {@code /api/user/settings}, which {@code HttpCachingConfig} never filters.
     *
     * <p>400 {@code {error}} for a missing, non-finite or out-of-range value, and for a point with no
     * UK postcode near it; 502 {@code {error}} when postcodes.io is down. Neither echoes the upstream.
     *
     * @param request the point to look up
     * @return the nearest postcode with its coordinates and place name
     */
    @PostMapping("/home/reverse")
    public PostcodeLookupResult reverseLookupPostcode(@RequestBody ReverseLookupRequest request) {
        return settingsService.reverseLookupPostcode(request.latitude(), request.longitude());
    }

    /**
     * Saves the confirmed home location on the user entity.
     *
     * @param request the confirmed postcode and coordinates
     * @param auth    the current authentication context
     * @return the updated user settings
     */
    @PutMapping("/home")
    public UserSettingsResponse saveHome(@Valid @RequestBody SaveHomeRequest request,
            Authentication auth) {
        return settingsService.saveHome(auth, request);
    }

    /**
     * Saves the caller's Map tab tide mode — Auto, Always or Off (map-mobile-sheet-plan.md M4).
     *
     * @param request the chosen mode
     * @param auth    the current authentication context
     * @return the updated user settings
     */
    @PutMapping("/map-tide-mode")
    public UserSettingsResponse saveMapTideMode(
            @RequestBody MapTideModeRequest request, Authentication auth) {
        return settingsService.saveMapTideMode(auth, request);
    }

    /**
     * Records that the caller has just looked at the "Coming up" tab — the badge's only write.
     *
     * <p>Its own endpoint rather than fields on {@code saveHome}: the last-seen instant is not
     * home-derived, and a partial {@code /home} body would deserialise the home fields to null and wipe
     * a saved postcode. No request body: "now" is taken from the server's clock.
     *
     * @param auth the current authentication context
     * @return the updated user settings
     */
    @PutMapping("/coming-up-seen")
    public UserSettingsResponse markComingUpSeen(Authentication auth) {
        return settingsService.markComingUpSeen(auth);
    }

    /**
     * Records that the caller dismissed the one-time sign-in postcode prompt ("Not now") and answers
     * the settings, whose {@code postcodePromptDue} is then false.
     *
     * <p>Its own endpoint for the reason {@code /coming-up-seen} is: a partial {@code /home} body
     * would wipe a saved postcode. No request body — "now" is the server's clock — and idempotent:
     * a second dismissal overwrites the instant. Personal state, so under the prefix
     * {@code HttpCachingConfig} never filters.
     *
     * @param auth the current authentication context
     * @return the updated user settings
     */
    @PutMapping("/postcode-prompt-dismissed")
    public UserSettingsResponse markPostcodePromptDismissed(Authentication auth) {
        return settingsService.markPostcodePromptDismissed(auth);
    }

    /**
     * Records that the caller dismissed the one-time "Bookmark places and watch dates" hint (screen-spec
     * D8) and answers the settings, whose {@code placesHintDue} is then false.
     *
     * <p>The {@code /postcode-prompt-dismissed} shape: no request body, idempotent, any authenticated
     * role (a Lite reader sees the hint too). Personal state, so under the prefix
     * {@code HttpCachingConfig} never filters.
     *
     * @param auth the current authentication context
     * @return the updated user settings
     */
    @PutMapping("/places-hint-dismissed")
    public UserSettingsResponse markPlacesHintDismissed(Authentication auth) {
        return settingsService.markPlacesHintDismissed(auth);
    }

    /**
     * Saves the caller's interests (night sky events, dark sky nights) and records that they have been
     * asked. Both fields are required, else 400. Any authenticated role. Personal state, so under the
     * prefix {@code HttpCachingConfig} never filters.
     *
     * @param request the chosen interests
     * @param auth    the current authentication context
     * @return the updated user settings
     */
    @PutMapping("/interests")
    public UserSettingsResponse saveInterests(
            @Valid @RequestBody InterestsRequest request, Authentication auth) {
        return settingsService.saveInterests(auth, request);
    }

    /**
     * Records that the caller dismissed the interests question, changing neither interest. No request
     * body; idempotent; any authenticated role.
     *
     * @param auth the current authentication context
     * @return the updated user settings, whose {@code interestsAsked} is true
     */
    @PutMapping("/interests-dismissed")
    public UserSettingsResponse markInterestsDismissed(Authentication auth) {
        return settingsService.markInterestsDismissed(auth);
    }

    /**
     * Recalculates drive times from the user's home to all locations.
     * Rate limited: max once per 30 minutes (enforced in service). Pro and Admin only: drive times
     * from home are a Pro feature, so a Lite account gets 403.
     *
     * @param auth the current authentication context
     * @return the refresh result with count and timestamp
     */
    @PostMapping("/drive-times/refresh")
    @PreAuthorize("hasAnyRole('PRO_USER','ADMIN')")
    public DriveTimeRefreshResponse refreshDriveTimes(Authentication auth) {
        return settingsService.refreshDriveTimes(auth);
    }

    /**
     * Returns the caller's reach — drive minutes and distance — for every enabled location.
     *
     * <p>Deliberately under {@code /api/user/settings}, and not merely for tidiness:
     * {@code HttpCachingConfig}'s revalidatable set is an exact-match allow-list, so a path here is
     * excluded from ETag caching by construction. Reach is home-derived personal data, and ETag
     * revalidation would persist it to a browser HTTP cache JavaScript cannot evict on logout.
     *
     * <p>Pro and Admin only: reach is drive time from home, a Pro feature, so a Lite account gets
     * 403 (the client already shows Lite the locked reach lens and never asks).
     *
     * @param auth the current authentication context
     * @return one entry per enabled location, in id order
     */
    @GetMapping("/reach")
    @PreAuthorize("hasAnyRole('PRO_USER','ADMIN')")
    public List<ReachEntry> getReach(Authentication auth) {
        return reachService.getReach(auth);
    }

    /**
     * Returns the Plan headline recomputed for each drive tier (45, 90 and 150 minutes) in one body, so a tier tap
     * on the client is a lookup and never a request (docs/engineering/reach-scoped-card-plan.md D4, R2).
     *
     * <p>Under {@code /api/user/settings} for the same reason as {@link #getReach}: it depends on the caller's
     * drive times, so it is excluded from ETag caching by construction and stays no-store. Pro and Admin only:
     * a Lite account gets 403 (its tier is locked to Any, and the client never asks). It makes no Claude call.
     *
     * @param origin the away origin's region id, or absent for home. A region with no base is a 400
     * @param auth   the current authentication context
     * @return {@code {measured, briefingVersion, tiers}}; see {@link ReachVerdictResponse}
     */
    @GetMapping("/reach-verdicts")
    @PreAuthorize("hasAnyRole('PRO_USER','ADMIN')")
    public ReachVerdictResponse getReachVerdicts(@RequestParam(name = "origin", required = false) Long origin,
            Authentication auth) {
        return reachVerdictService.compute(auth, origin);
    }

    /**
     * Today's light at the caller's home — the masthead's light rule and its labelled time row.
     *
     * <p>Under {@code /api/user/settings} for the same reason {@code /reach} is: the payload names
     * the caller's home postcode, and {@code HttpCachingConfig}'s revalidatable set is an
     * exact-match allow-list, so a path here can never pick up the {@code Cache-Control: private,
     * no-cache} that would persist it to a browser HTTP cache JavaScript cannot evict on logout.
     *
     * <p>Bearer, with no role gate. A LITE account may save a home postcode — light times are free,
     * drive times are Pro — so gating this would leave the rule permanently dim for the users the
     * masthead's "set a postcode" nudge is aimed at.
     *
     * <p>{@code 204 No Content} when no postcode is saved. That is the masthead's empty state, not
     * an error: it renders a dim rule and the nudge.
     *
     * <p>{@code days} lists sunrise and sunset at the same place for each UK civil date the map can show.
     *
     * <p>The optional {@code origin} is the same region id the reach-verdicts call takes: the times are
     * then the region base's, labelled with the base's name, and an unknown or disabled region is 404
     * (never home's times under another name). An origin with no saved postcode is still 200.
     *
     * @param origin the away origin's region id, or null for home
     * @param auth   the current authentication context
     * @return today's light, or 204 when home is wanted and the caller has saved no postcode
     */
    @GetMapping("/light")
    public ResponseEntity<TodaysLightResponse> getTodaysLight(
            @RequestParam(name = "origin", required = false) Long origin, Authentication auth) {
        TodaysLightResponse light = todaysLightService.getTodaysLight(auth, origin);
        return light == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(light);
    }
}
