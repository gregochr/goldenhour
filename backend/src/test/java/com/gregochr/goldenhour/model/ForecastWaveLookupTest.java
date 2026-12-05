package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.MarineWaveEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.ForecastWaveLookup.DateRange;
import com.gregochr.goldenhour.model.ForecastWaveLookup.WaveInfo;
import com.gregochr.goldenhour.repository.MarineWaveRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for {@link ForecastWaveLookup}: the coastal gate, the single-row query, the
 * preloaded-map path and the bulk preload, one case per branch.
 */
@ExtendWith(MockitoExtension.class)
class ForecastWaveLookupTest {

    private static final LocalDate DATE = LocalDate.of(2026, 6, 17);

    @Mock
    private MarineWaveRepository marineWaveRepository;

    private ForecastWaveLookup lookup;

    @BeforeEach
    void setUp() {
        lookup = new ForecastWaveLookup(marineWaveRepository);
    }

    private static LocationEntity location(Long id, Set<TideType> tides) {
        return LocationEntity.builder().id(id).name("Bamburgh").lat(55.6).lon(-1.7).tideType(tides).build();
    }

    private static ForecastEvaluationEntity entityOn(LocalDate date) {
        ForecastEvaluationEntity e = new ForecastEvaluationEntity();
        e.setTargetDate(date);
        return e;
    }

    private static MarineWaveEntity sample(LocationEntity loc, LocalDate date, TargetType type, Double hs) {
        MarineWaveEntity w = new MarineWaveEntity();
        w.setLocation(loc);
        w.setEvaluationDate(date);
        w.setEventType(type);
        w.setSignificantWaveHeightMetres(hs);
        return w;
    }

    // ── isCoastalWaveSlot: one case per clause ───────────────────────────────

    @Test
    @DisplayName("isCoastalWaveSlot is true for a dated SUNSET at a located site with a tide preference")
    void isCoastalWaveSlot_coastalSolarSlot_isTrue() {
        assertThat(lookup.isCoastalWaveSlot(location(7L, Set.of(TideType.HIGH)), DATE, TargetType.SUNSET)).isTrue();
    }

    @Test
    @DisplayName("isCoastalWaveSlot is false for a null location")
    void isCoastalWaveSlot_nullLocation_isFalse() {
        assertThat(lookup.isCoastalWaveSlot(null, DATE, TargetType.SUNSET)).isFalse();
    }

    @Test
    @DisplayName("isCoastalWaveSlot is false for a location with no id")
    void isCoastalWaveSlot_nullLocationId_isFalse() {
        assertThat(lookup.isCoastalWaveSlot(location(null, Set.of(TideType.HIGH)), DATE, TargetType.SUNSET))
                .isFalse();
    }

    @Test
    @DisplayName("isCoastalWaveSlot is false for a null date")
    void isCoastalWaveSlot_nullDate_isFalse() {
        assertThat(lookup.isCoastalWaveSlot(location(7L, Set.of(TideType.HIGH)), null, TargetType.SUNSET)).isFalse();
    }

    @Test
    @DisplayName("isCoastalWaveSlot is false for a null target type")
    void isCoastalWaveSlot_nullType_isFalse() {
        assertThat(lookup.isCoastalWaveSlot(location(7L, Set.of(TideType.HIGH)), DATE, null)).isFalse();
    }

    @Test
    @DisplayName("isCoastalWaveSlot is false for an HOURLY slot")
    void isCoastalWaveSlot_hourly_isFalse() {
        assertThat(lookup.isCoastalWaveSlot(location(7L, Set.of(TideType.HIGH)), DATE, TargetType.HOURLY)).isFalse();
    }

    @Test
    @DisplayName("isCoastalWaveSlot is false when the tide preference is null")
    void isCoastalWaveSlot_nullTideType_isFalse() {
        assertThat(lookup.isCoastalWaveSlot(location(7L, null), DATE, TargetType.SUNSET)).isFalse();
    }

    @Test
    @DisplayName("isCoastalWaveSlot is false when the tide preference is empty (inland)")
    void isCoastalWaveSlot_emptyTideType_isFalse() {
        assertThat(lookup.isCoastalWaveSlot(location(7L, Set.of()), DATE, TargetType.SUNSET)).isFalse();
    }

