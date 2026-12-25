package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.MarineWaveEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.HotTopicFact;
import com.gregochr.goldenhour.model.SlotSignals;
import com.gregochr.goldenhour.model.SurgeCurve;
import com.gregochr.goldenhour.model.SurgeRunDay;
import com.gregochr.goldenhour.repository.MarineWaveRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * The whole fact line of {@link StormSurgeFactsBuilder} with waves, surge and wind each missing in turn, on
 * both the chips-only path and the chart path: which facts, in what order, and which lead.
 */
class StormSurgeFactsBuilderFactsTest {

    private static final LocalDate DATE = LocalDate.of(2026, 6, 17);

    private final MarineWaveRepository waves = mock(MarineWaveRepository.class);
    private final SurgeCurveService curveService = mock(SurgeCurveService.class);
    private final SurgeRunDayBuilder dayBuilder = mock(SurgeRunDayBuilder.class);
    private final StormSurgeFactsBuilder builder = new StormSurgeFactsBuilder(waves, curveService, dayBuilder);
    private final LocationEntity location = new LocationEntity();

    @BeforeEach
    void setUp() {
        location.setId(1L);
        location.setName("Coast-1");
        when(curveService.getCached()).thenReturn(SurgeCurve.EMPTY);
    }

    /**
     * Each row: whether waves, surge and wind are present, whether a chart is attached, then the expected
     * facts as {@code key:emphasis:optional} joined by spaces.
     */
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "true|true|true|false|waves:true:false surge:false:false wind:true:true",
        "false|true|true|false|surge:true:false wind:true:true",
        "true|false|true|false|waves:true:false wind:true:true",
        "true|true|false|false|waves:true:false surge:false:false",
        "false|false|true|false|wind:true:true",
        "false|true|false|false|surge:true:false",
        "true|false|false|false|waves:true:false",
        "true|true|true|true|waves:true:false wind:true:true",
        "false|true|true|true|wind:true:false",
        "true|false|true|true|waves:true:false wind:true:true",
        "true|true|false|true|waves:true:false",
        "false|false|true|true|wind:true:false",
    })
    @DisplayName("each input missing in turn")
    void factLine(boolean haveWaves, boolean haveSurge, boolean haveWind, boolean chart, String expected) {
        SurgeRunDay run = new SurgeRunDay("Coast-1", List.of(0.6), List.of(), "+0.6 m", "14:00", null, "05:00",
                "21:00", "verdict", false, "note", "phrase");
        when(dayBuilder.build(location, DATE, SurgeCurve.EMPTY)).thenReturn(chart ? run : null);
        MarineWaveEntity wave = new MarineWaveEntity();
        wave.setSignificantWaveHeightMetres(haveWaves ? 2.4 : null);
        when(waves.findByLocation_IdAndEvaluationDateAndEventType(1L, DATE, TargetType.SUNSET))
                .thenReturn(Optional.of(wave));
        SlotSignals.Readings readings = new SlotSignals.Readings(null, null, null, "HIGH", null, null, null,
                haveSurge ? 0.6 : null, haveWind ? 10.0 : null, 90.0, null, null, false);
        HotTopic topic = new HotTopic("STORM_SURGE", "Storm surge", "High surge risk", DATE, 1, null, List.of(),
                "desc", null);

        HotTopic result = builder.attach(topic,
                List.of(new SlotSignals(location, DATE, TargetType.SUNSET, SlotSignals.Scores.EMPTY, readings)));

        assertThat(result.facts())
                .extracting(f -> f.key() + ":" + f.emphasis() + ":" + f.optional())
                .containsExactly(expected.split(" "));
        assertThat(result.surgeRun()).isSameAs(chart ? run : null);
        assertThat(result.note()).isEqualTo("shoot long from safe high ground");
        assertThat(result.facts()).extracting(HotTopicFact::value).allSatisfy(v ->
                assertThat(v).isIn("2.4 m · moderate", "0.6 m above normal at high water", "E 22 mph"));
    }

    @Test
    @DisplayName("a chart with no facts is still attached, and the topic gets no note")
    void chartWithoutFacts() {
        SurgeRunDay run = new SurgeRunDay("Coast-1", List.of(0.6), List.of(), "+0.6 m", "14:00", null, "05:00",
                "21:00", "verdict", false, "note", "phrase");
        when(dayBuilder.build(location, DATE, SurgeCurve.EMPTY)).thenReturn(run);
        when(waves.findByLocation_IdAndEvaluationDateAndEventType(1L, DATE, TargetType.SUNSET))
                .thenReturn(Optional.empty());
        SlotSignals.Readings readings = new SlotSignals.Readings(null, null, null, "HIGH", null, null, null,
                null, null, null, null, null, false);
        HotTopic topic = new HotTopic("STORM_SURGE", "Storm surge", "High surge risk", DATE, 1, null,
                List.of(), "desc", null);
        when(curveService.getCached()).thenReturn(new SurgeCurve(Map.of()));
        when(dayBuilder.build(location, DATE, new SurgeCurve(Map.of()))).thenReturn(run);

        HotTopic result = builder.attach(topic,
                List.of(new SlotSignals(location, DATE, TargetType.SUNSET, SlotSignals.Scores.EMPTY, readings)));

        assertThat(result.surgeRun()).isSameAs(run);
        assertThat(result.facts()).isNull();
        assertThat(result.note()).isNull();
    }
}
