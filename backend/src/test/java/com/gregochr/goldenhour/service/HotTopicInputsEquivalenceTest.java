package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.ForecastType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SlotAtmosphereEntity;
import com.gregochr.goldenhour.entity.SnowStateEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AuroraTonightSummary;
import com.gregochr.goldenhour.model.CurrentNight;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.LunarEclipseSight;
import com.gregochr.goldenhour.model.MeteorClarity;
import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.repository.ForecastScoreRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;
import com.gregochr.goldenhour.repository.SnowStateRepository;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.util.LunarEclipseCalculator;
import com.gregochr.solarutils.LunarCalculator;
import com.gregochr.solarutils.MoonriseMoonsetCalculator;
import com.gregochr.solarutils.SolarCalculator;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.MonthDay;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Proves the per-serve {@link HotTopicInputs} changes how many queries a hot-topic pass makes and
 * nothing else. The real strategies, the real {@link HotTopicEventEnricher}, the real
 * {@link HotTopicAggregator} and the real {@link SlotSignalReader} run twice over one fixture:
 * the OLD way (each strategy's two-argument {@code detect} and the enricher's one-argument
 * {@code enrich} each load what they need, as before the change) and the NEW way (one
 * {@code HotTopicAggregator.getHotTopics} call sharing one {@code HotTopicInputs}).
 *
 * <p>Same shape as {@code BriefingTideSnapshotEquivalenceTest}: whole-list equality on the output,
 * then the statement count read from the repository mocks. The count is of repository calls, one
 * per prepared statement: {@code SlotSignalReader.read} is four of them, a roster is one.
 *
 * <p>Limits: the two tide strategies get a null briefing cache (their only exit before they would
 * read the coastal roster), so their equivalence is not exercised here; {@code
 * KingTideHotTopicStrategyTest} and {@code SpringTideHotTopicStrategyTest} cover them through the
 * same three-argument method. The roster ORDER is pinned by the Eclipse and Equinox topics, which
 * rank the enabled roster.
 */
class HotTopicInputsEquivalenceTest {

    /** Holds the solar eclipse (12 Aug), the Perseids (12 Aug) and the lunar eclipse (28 Aug). */
    private static final LocalDate AUGUST_FROM = LocalDate.of(2026, 8, 12);
    private static final LocalDate AUGUST_TO = LocalDate.of(2026, 8, 29);
    /** Holds the September equinox. */
    private static final LocalDate EQUINOX_FROM = LocalDate.of(2026, 9, 20);
    private static final LocalDate EQUINOX_TO = LocalDate.of(2026, 9, 24);

    private static final String READ_ROSTER_ENABLED = "findAllByEnabledTrueOrderByNameAsc";
    private static final String READ_ROSTER_COASTAL = "findCoastalLocations";
    private static final String READ_ROSTER_DARK_SKY = "findByBortleClassIsNotNullAndEnabledTrue";
    private static final String READ_ROSTER_BLUEBELL = "findBluebellLocations";

    /** One fixture world: the repositories and the strategies built over them. */
    private static final class World {
        final ForecastScoreRepository scores = mock(ForecastScoreRepository.class);
        final SlotAtmosphereRepository atmosphere = mock(SlotAtmosphereRepository.class);
        final LocationRepository locations = mock(LocationRepository.class);
        final SnowStateRepository snowRepository = mock(SnowStateRepository.class);
        final SnowStateReader snowReader;
        final TravelDayService travelDays = mock(TravelDayService.class);
        final SlotSignalReader reader = new SlotSignalReader(scores, atmosphere);
        final HotTopicSimulationService simulation = new HotTopicSimulationService();
        final HotTopicEventEnricher enricher;
        final HotTopicAggregator aggregator;
        final List<HotTopicStrategy> strategies;