    // ── resolveWave ──────────────────────────────────────────────────────────

    @Test
    @DisplayName("resolveWave returns NONE for a non-coastal slot without querying the repository")
    void resolveWave_nonCoastal_returnsNoneWithoutQuery() {
        WaveInfo info = lookup.resolveWave(location(7L, Set.of()), DATE, TargetType.SUNSET);

        assertThat(info).isSameAs(WaveInfo.NONE);
        verifyNoInteractions(marineWaveRepository);
    }

    @Test
    @DisplayName("resolveWave returns the height and band of a persisted sample (1.30 m is moderate)")
    void resolveWave_persistedSample_returnsHeightAndBand() {
        LocationEntity loc = location(7L, Set.of(TideType.HIGH));
        when(marineWaveRepository.findByLocation_IdAndEvaluationDateAndEventType(7L, DATE, TargetType.SUNSET))
                .thenReturn(Optional.of(sample(loc, DATE, TargetType.SUNSET, 1.30)));

        WaveInfo info = lookup.resolveWave(loc, DATE, TargetType.SUNSET);

        assertThat(info).isEqualTo(new WaveInfo(1.30, "moderate"));
    }

    @Test
    @DisplayName("resolveWave returns NONE when no sample was persisted")
    void resolveWave_noSample_returnsNone() {
        LocationEntity loc = location(7L, Set.of(TideType.HIGH));
        when(marineWaveRepository.findByLocation_IdAndEvaluationDateAndEventType(7L, DATE, TargetType.SUNSET))
                .thenReturn(Optional.empty());

        assertThat(lookup.resolveWave(loc, DATE, TargetType.SUNSET)).isSameAs(WaveInfo.NONE);
    }

    @Test
    @DisplayName("resolveWave returns NONE when the sample carries no height")
    void resolveWave_sampleWithoutHeight_returnsNone() {
        LocationEntity loc = location(7L, Set.of(TideType.HIGH));
        when(marineWaveRepository.findByLocation_IdAndEvaluationDateAndEventType(7L, DATE, TargetType.SUNSET))
                .thenReturn(Optional.of(sample(loc, DATE, TargetType.SUNSET, null)));

        assertThat(lookup.resolveWave(loc, DATE, TargetType.SUNSET)).isSameAs(WaveInfo.NONE);
    }

    // ── forRow ───────────────────────────────────────────────────────────────

    @Test
    @DisplayName("forRow reads a coastal slot from the preloaded map by locationId|date|type, without a query")
    void forRow_coastalSlotWithMap_readsMap() {
        LocationEntity loc = location(7L, Set.of(TideType.HIGH));
        Map<String, WaveInfo> byKey = Map.of("7|2026-06-17|SUNSET", new WaveInfo(2.6, "rough"));

        WaveInfo info = lookup.forRow(loc, DATE, TargetType.SUNSET, byKey);

        assertThat(info).isEqualTo(new WaveInfo(2.6, "rough"));
        verifyNoInteractions(marineWaveRepository);
    }

    @Test
    @DisplayName("forRow returns NONE for a coastal slot whose key is absent from the preloaded map")
    void forRow_coastalSlotKeyAbsent_returnsNone() {
        LocationEntity loc = location(7L, Set.of(TideType.HIGH));

        WaveInfo info = lookup.forRow(loc, DATE, TargetType.SUNRISE, Map.of("7|2026-06-17|SUNSET",
                new WaveInfo(2.6, "rough")));

        assertThat(info).isSameAs(WaveInfo.NONE);
        verifyNoInteractions(marineWaveRepository);
    }

    @Test
    @DisplayName("forRow ignores the map for a non-coastal slot, so a stale entry is never surfaced")
    void forRow_nonCoastalSlotWithMap_ignoresMap() {
        LocationEntity inland = location(7L, Set.of());
        Map<String, WaveInfo> byKey = Map.of("7|2026-06-17|SUNSET", new WaveInfo(2.6, "rough"));

        assertThat(lookup.forRow(inland, DATE, TargetType.SUNSET, byKey)).isSameAs(WaveInfo.NONE);
        verifyNoInteractions(marineWaveRepository);
    }

