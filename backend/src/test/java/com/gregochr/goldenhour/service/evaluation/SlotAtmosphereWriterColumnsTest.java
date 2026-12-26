package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.SlotAtmosphereEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AerosolData;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CoastalMistBand;
import com.gregochr.goldenhour.model.CoastalMistResult;
import com.gregochr.goldenhour.model.ComfortData;
import com.gregochr.goldenhour.model.InversionV2Result;
import com.gregochr.goldenhour.model.MistPotential;
import com.gregochr.goldenhour.model.StormSurgeBreakdown;
import com.gregochr.goldenhour.model.TideRiskLevel;
import com.gregochr.goldenhour.model.WeatherData;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Column-by-column behaviour of {@link SlotAtmosphereWriter#write}: what a second write does to each
 * column when a group of readings is absent, the repository calls, and what a failure leaves behind.
 */
@ExtendWith(MockitoExtension.class)
class SlotAtmosphereWriterColumnsTest {

    private static final LocalDate DATE = LocalDate.of(2026, 6, 21);
    private static final Instant FIRST_AT = Instant.parse("2026-06-21T03:00:00Z");
    private static final Instant SECOND_AT = Instant.parse("2026-06-21T15:00:00Z");
    private static final long LOCATION_ID = 7L;

    /** The groups of readings a snapshot can carry. */
    enum Group { AEROSOL, SURGE, WEATHER, COMFORT, INVERSION, INVERSION_V2, MIST, COASTAL_MIST }

    @Mock
    private SlotAtmosphereRepository repository;

    private final LocationEntity location = location();

    private static LocationEntity location() {
        LocationEntity loc = new LocationEntity();
        loc.setId(LOCATION_ID);
        loc.setName("Cat Bells");
        return loc;
    }

    private SlotAtmosphereWriter writerAt(Instant now) {
        return new SlotAtmosphereWriter(repository, Clock.fixed(now, ZoneOffset.UTC), true);
    }

    private void stubFind(SlotAtmosphereEntity row) {
        when(repository.findByLocationIdAndEvaluationDateAndEventType(LOCATION_ID, DATE, TargetType.SUNSET))
                .thenReturn(Optional.ofNullable(row));
    }

    /** One set of readings; {@code n} selects a distinct value for every column. */
    private static AtmosphericData data(int n, Set<Group> present) {
        AerosolData aerosol = present.contains(Group.AEROSOL)
                ? new AerosolData(dec(10 + n), dec(20 + n), dec(30 + n), 600) : null;
        StormSurgeBreakdown surge = present.contains(Group.SURGE)
                ? surge(40.0 + n, 50.0 + n, 60.0 + n, n == 1 ? TideRiskLevel.HIGH : TideRiskLevel.LOW) : null;
        WeatherData weather = present.contains(Group.WEATHER) ? weather(70 + n, 80.0 + n, 90.0 + n) : null;
        ComfortData comfort = present.contains(Group.COMFORT) ? new ComfortData(100.0 + n, 1.0, 1) : null;
        Double inversion = present.contains(Group.INVERSION) ? 110.0 + n : null;
        InversionV2Result v2 = present.contains(Group.INVERSION_V2) ? inversionV2(120.0 + n, 130.0 + n) : null;
        Double mist = present.contains(Group.MIST) ? 140.0 + n : null;
        MistPotential potential = null;
        if (present.contains(Group.MIST)) {
            potential = n == 1 ? MistPotential.LIKELY : MistPotential.FOGBOUND;
        }
        CoastalMistResult coastal = present.contains(Group.COASTAL_MIST)
                ? coastal(n == 1 ? CoastalMistBand.LIGHT : CoastalMistBand.THICK, 50 + n, 150.0 + n) : null;
        return snapshot(weather, aerosol, comfort, surge, inversion, mist, potential, v2, coastal);
    }

    private static AtmosphericData snapshot(WeatherData weather, AerosolData aerosol, ComfortData comfort,
            StormSurgeBreakdown surge, Double inversion, Double mist, MistPotential potential,
            InversionV2Result v2, CoastalMistResult coastal) {
        return new AtmosphericData("Cat Bells", LocalDateTime.of(2026, 6, 21, 20, 30), TargetType.SUNSET,
                null, weather, aerosol, comfort, null, null, null, null, null, surge, null, null,
                inversion, null, null, null, null, mist, potential, v2, coastal);
    }

    private static BigDecimal dec(int value) {
        return BigDecimal.valueOf(value);
    }

    private static WeatherData weather(int humidity, Double snowDepth, Double freezingLevel) {
        return new WeatherData(20000, BigDecimal.ONE, 180, BigDecimal.ZERO, humidity, 1, BigDecimal.TEN,
                9.0, 1015.0, null, snowDepth, freezingLevel, null, null, null);
    }

    private static StormSurgeBreakdown surge(double total, double speed, double direction, TideRiskLevel level) {
        return new StormSurgeBreakdown(0.1, 0.2, total, 995.0, speed, direction, 0.9, level, "x");
    }

    private static InversionV2Result inversionV2(Double v1, Double raw) {
        return new InversionV2Result(null, v1, raw, 1.0, null, null, null, null, null, null, null, null,
                false, null, null, false, false, false, null, null, false);
    }

    private static CoastalMistResult coastal(CoastalMistBand band, Integer lowCloud, Double precip) {
        return new CoastalMistResult(band, 900, 1.0, lowCloud, precip);
    }

    /** The row a write of {@code data(n, present)} must leave, starting from an earlier row or nothing. */
    private SlotAtmosphereEntity expected(int n, Set<Group> present, SlotAtmosphereEntity before, Instant at) {
        SlotAtmosphereEntity row = new SlotAtmosphereEntity();
        row.setLocation(location);
        row.setEvaluationDate(DATE);
        row.setEventType(TargetType.SUNSET);
        if (present.contains(Group.AEROSOL)) {
            row.setAerosolOpticalDepth(dec(30 + n));
            row.setDust(dec(20 + n));
            row.setPm25(dec(10 + n));
        } else if (before != null) {
            row.setAerosolOpticalDepth(before.getAerosolOpticalDepth());
            row.setDust(before.getDust());
            row.setPm25(before.getPm25());
        }
        if (present.contains(Group.SURGE)) {
            row.setSurgeRiskLevel(n == 1 ? "HIGH" : "LOW");
            row.setSurgeTotalMetres(40.0 + n);
            row.setSurgeWindSpeedMs(50.0 + n);
            row.setSurgeWindDirectionDegrees(60.0 + n);
        }
        if (present.contains(Group.WEATHER)) {
            row.setSnowDepthMetres(80.0 + n);
            row.setFreezingLevelMetres(90.0 + n);
            row.setHumidity(70 + n);
        } else if (before != null) {
            row.setSnowDepthMetres(before.getSnowDepthMetres());
            row.setFreezingLevelMetres(before.getFreezingLevelMetres());
            row.setHumidity(before.getHumidity());
        }
        if (present.contains(Group.COMFORT)) {
            row.setTemperatureCelsius(100.0 + n);
        } else if (before != null) {
            row.setTemperatureCelsius(before.getTemperatureCelsius());
        }
        row.setInversionScore(present.contains(Group.INVERSION) ? 110.0 + n : null);
        row.setInversionScored(true);
        row.setInversionScoreV1(present.contains(Group.INVERSION_V2) ? 120.0 + n : null);
        row.setInversionScoreV2Raw(present.contains(Group.INVERSION_V2) ? 130.0 + n : null);
        row.setMistScore(present.contains(Group.MIST) ? 140.0 + n : null);
        row.setMistScored(true);
        if (present.contains(Group.MIST)) {
            row.setMistPotential(n == 1 ? "LIKELY" : "FOGBOUND");
        }
        boolean hasCoastal = present.contains(Group.COASTAL_MIST);
        if (hasCoastal) {
            row.setCoastalMistBand(n == 1 ? "LIGHT" : "THICK");
            row.setCoastalMistLowCloudPct(50 + n);
            row.setCoastalMistPrecipMm(150.0 + n);
        }
        row.setCoastalMistScored(hasCoastal);
        row.setEvaluatedAt(at);
        return row;
    }

    static Stream<Set<Group>> absentOneOrTwo() {
        List<Set<Group>> sets = new ArrayList<>();
        Group[] groups = Group.values();
        for (int i = 0; i < groups.length; i++) {
            sets.add(EnumSet.of(groups[i]));
            for (int j = i + 1; j < groups.length; j++) {
                sets.add(EnumSet.of(groups[i], groups[j]));
            }
        }
        return sets.stream();
    }

    @ParameterizedTest(name = "second write without {0}")
    @MethodSource("absentOneOrTwo")
    @DisplayName("a second write: surge, inversion and mist columns clear; aerosol, weather and comfort stay")
    void secondWriteWithGroupsAbsent(Set<Group> absent) {
        EnumSet<Group> all = EnumSet.allOf(Group.class);
        stubFind(null);
        writerAt(FIRST_AT).write(location, DATE, TargetType.SUNSET, data(1, all));
        SlotAtmosphereEntity row = savedRow();
        SlotAtmosphereEntity first = expected(1, all, null, FIRST_AT);
        assertThat(row).usingRecursiveComparison().isEqualTo(first);

        clearInvocations(repository);
        stubFind(row);
        EnumSet<Group> present = EnumSet.complementOf(EnumSet.copyOf(absent));
        writerAt(SECOND_AT).write(location, DATE, TargetType.SUNSET, data(2, present));

        assertThat(savedRow()).isSameAs(row);
        assertThat(row).usingRecursiveComparison().isEqualTo(expected(2, present, first, SECOND_AT));
    }

    @Test
    @DisplayName("a row not found is a new row with no id, saved after exactly one find")
    void insert() {
        stubFind(null);

        writerAt(FIRST_AT).write(location, DATE, TargetType.SUNSET, data(1, EnumSet.noneOf(Group.class)));

        InOrder order = inOrder(repository);
        order.verify(repository).findByLocationIdAndEvaluationDateAndEventType(
                LOCATION_ID, DATE, TargetType.SUNSET);
        SlotAtmosphereEntity row = capture(order);
        verifyNoMoreInteractions(repository);
        assertThat(row.getId()).isNull();
        assertThat(row.getLocation()).isSameAs(location);
        assertThat(row).usingRecursiveComparison()
                .isEqualTo(expected(1, EnumSet.noneOf(Group.class), null, FIRST_AT));
    }

    @Test
    @DisplayName("an existing row keeps its id and takes the passed location instance")
    void updateKeepsId() {
        SlotAtmosphereEntity existing = new SlotAtmosphereEntity();
        existing.setId(99L);
        existing.setLocation(location());
        stubFind(existing);

        writerAt(SECOND_AT).write(location, DATE, TargetType.SUNSET, data(1, EnumSet.noneOf(Group.class)));

        assertThat(savedRow()).isSameAs(existing);
        assertThat(existing.getId()).isEqualTo(99L);
        assertThat(existing.getLocation()).isSameAs(location);
    }

    @Test
    @DisplayName("a present aerosol, weather or comfort group writes its null readings over old values")
    void nullsInsidePresentGroups() {
        SlotAtmosphereEntity row = expected(1, EnumSet.allOf(Group.class), null, FIRST_AT);
        stubFind(row);
        AtmosphericData nulls = snapshot(weather(0, null, null), new AerosolData(null, null, null, 0),
                new ComfortData(null, null, null), null, null, null, null, inversionV2(5.0, null), null);

        writerAt(SECOND_AT).write(location, DATE, TargetType.SUNSET, nulls);

        SlotAtmosphereEntity want = expected(1, EnumSet.noneOf(Group.class), null, SECOND_AT);
        want.setHumidity(0);
        assertThat(row).usingRecursiveComparison().isEqualTo(want);
    }

    @Test
    @DisplayName("inversion v1 is stored as null when v2 has a raw score but no old score")
    void inversionV1NullInsideScoredResult() {
        stubFind(null);
        AtmosphericData rawOnly = snapshot(null, null, null, null, null, null, null,
                inversionV2(null, 4.0), coastal(CoastalMistBand.NONE, null, null));

        writerAt(FIRST_AT).write(location, DATE, TargetType.SUNSET, rawOnly);

        SlotAtmosphereEntity row = savedRow();
        assertThat(row.getInversionScoreV1()).isNull();
        assertThat(row.getInversionScoreV2Raw()).isEqualTo(4.0);
        assertThat(row.getCoastalMistBand()).isEqualTo("NONE");
        assertThat(row.getCoastalMistLowCloudPct()).isNull();
        assertThat(row.getCoastalMistPrecipMm()).isNull();
        assertThat(row.isCoastalMistScored()).isTrue();
    }

    @Test
    @DisplayName("a mist band is stored even when there is no mist score")
    void mistPotentialWithoutScore() {
        stubFind(null);
        AtmosphericData bandOnly = snapshot(null, null, null, null, null, null, MistPotential.LIKELY,
                null, null);

        writerAt(FIRST_AT).write(location, DATE, TargetType.SUNSET, bandOnly);

        SlotAtmosphereEntity row = savedRow();
        assertThat(row.getMistScore()).isNull();
        assertThat(row.getMistPotential()).isEqualTo("LIKELY");
    }

    @Test
    @DisplayName("SUNRISE is found and stored under SUNRISE")
    void sunrise() {
        when(repository.findByLocationIdAndEvaluationDateAndEventType(LOCATION_ID, DATE, TargetType.SUNRISE))
                .thenReturn(Optional.empty());

        writerAt(FIRST_AT).write(location, DATE, TargetType.SUNRISE, data(1, EnumSet.noneOf(Group.class)));

        assertThat(savedRow().getEventType()).isEqualTo(TargetType.SUNRISE);
    }

    @Test
    @DisplayName("the flag off, an HOURLY event or null data touch neither the repository nor the location")
    void noOpGuardsReadNothing() {
        LocationEntity untouched = org.mockito.Mockito.mock(LocationEntity.class);
        AtmosphericData snapshot = data(1, EnumSet.allOf(Group.class));

        new SlotAtmosphereWriter(repository, Clock.systemUTC(), false)
                .write(untouched, DATE, TargetType.SUNSET, snapshot);
        writerAt(FIRST_AT).write(untouched, DATE, TargetType.HOURLY, snapshot);
        writerAt(FIRST_AT).write(untouched, DATE, TargetType.SUNSET, null);

        verifyNoInteractions(repository, untouched);
    }

    @Test
    @DisplayName("a null location throws before the repository is called")
    void nullLocation() {
        assertThatThrownBy(() -> writerAt(FIRST_AT)
                .write(null, DATE, TargetType.SUNSET, data(1, EnumSet.noneOf(Group.class))))
                .isInstanceOf(NullPointerException.class);
        verifyNoInteractions(repository);
    }

    @Test
    @DisplayName("a failing find propagates unchanged and nothing is saved")
    void findThrows() {
        IllegalStateException boom = new IllegalStateException("find");
        when(repository.findByLocationIdAndEvaluationDateAndEventType(LOCATION_ID, DATE, TargetType.SUNSET))
                .thenThrow(boom);

        assertThatThrownBy(() -> writerAt(FIRST_AT)
                .write(location, DATE, TargetType.SUNSET, data(1, EnumSet.allOf(Group.class))))
                .isSameAs(boom);
        verify(repository).findByLocationIdAndEvaluationDateAndEventType(LOCATION_ID, DATE, TargetType.SUNSET);
        verifyNoMoreInteractions(repository);
    }

    @Test
    @DisplayName("a failing save propagates unchanged")
    void saveThrows() {
        SlotAtmosphereEntity existing = new SlotAtmosphereEntity();
        stubFind(existing);
        IllegalStateException boom = new IllegalStateException("save");
        when(repository.save(existing)).thenThrow(boom);

        assertThatThrownBy(() -> writerAt(FIRST_AT)
                .write(location, DATE, TargetType.SUNSET, data(1, EnumSet.allOf(Group.class))))
                .isSameAs(boom);
    }

    @Test
    @DisplayName("a surge with no risk level throws after the key and aerosol are set, before anything else")
    void surgeWithoutRiskLevel() {
        SlotAtmosphereEntity row = expected(1, EnumSet.allOf(Group.class), null, FIRST_AT);
        stubFind(row);
        AtmosphericData broken = snapshot(weather(72, 82.0, 92.0), new AerosolData(dec(12), dec(22), dec(32), 1),
                new ComfortData(102.0, 1.0, 1), surge(1.0, 2.0, 3.0, null), 1.0, 2.0, null, null, null);

        assertThatThrownBy(() -> writerAt(SECOND_AT).write(location, DATE, TargetType.SUNSET, broken))
                .isInstanceOf(NullPointerException.class);

        SlotAtmosphereEntity want = expected(1, EnumSet.allOf(Group.class), null, FIRST_AT);
        want.setAerosolOpticalDepth(dec(32));
        want.setDust(dec(22));
        want.setPm25(dec(12));
        assertThat(row).usingRecursiveComparison().isEqualTo(want);
        verify(repository).findByLocationIdAndEvaluationDateAndEventType(LOCATION_ID, DATE, TargetType.SUNSET);
        verifyNoMoreInteractions(repository);
    }

    @Test
    @DisplayName("a coastal mist result with no band throws after every earlier group, and nothing is saved")
    void coastalMistWithoutBand() {
        SlotAtmosphereEntity row = expected(1, EnumSet.allOf(Group.class), null, FIRST_AT);
        stubFind(row);
        AtmosphericData broken = data(2, EnumSet.complementOf(EnumSet.of(Group.COASTAL_MIST)));
        AtmosphericData nullBand = snapshot(broken.weather(), broken.aerosol(), broken.comfort(),
                broken.surge(), broken.inversionScore(), broken.mistScore(), broken.mistPotential(),
                broken.inversionV2(), coastal(null, 1, 1.0));

        assertThatThrownBy(() -> writerAt(SECOND_AT).write(location, DATE, TargetType.SUNSET, nullBand))
                .isInstanceOf(NullPointerException.class);

        SlotAtmosphereEntity want = expected(2, EnumSet.complementOf(EnumSet.of(Group.COASTAL_MIST)),
                null, FIRST_AT);
        want.setCoastalMistBand("LIGHT");
        want.setCoastalMistScored(true);
        want.setCoastalMistLowCloudPct(51);
        want.setCoastalMistPrecipMm(151.0);
        assertThat(row).usingRecursiveComparison().isEqualTo(want);
        verify(repository).findByLocationIdAndEvaluationDateAndEventType(LOCATION_ID, DATE, TargetType.SUNSET);
        verifyNoMoreInteractions(repository);
    }

    @Test
    @DisplayName("only write is transactional, in its own transaction, and it stays public")
    void transactionStaysOnWrite() {
        List<Method> annotated = Arrays.stream(SlotAtmosphereWriter.class.getDeclaredMethods())
                .filter(m -> m.isAnnotationPresent(Transactional.class))
                .toList();

        assertThat(annotated).extracting(Method::getName).containsExactly("write");
        assertThat(Modifier.isPublic(annotated.getFirst().getModifiers())).isTrue();
        assertThat(annotated.getFirst().getAnnotation(Transactional.class).propagation())
                .isEqualTo(Propagation.REQUIRES_NEW);
        assertThat(annotated.getFirst().getAnnotation(Transactional.class).readOnly()).isFalse();
        assertThat(annotated.getFirst().getAnnotation(Transactional.class).noRollbackFor()).isEmpty();
        assertThat(SlotAtmosphereWriter.class.isAnnotationPresent(Transactional.class)).isFalse();
    }

    private SlotAtmosphereEntity savedRow() {
        return capture(inOrder(repository));
    }

    private SlotAtmosphereEntity capture(InOrder order) {
        ArgumentCaptor<SlotAtmosphereEntity> captor = ArgumentCaptor.forClass(SlotAtmosphereEntity.class);
        order.verify(repository).save(captor.capture());
        return captor.getValue();
    }
}