        World(LocalDate from, LocalDate to) {
            LocationEntity coast = location("Bamburgh", 55.6, -1.7, "Northumberland", 1L);
            LocationEntity fell = location("Great Gable", 54.5, -3.2, "Lake District", 2L);
            LocationEntity wood = location("Hardcastle Crags", 53.7, -2.0, "Pennines", 3L);
            when(locations.findCoastalLocations()).thenReturn(List.of(coast));
            when(locations.findAllByEnabledTrueOrderByNameAsc()).thenReturn(List.of(coast, fell, wood));
            when(locations.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(fell));
            when(locations.findBluebellLocations()).thenReturn(List.of(wood));

            for (ForecastType type : List.of(ForecastType.INVERSION, ForecastType.BLUEBELL, ForecastType.MIST)) {
                when(scores.findComponentsByType(type.getId(), from, to)).thenReturn(List.of());
            }
            List<SlotAtmosphereEntity> rows = new ArrayList<>();
            for (LocalDate day = from; !day.isAfter(to); day = day.plusDays(1)) {
                rows.add(slot(fell, day, TargetType.SUNRISE, a -> {
                    a.setInversionScore(9.0);
                    a.setInversionScored(true);
                    a.setAerosolOpticalDepth(new BigDecimal("0.9"));
                    a.setDust(new BigDecimal("150"));
                    a.setSnowDepthMetres(0.2);
                    a.setFreezingLevelMetres(300.0);
                }));
                rows.add(slot(coast, day, TargetType.SUNSET, a -> a.setSurgeRiskLevel("HIGH")));
            }
            when(atmosphere.findInDateRange(from, to)).thenReturn(rows);

            Clock clock = Clock.fixed(Instant.parse("2026-08-10T05:00:00Z"), ZoneOffset.UTC);
            // Great Gable: its own snow lying, a clear sunrise, and Scafell Pike white about 5 km away.
            List<SnowStateEntity> snow = new ArrayList<>();
            for (LocalDate day = from; !day.isAfter(to); day = day.plusDays(1)) {
                snow.add(snowRow(SnowStateEntity.locationKey(2L), day, 12.0, 30));
                snow.add(snowRow("summit:scafell-pike", day, 40.0, null));
            }
            when(snowRepository.findByEvaluationDateBetween(from, to)).thenReturn(snow);
            snowReader = new SnowStateReader(snowRepository, clock);
            SolarService solar = new SolarService();
            SolarEventFreshness freshness = new SolarEventFreshness(solar, clock);

            StormSurgeFactsBuilder surgeFacts = mock(StormSurgeFactsBuilder.class);
            // any(): attach is a passthrough; its arguments are irrelevant to the query bounds under test.
            when(surgeFacts.attach(any(), any())).thenAnswer(inv -> inv.getArgument(0));

            AuroraStateCache auroraState = mock(AuroraStateCache.class);
            when(auroraState.getCurrentLevel()).thenReturn(AlertLevel.MODERATE);
            when(auroraState.getLastTriggerKp()).thenReturn(5.2);
            BriefingAuroraSummaryBuilder auroraSummary = mock(BriefingAuroraSummaryBuilder.class);
            when(auroraSummary.buildAuroraTonightCached()).thenReturn(new AuroraTonightSummary(
                    AlertLevel.MODERATE, 5.2, 8, 30, List.of(), null, null, null, null, null, null, null));
            AuroraForecastRunService auroraRun = mock(AuroraForecastRunService.class);
            when(auroraRun.currentNight()).thenReturn(new CurrentNight(AUGUST_FROM,
                    AUGUST_FROM.plusDays(1).atTime(4, 30).toInstant(ZoneOffset.UTC)));
            BriefingService briefing = mock(BriefingService.class);
            LunarPhaseService lunar = mock(LunarPhaseService.class);
            // any(): the moon is stubbed constant on every date; no query bound depends on it.
            when(lunar.isFullMoon(any())).thenReturn(false);
            LunarEclipseCalculator lunarCalculator = mock(LunarEclipseCalculator.class);
            // any(): the sight is a constant for every eclipse and place; no query bound depends on it.
            when(lunarCalculator.sight(any(), Mockito.anyDouble(), Mockito.anyDouble()))
                    .thenReturn(new LunarEclipseSight(40, 200, "SSW", null, null, false, false,
                            LocalDateTime.of(2026, 8, 28, 3, 33), LocalDateTime.of(2026, 8, 28, 4, 40), true));
            MeteorClarityService meteorClarity = mock(MeteorClarityService.class);
            when(meteorClarity.getCached()).thenReturn(MeteorClarity.EMPTY);

            strategies = List.of(
                    new BluebellHotTopicStrategy(reader,
                            new SeasonalWindow(MonthDay.of(1, 1), MonthDay.of(12, 31), "test"), freshness),
                    new StormSurgeHotTopicStrategy(reader, surgeFacts),
                    new MistHotTopicStrategy(reader, freshness),
                    new FrostMistHotTopicStrategy(reader, freshness),
                    new SeaMistHotTopicStrategy(reader, freshness, clock),
                    new DustHotTopicStrategy(reader, freshness, new DustFactsBuilder(solar)),
                    new InversionHotTopicStrategy(reader, freshness),
                    new SnowFreshHotTopicStrategy(reader, locations, snowReader, freshness, clock),
                    new SnowTopsHotTopicStrategy(locations, snowReader),
                    new SupermoonHotTopicStrategy(lunar, locations, mock(LunarCalculator.class),
                            mock(MoonriseMoonsetCalculator.class), solar),
                    new SpringTideHotTopicStrategy(briefing, locations, freshness,
                            mock(CoastalTideFactsBuilder.class), mock(TideRunBuilder.class),
                            mock(TideRunExtent.class), lunar),
                    new KingTideHotTopicStrategy(briefing, locations, freshness,
                            mock(CoastalTideFactsBuilder.class), mock(TideRunBuilder.class),
                            mock(TideRunExtent.class), lunar),
                    new EclipseHotTopicStrategy(locations, solar, freshness),
                    new LunarEclipseHotTopicStrategy(locations, solar, freshness,
                            lunarCalculator),
                    new EquinoxHotTopicStrategy(solar, locations, freshness),
                    new AuroraHotTopicStrategy(auroraState, mock(NoaaSwpcClient.class), locations,
                            auroraSummary, auroraRun),
                    new MeteorHotTopicStrategy(
                            new MeteorMoonGate(new LunarCalculator(), new SolarCalculator(),
                                    new MoonriseMoonsetCalculator()),
                            locations, meteorClarity, MeteorPeakCalendars.empty()));
            enricher = new HotTopicEventEnricher(solar, locations, freshness);
            aggregator = new HotTopicAggregator(strategies, simulation, travelDays, enricher,
                    new HotTopicGlanceDecorator(), reader, locations, snowReader);
        }

