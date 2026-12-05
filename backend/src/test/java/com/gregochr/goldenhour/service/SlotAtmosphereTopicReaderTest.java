package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SlotAtmosphereEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.MistPotential;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link SlotAtmosphereTopicReader}: INVERSION_CALC and MIST_CALC from {@code slot_atmosphere}.
 */
@ExtendWith(MockitoExtension.class)
@DisplayName("SlotAtmosphereTopicReader")
class SlotAtmosphereTopicReaderTest {

    private static final LocalDate DATE = LocalDate.of(2027, 3, 5);

    @Mock
    private SlotAtmosphereRepository slotAtmosphereRepository;

    private SlotAtmosphereTopicReader reader;

    @BeforeEach
    void setUp() {
        reader = new SlotAtmosphereTopicReader(slotAtmosphereRepository);
    }

    private static LocationEntity inRegion(long locationId, Long regionId) {
        RegionEntity region = regionId == null ? null
                : RegionEntity.builder().id(regionId).name("R" + regionId).build();
        return LocationEntity.builder().id(locationId).name("Loc " + locationId).region(region).build();
    }

    private static SlotAtmosphereEntity inversionRow(LocationEntity location, TargetType event, boolean scored,
            Double score) {
        SlotAtmosphereEntity row = new SlotAtmosphereEntity();
        row.setLocation(location);
        row.setEventType(event);
        row.setInversionScored(scored);
        row.setInversionScore(score);
        return row;
    }

    private static SlotAtmosphereEntity mistRow(LocationEntity location, TargetType event, boolean scored,
            Double score, String band) {
        SlotAtmosphereEntity row = new SlotAtmosphereEntity();
        row.setLocation(location);
        row.setEventType(event);
        row.setMistScored(scored);
        row.setMistScore(score);
        row.setMistPotential(band);
        return row;
    }

    private void rows(SlotAtmosphereEntity... rows) {
        when(slotAtmosphereRepository.findInDateRange(DATE, DATE)).thenReturn(List.of(rows));
    }

    // ------------------------------------------------------------------ inversion

    @Test
    @DisplayName("inversion: no rows reads as an empty map")
    void inversion_noRows_isEmpty() {
        rows();

        assertThat(reader.inversion(DATE)).isEmpty();
    }

    @Test
    @DisplayName("inversion: a SUNRISE score of 9 is present and landed, the score is the intensity")
    void inversion_scoreAtStrongThreshold_isPresent() {
        rows(inversionRow(inRegion(10L, 1L), TargetType.SUNRISE, true, 9.0));

        TopicReading reading = reader.inversion(DATE).get(1L);

        assertThat(reading.present()).isTrue();
        assertThat(reading.landedOnWindow()).isEqualTo(Boolean.TRUE);
        assertThat(reading.maxIntensity()).isEqualTo(new BigDecimal("9.0"));
    }

    @Test
    @DisplayName("inversion: a score of 8.9 is a measured absence carrying the score")
    void inversion_scoreJustBelowThreshold_isMeasuredAbsence() {
        rows(inversionRow(inRegion(10L, 1L), TargetType.SUNRISE, true, 8.9));

        TopicReading reading = reader.inversion(DATE).get(1L);

        assertThat(reading.present()).isFalse();
        assertThat(reading.landedOnWindow()).isNull();
        assertThat(reading.maxIntensity()).isEqualTo(new BigDecimal("8.9"));
    }

    @Test
    @DisplayName("inversion: the region's intensity is its highest score and one strong row makes it present")
    void inversion_regionMaxAndAnyStrong() {
        LocationEntity location = inRegion(10L, 1L);
        rows(inversionRow(location, TargetType.SUNRISE, true, 4.5),
                inversionRow(location, TargetType.SUNRISE, true, 9.5),
                inversionRow(location, TargetType.SUNRISE, true, 6.0));

        TopicReading reading = reader.inversion(DATE).get(1L);

        assertThat(reading.present()).isTrue();
        assertThat(reading.maxIntensity()).isEqualTo(new BigDecimal("9.5"));
    }

    @ParameterizedTest
    @EnumSource(value = TargetType.class, names = {"SUNSET", "HOURLY"})
    @DisplayName("inversion: only SUNRISE rows count, every other event type is skipped")
    void inversion_nonSunriseEvents_areSkipped(TargetType event) {
        rows(inversionRow(inRegion(10L, 1L), event, true, 9.5));

        assertThat(reader.inversion(DATE)).isEmpty();
    }

    @Test
    @DisplayName("inversion: a row with no event type is skipped")
    void inversion_nullEventType_isSkipped() {
        rows(inversionRow(inRegion(10L, 1L), null, true, 9.5));

        assertThat(reader.inversion(DATE)).isEmpty();
    }

    @Test
    @DisplayName("inversion: a row whose inversion_scored flag is false is not part of the population")
    void inversion_unscoredRow_isSkipped() {
        rows(inversionRow(inRegion(10L, 1L), TargetType.SUNRISE, false, 9.5));

        assertThat(reader.inversion(DATE)).isEmpty();
    }

    @Test
    @DisplayName("inversion: a scored row with a null score is unmeasured and logs nothing")
    void inversion_nullScore_isSkipped() {
        rows(inversionRow(inRegion(10L, 1L), TargetType.SUNRISE, true, null));

        assertThat(reader.inversion(DATE)).isEmpty();
    }