    @Test
    @DisplayName("forRow falls back to the per-row query when no map was preloaded")
    void forRow_nullMap_queriesRepository() {
        LocationEntity loc = location(7L, Set.of(TideType.HIGH));
        when(marineWaveRepository.findByLocation_IdAndEvaluationDateAndEventType(7L, DATE, TargetType.SUNSET))
                .thenReturn(Optional.of(sample(loc, DATE, TargetType.SUNSET, 0.05)));

        assertThat(lookup.forRow(loc, DATE, TargetType.SUNSET, null)).isEqualTo(new WaveInfo(0.05, "calm"));
    }

    // ── preloadWaves ─────────────────────────────────────────────────────────

    @Test
    @DisplayName("preloadWaves returns an empty map without querying when no entity has a target date")
    void preloadWaves_noDates_returnsEmptyWithoutQuery() {
        Map<String, WaveInfo> byKey = lookup.preloadWaves(List.of(entityOn(null)));

        assertThat(byKey).isEmpty();
        verifyNoInteractions(marineWaveRepository);
    }

    @Test
    @DisplayName("preloadWaves queries the min..max date range and keys samples by locationId|date|event type")
    void preloadWaves_dated_keysSamplesByLocationDateAndType() {
        LocationEntity loc = location(7L, Set.of(TideType.HIGH));
        LocalDate later = DATE.plusDays(2);
        when(marineWaveRepository.findByEvaluationDateBetween(DATE, later)).thenReturn(List.of(
                sample(loc, DATE, TargetType.SUNSET, 4.2), sample(loc, later, TargetType.SUNRISE, 9.5)));

        Map<String, WaveInfo> byKey = lookup.preloadWaves(
                List.of(entityOn(later), entityOn(null), entityOn(DATE)));

        assertThat(byKey).containsOnly(
                Map.entry("7|2026-06-17|SUNSET", new WaveInfo(4.2, "very rough")),
                Map.entry("7|2026-06-19|SUNRISE", new WaveInfo(9.5, "very high")));
        verify(marineWaveRepository).findByEvaluationDateBetween(DATE, later);
        verifyNoMoreInteractions(marineWaveRepository);
    }

    @Test
    @DisplayName("preloadWaves skips samples with no height, no location or a location with no id")
    void preloadWaves_incompleteSamples_areSkipped() {
        LocationEntity loc = location(7L, Set.of(TideType.HIGH));
        when(marineWaveRepository.findByEvaluationDateBetween(DATE, DATE)).thenReturn(List.of(
                sample(loc, DATE, TargetType.SUNSET, null),
                sample(null, DATE, TargetType.SUNSET, 1.0),
                sample(location(null, Set.of(TideType.HIGH)), DATE, TargetType.SUNSET, 1.0),
                sample(loc, DATE, TargetType.SUNRISE, 0.3)));

        Map<String, WaveInfo> byKey = lookup.preloadWaves(List.of(entityOn(DATE)));

        assertThat(byKey).containsOnly(Map.entry("7|2026-06-17|SUNRISE", new WaveInfo(0.3, "smooth")));
    }

    // ── DateRange ────────────────────────────────────────────────────────────

    @Test
    @DisplayName("DateRange.of is empty for no entities")
    void dateRange_noEntities_isEmpty() {
        assertThat(DateRange.of(List.of())).isEmpty();
    }

    @Test
    @DisplayName("DateRange.of spans the earliest and latest non-null dates regardless of order")
    void dateRange_unorderedDates_spansMinToMax() {
        List<ForecastEvaluationEntity> entities = List.of(
                entityOn(DATE), entityOn(DATE.minusDays(3)), entityOn(null), entityOn(DATE.plusDays(5)),
                entityOn(DATE.plusDays(1)));

        assertThat(DateRange.of(entities)).contains(new DateRange(DATE.minusDays(3), DATE.plusDays(5)));
    }

    @Test
    @DisplayName("DateRange.of for a single date is that date on both ends")
    void dateRange_singleDate_isThatDateTwice() {
        assertThat(DateRange.of(List.of(entityOn(DATE)))).contains(new DateRange(DATE, DATE));
    }
}