        /** The aggregator as it was before the change: every strategy and the enricher load alone. */
        List<HotTopic> oldWayLive(LocalDate from, LocalDate to) {
            List<HotTopic> topics = new ArrayList<>();
            for (HotTopicStrategy s : strategies) {
                topics.addAll(s.detect(from, to));
            }
            List<HotTopic> sorted = topics.stream().sorted().toList();
            return new HotTopicGlanceDecorator().decorate(enricher.enrich(sorted).stream()
                    .filter(t -> oldActionable(t, from))
                    .toList());
        }

        List<HotTopic> oldWaySimulated(LocalDate from, LocalDate to) {
            return new HotTopicGlanceDecorator().decorate(
                    enricher.enrich(simulation.getSimulatedTopics(from, to)));
        }

        private boolean oldActionable(HotTopic topic, LocalDate from) {
            List<LocalDate> covered = topic.coveredDates();
            if (covered.isEmpty()) {
                return true;
            }
            List<LocalDate> ahead = covered.stream().filter(d -> !d.isBefore(from)).toList();
            return (ahead.isEmpty() ? covered : ahead).stream().anyMatch(d -> !travelDays.isTravelDay(d));
        }

        int calls(Object mock, String method) {
            return (int) Mockito.mockingDetails(mock).getInvocations().stream()
                    .filter(i -> i.getMethod().getName().equals(method))
                    .count();
        }