    @Test
    @DisplayName("inversion: a row with no location, no region or no region id is skipped")
    void inversion_rowsWithoutRegionId_areSkipped() {
        SlotAtmosphereEntity noLocation = inversionRow(null, TargetType.SUNRISE, true, 9.5);
        rows(noLocation, inversionRow(inRegion(10L, null), TargetType.SUNRISE, true, 9.5));

        assertThat(reader.inversion(DATE)).isEmpty();
    }

    @Test
    @DisplayName("inversion: regions come out in first-seen order")
    void inversion_keepsFirstSeenOrder() {
        rows(inversionRow(inRegion(20L, 2L), TargetType.SUNRISE, true, 1.0),
                inversionRow(inRegion(10L, 1L), TargetType.SUNRISE, true, 1.0));

        assertThat(reader.inversion(DATE).keySet()).containsExactly(2L, 1L);
    }

    // ------------------------------------------------------------------ mist

    @Test
    @DisplayName("mist: no rows reads as an empty map")
    void mist_noRows_isEmpty() {
        rows();

        assertThat(reader.mist(DATE)).isEmpty();
    }

    @ParameterizedTest
    @EnumSource(MistPotential.class)
    @DisplayName("mist: present exactly when the stored band is LIKELY, whatever the other bands")
    void mist_presentOnlyForLikely(MistPotential band) {
        rows(mistRow(inRegion(10L, 1L), TargetType.SUNRISE, true, 6.5, band.name()));

        TopicReading reading = reader.mist(DATE).get(1L);

        assertThat(reading.present()).isEqualTo(band == MistPotential.LIKELY);
        assertThat(reading.landedOnWindow()).isEqualTo(band == MistPotential.LIKELY ? Boolean.TRUE : null);
        assertThat(reading.maxIntensity()).isEqualTo(new BigDecimal("6.5"));
    }

    @Test
    @DisplayName("mist: a band stored in another case is not LIKELY (the band is read, never normalised)")
    void mist_lowerCaseBand_isNotLikely() {
        rows(mistRow(inRegion(10L, 1L), TargetType.SUNRISE, true, 6.5, "likely"));

        assertThat(reader.mist(DATE).get(1L).present()).isFalse();
    }

    @ParameterizedTest
    @EnumSource(value = TargetType.class, names = {"SUNRISE", "SUNSET"})
    @DisplayName("mist: both light windows count")
    void mist_sunriseAndSunset_bothCount(TargetType event) {
        rows(mistRow(inRegion(10L, 1L), event, true, 8.0, "LIKELY"));

        assertThat(reader.mist(DATE).get(1L).present()).isTrue();
    }

    @Test
    @DisplayName("mist: an HOURLY row is skipped")
    void mist_hourlyEvent_isSkipped() {
        rows(mistRow(inRegion(10L, 1L), TargetType.HOURLY, true, 8.0, "LIKELY"));

        assertThat(reader.mist(DATE)).isEmpty();
    }

    @Test
    @DisplayName("mist: a row with no event type throws, exactly as the immutable event list does")
    void mist_nullEventType_throwsNullPointer() {
        rows(mistRow(inRegion(10L, 1L), null, true, 8.0, "LIKELY"));

        assertThatThrownBy(() -> reader.mist(DATE)).isInstanceOf(NullPointerException.class);
    }

    @Test
    @DisplayName("mist: a row whose mist_scored flag is false is not part of the population")
    void mist_unscoredRow_isSkipped() {
        rows(mistRow(inRegion(10L, 1L), TargetType.SUNRISE, false, 8.0, "LIKELY"));

        assertThat(reader.mist(DATE)).isEmpty();
    }

    @Test
    @DisplayName("mist: a scored row with a null score is unmeasured")
    void mist_nullScore_isSkipped() {
        rows(mistRow(inRegion(10L, 1L), TargetType.SUNRISE, true, null, "LIKELY"));

        assertThat(reader.mist(DATE)).isEmpty();
    }

    @Test
    @DisplayName("mist: a scored row with a score but no band is unmeasured")
    void mist_nullBand_isSkipped() {
        rows(mistRow(inRegion(10L, 1L), TargetType.SUNRISE, true, 8.0, null));

        assertThat(reader.mist(DATE)).isEmpty();
    }

    @Test
    @DisplayName("mist: a row with no location, no region or no region id is skipped")
    void mist_rowsWithoutRegionId_areSkipped() {
        rows(mistRow(null, TargetType.SUNRISE, true, 8.0, "LIKELY"),
                mistRow(inRegion(10L, null), TargetType.SUNRISE, true, 8.0, "LIKELY"));

        assertThat(reader.mist(DATE)).isEmpty();
    }

    @Test
    @DisplayName("mist: the region's intensity is its highest score across both windows")
    void mist_regionMax() {
        LocationEntity location = inRegion(10L, 1L);
        rows(mistRow(location, TargetType.SUNRISE, true, 6.5, "POSSIBLE"),
                mistRow(location, TargetType.SUNSET, true, 8.0, "LIKELY"));

        Map<Long, TopicReading> byRegion = reader.mist(DATE);

        assertThat(byRegion.get(1L).maxIntensity()).isEqualTo(new BigDecimal("8.0"));
        assertThat(byRegion.get(1L).present()).isTrue();
    }

    @Test
    @DisplayName("mist: regions come out in first-seen order")
    void mist_keepsFirstSeenOrder() {
        rows(mistRow(inRegion(20L, 2L), TargetType.SUNRISE, true, 1.0, "NONE"),
                mistRow(inRegion(10L, 1L), TargetType.SUNRISE, true, 1.0, "NONE"));

        assertThat(reader.mist(DATE).keySet()).containsExactly(2L, 1L);
    }
}
