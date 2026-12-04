package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.TideExtremeSnapshot;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Pins {@link BatchTriageSupport}: the two fail-soft pre-loads and the pass-through triage call.
 */
class BatchTriageSupportTest {

    private static final LocalDate D1 = LocalDate.of(2026, 6, 1);
    private static final LocalDate D2 = LocalDate.of(2026, 6, 2);

    private final ForecastService forecastService = mock(ForecastService.class);
    private final BatchWeatherPrefetcher prefetcher = mock(BatchWeatherPrefetcher.class);
    private final BatchTriageSupport support = new BatchTriageSupport(forecastService, prefetcher);

    private static LocationEntity location(String name) {
        LocationEntity loc = new LocationEntity();
        loc.setId(1L);
        loc.setName(name);
        loc.setTideType(Set.of(TideType.HIGH));
        return loc;
    }

    @Test
    @SuppressWarnings("unchecked")
    void loadTideSnapshot_passesTheLocationsAndDistinctDates() {
        TideExtremeSnapshot snapshot = mock(TideExtremeSnapshot.class);
        when(forecastService.tideSnapshotFor(any(), any())).thenReturn(snapshot);
        LocationEntity loc = location("Bamburgh");
        List<ForecastCandidate> candidates = List.of(
                new ForecastCandidate(loc, D1, TargetType.SUNRISE),
                new ForecastCandidate(loc, D1, TargetType.SUNSET),
                new ForecastCandidate(loc, D2, TargetType.SUNRISE));

        assertThat(support.loadTideSnapshot(candidates)).isSameAs(snapshot);

        verify(forecastService).tideSnapshotFor(
                org.mockito.ArgumentMatchers.<Collection<LocationEntity>>argThat(
                        c -> c.size() == 3 && c.stream().allMatch(l -> l == loc)),
                org.mockito.ArgumentMatchers.<Collection<LocalDate>>argThat(
                        c -> List.copyOf(c).equals(List.of(D1, D2))));
    }

    @Test
    void loadTideSnapshot_aFailureReturnsNull() {
        when(forecastService.tideSnapshotFor(any(), any())).thenThrow(new IllegalStateException("boom"));

        assertThat(support.loadTideSnapshot(
                List.of(new ForecastCandidate(location("A"), D1, TargetType.SUNRISE)))).isNull();
    }

    @Test
    void prefetchInversionProfiles_switchedOffIsAnEmptyMapWithNoFetch() {
        when(forecastService.inversionV2Enabled()).thenReturn(false);

        assertThat(support.prefetchInversionProfiles(List.of())).isEmpty();

        verify(prefetcher, never()).prefetchInversionProfiles(any());
    }

    @Test
    void prefetchInversionProfiles_enabledReturnsTheFetchedProfiles() {
        Map<Long, InversionProfile> profiles = Map.of(1L, mock(InversionProfile.class));
        List<ForecastCandidate> candidates =
                List.of(new ForecastCandidate(location("A"), D1, TargetType.SUNRISE));
        when(forecastService.inversionV2Enabled()).thenReturn(true);
        when(prefetcher.prefetchInversionProfiles(candidates)).thenReturn(profiles);

        assertThat(support.prefetchInversionProfiles(candidates)).isSameAs(profiles);
    }

    @Test
    void prefetchInversionProfiles_aFailureIsAnEmptyMapNotAnException() {
        when(forecastService.inversionV2Enabled()).thenThrow(new IllegalStateException("boom"));

        assertThat(support.prefetchInversionProfiles(List.of())).isEmpty();
    }

    @Test
    void triageCandidate_callsTheTenArgumentFetchWithNoJobRun() {
        LocationEntity loc = location("A");
        ForecastPreEvalResult expected = mock(ForecastPreEvalResult.class);
        Map<String, WeatherExtractionResult> weather = Map.of();
        CloudPointCache cloud = mock(CloudPointCache.class);
        TideExtremeSnapshot tide = mock(TideExtremeSnapshot.class);
        Map<Long, InversionProfile> profiles = Map.of();
        when(forecastService.fetchWeatherAndTriage(loc, D1, TargetType.SUNSET, loc.getTideType(),
                EvaluationModel.HAIKU, null, weather, cloud, tide, profiles)).thenReturn(expected);

        assertThat(support.triageCandidate(new ForecastCandidate(loc, D1, TargetType.SUNSET),
                EvaluationModel.HAIKU, weather, cloud, tide, profiles)).isSameAs(expected);
    }
}