        /** Prepared statements issued by SlotSignalReader reads: three score queries and one readings. */
        int slotStatements() {
            return calls(scores, "findComponentsByType") + calls(atmosphere, "findInDateRange");
        }

        /** Each of the four slot queries ran exactly once, with this exact id (where typed) and range. */
        void verifySlotReadsOnce(LocalDate from, LocalDate to) {
            for (ForecastType type : List.of(ForecastType.INVERSION, ForecastType.BLUEBELL, ForecastType.MIST)) {
                Mockito.verify(scores, Mockito.times(1)).findComponentsByType(type.getId(), from, to);
            }
            Mockito.verify(atmosphere, Mockito.times(1)).findInDateRange(from, to);
            Mockito.verifyNoMoreInteractions(scores, atmosphere);
        }

        int rosterStatements() {
            return calls(locations, READ_ROSTER_ENABLED) + calls(locations, READ_ROSTER_COASTAL)
                    + calls(locations, READ_ROSTER_DARK_SKY) + calls(locations, READ_ROSTER_BLUEBELL);
        }
    }

    private static SnowStateEntity snowRow(String key, LocalDate day, double snowWaterMm, Integer lowCloudPct) {
        return SnowStateEntity.builder().pointKey(key).evaluationDate(day).eventType(TargetType.SUNRISE)
                .snowWaterMm(snowWaterMm).snowWaterNowMm(snowWaterMm).snowfall24hCm(0.0).lowCloudPct(lowCloudPct)
                .computedAt(LocalDateTime.of(2026, 8, 10, 4, 0)).build();
    }

    private static LocationEntity location(String name, double lat, double lon, String region, long id) {
        LocationEntity entity = new LocationEntity();
        entity.setId(id);
        entity.setName(name);
        entity.setLat(lat);
        entity.setLon(lon);
        entity.setEnabled(true);
        RegionEntity regionEntity = new RegionEntity();
        regionEntity.setName(region);
        entity.setRegion(regionEntity);
        return entity;
    }

    private static SlotAtmosphereEntity slot(LocationEntity location, LocalDate date, TargetType event,
            java.util.function.Consumer<SlotAtmosphereEntity> fill) {
        SlotAtmosphereEntity a = new SlotAtmosphereEntity();
        a.setLocation(location);
        a.setEvaluationDate(date);
        a.setEventType(event);
        a.setEvaluatedAt(Instant.parse("2026-08-10T04:00:00Z"));
        fill.accept(a);
        return a;
    }

    @Test
    @DisplayName("august window — live branch output is identical, and slot signals are read once, not seven times")
    void augustWindow_liveBranch_identicalAndReadOnce() {
        World oldWorld = new World(AUGUST_FROM, AUGUST_TO);
        List<HotTopic> before = oldWorld.oldWayLive(AUGUST_FROM, AUGUST_TO);
        World newWorld = new World(AUGUST_FROM, AUGUST_TO);
        List<HotTopic> after = newWorld.aggregator.getHotTopics(AUGUST_FROM, AUGUST_TO);

        System.out.printf("hot-topic statements AUGUST: slot before=%d after=%d, roster before=%d after=%d%n",
                oldWorld.slotStatements(), newWorld.slotStatements(),
                oldWorld.rosterStatements(), newWorld.rosterStatements());

        assertThat(after).isNotEmpty().isEqualTo(before);
        assertThat(after).extracting(HotTopic::type)
                .contains("ECLIPSE", "AURORA", "INVERSION", "DUST", "STORM_SURGE", "SNOW_FRESH", "SNOW_TOPS");
        assertThat(newWorld.calls(newWorld.snowRepository, "findByEvaluationDateBetween")).isEqualTo(1);
        assertThat(oldWorld.slotStatements()).isGreaterThan(newWorld.slotStatements());
        assertThat(newWorld.slotStatements()).isEqualTo(4);
        newWorld.verifySlotReadsOnce(AUGUST_FROM, AUGUST_TO);
        assertThat(newWorld.calls(newWorld.locations, READ_ROSTER_ENABLED)).isEqualTo(1);
        assertThat(newWorld.calls(newWorld.locations, READ_ROSTER_COASTAL)).isLessThanOrEqualTo(1);
        assertThat(newWorld.calls(newWorld.locations, READ_ROSTER_DARK_SKY)).isEqualTo(1);
        assertThat(newWorld.calls(newWorld.locations, READ_ROSTER_BLUEBELL)).isEqualTo(1);
        assertThat(newWorld.rosterStatements()).isLessThan(oldWorld.rosterStatements());
    }

