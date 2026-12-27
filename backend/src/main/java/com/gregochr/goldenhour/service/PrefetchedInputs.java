package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.WeatherExtractionResult;

import java.util.Map;

/**
 * The collection-scoped inputs a batch collector prefetches once and hands to
 * {@link ForecastService#fetchWeatherAndTriage} for every candidate.
 *
 * <p>Deliberately a plain carrier: no defensive copy and no null-to-empty normalisation, because
 * {@code null} and an empty map mean different things for the map components, and callers rely on
 * the very instances they pass in.
 *
 * @param weather           pre-fetched weather keyed by coord key; {@code null} means fetch individually,
 *                          an empty map means the batch fetch failed (the triage throws
 *                          "Weather data could not be fetched.")
 * @param cloudCache        pre-fetched cloud point cache; {@code null} means live reads
 * @param tideSnapshot      the collection's tide snapshot; {@code null} means live per-candidate reads
 * @param inversionProfiles the run's v2 inversion valley profiles keyed by location id; {@code null} means
 *                          no prefetch ran, so an eligible location's profile is fetched on demand; a map
 *                          without the location's id means "prefetched and none": the slot is scored
 *                          without a profile and there is no on-demand fallback
 */
public record PrefetchedInputs(Map<String, WeatherExtractionResult> weather,
        CloudPointCache cloudCache, TideExtremeSnapshot tideSnapshot,
        Map<Long, InversionProfile> inversionProfiles) {

    /** No prefetch ran: every input is fetched or read live. */
    public static final PrefetchedInputs NONE = new PrefetchedInputs(null, null, null, null);
}