    @Test
    @DisplayName("equinox window — live branch output is identical (the enabled roster's order is pinned)")
    void equinoxWindow_liveBranch_identical() {
        World oldWorld = new World(EQUINOX_FROM, EQUINOX_TO);
        List<HotTopic> before = oldWorld.oldWayLive(EQUINOX_FROM, EQUINOX_TO);
        World newWorld = new World(EQUINOX_FROM, EQUINOX_TO);
        List<HotTopic> after = newWorld.aggregator.getHotTopics(EQUINOX_FROM, EQUINOX_TO);

        System.out.printf("hot-topic statements EQUINOX: slot before=%d after=%d, roster before=%d after=%d%n",
                oldWorld.slotStatements(), newWorld.slotStatements(),
                oldWorld.rosterStatements(), newWorld.rosterStatements());

        assertThat(after).isNotEmpty().isEqualTo(before);
        assertThat(after).extracting(HotTopic::type).contains("EQUINOX");
        assertThat(newWorld.slotStatements()).isEqualTo(4);
        newWorld.verifySlotReadsOnce(EQUINOX_FROM, EQUINOX_TO);
        assertThat(newWorld.rosterStatements()).isLessThanOrEqualTo(4);
    }

    @Test
    @DisplayName("simulation branch — output is identical and the enricher's four rosters are read once each")
    void simulationBranch_identicalAndRostersReadOnce() {
        World oldWorld = new World(AUGUST_FROM, AUGUST_TO);
        oldWorld.simulation.setEnabled(true);
        oldWorld.simulation.setTypeActive("SUPERMOON", true);
        oldWorld.simulation.setTypeActive("INVERSION", true);
        List<HotTopic> before = oldWorld.oldWaySimulated(AUGUST_FROM, AUGUST_TO);

        World newWorld = new World(AUGUST_FROM, AUGUST_TO);
        newWorld.simulation.setEnabled(true);
        newWorld.simulation.setTypeActive("SUPERMOON", true);
        newWorld.simulation.setTypeActive("INVERSION", true);
        List<HotTopic> after = newWorld.aggregator.getHotTopics(AUGUST_FROM, AUGUST_TO);

        assertThat(after).isNotEmpty().isEqualTo(before);
        assertThat(newWorld.slotStatements()).isZero();
        assertThat(newWorld.rosterStatements()).isEqualTo(4);
        assertThat(newWorld.calls(newWorld.locations, READ_ROSTER_ENABLED)).isEqualTo(1);
    }

    @Test
    @DisplayName("travel days — the filter asks the travel-day service once per distinct date")
    void travelFilter_asksOncePerDate() {
        World world = new World(AUGUST_FROM, AUGUST_TO);
        world.aggregator.getHotTopics(AUGUST_FROM, AUGUST_TO);

        Map<Object, Long> perDate = new java.util.HashMap<>();
        Mockito.mockingDetails(world.travelDays).getInvocations().stream()
                .filter(i -> i.getMethod().getName().equals("isTravelDay"))
                .forEach(i -> perDate.merge(i.getArgument(0), 1L, Long::sum));

        assertThat(perDate).isNotEmpty();
        assertThat(Set.copyOf(perDate.values())).containsExactly(1L);
    }
}
