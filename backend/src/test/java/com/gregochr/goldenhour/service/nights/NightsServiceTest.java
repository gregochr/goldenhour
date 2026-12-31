package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AstroConditionsEntity;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.AuroraNightsResponse;
import com.gregochr.goldenhour.model.CurrentNight;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.DriveStatus;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.NightAurora;
import com.gregochr.goldenhour.model.NightBest;
import com.gregochr.goldenhour.model.NightEvent;
import com.gregochr.goldenhour.model.NightSummary;
import com.gregochr.goldenhour.model.NightTier;
import com.gregochr.goldenhour.model.NightsResponse;
import com.gregochr.goldenhour.model.ReachEntry;
import com.gregochr.goldenhour.model.SubRegionLocationRow;
import com.gregochr.goldenhour.repository.AstroConditionsRepository;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.AstroConditionsService;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.HotTopicSimulationService;
import com.gregochr.goldenhour.service.LitePickShaper;
import com.gregochr.goldenhour.service.MeteorHotTopicStrategy;
import com.gregochr.goldenhour.service.NlcHotTopicStrategy;
import com.gregochr.goldenhour.service.PickScope;
import com.gregochr.goldenhour.service.ReachService;
import com.gregochr.goldenhour.service.RegionDriveDurationService;
import com.gregochr.goldenhour.service.RegionService;
import com.gregochr.goldenhour.service.TravelDayService;
import com.gregochr.goldenhour.service.aurora.AuroraForecastResultWriter;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.aurora.AuroraNightsService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.aurora.ClaudeAuroraInterpreter;
import com.gregochr.goldenhour.service.aurora.TestNightWindows;
import com.gregochr.goldenhour.service.aurora.WeatherTriageService;
import com.gregochr.solarutils.SolarCalculator;
import org.springframework.context.ApplicationEventPublisher;
import com.gregochr.solarutils.MoonriseMoonsetCalculator;
import com.gregochr.solarutils.LunarCalculator;
import com.gregochr.goldenhour.service.MeteorPeakCalendar;
import com.gregochr.goldenhour.service.MeteorMoonGate;
import com.gregochr.goldenhour.service.MeteorClarityService;
import com.gregochr.goldenhour.repository.MeteorShowerPeakRepository;
import com.gregochr.goldenhour.model.MeteorClarity;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

import static com.gregochr.goldenhour.service.nights.NightFixtures.place;
import static com.gregochr.goldenhour.service.nights.NightFixtures.region;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * {@code GET /api/nights}'s rules, over the real current-night rule, nights service, state machine, event namer
 * and meteor strategy. Only repositories and the collaborators that call out are mocked.
 */
class NightsServiceTest {

    private static final LocalDate TODAY = LocalDate.of(2027, 3, 10);
    private static final Authentication PRO = auth("ROLE_PRO_USER");
    private static final Authentication LITE = auth("ROLE_LITE_USER");

    private final RegionEntity dales = region(1, "Dales");
    private final RegionEntity coast = region(2, "Coast");

    private final LocationRepository locations = mock(LocationRepository.class);
    private final AstroConditionsRepository astro = mock(AstroConditionsRepository.class);
    private final AuroraForecastResultRepository aurora = mock(AuroraForecastResultRepository.class);
    private final BriefingService briefing = mock(BriefingService.class);
    private final HotTopicSimulationService simulation = mock(HotTopicSimulationService.class);
    private final TravelDayService travel = mock(TravelDayService.class);
    private final NlcHotTopicStrategy nlc = mock(NlcHotTopicStrategy.class);
    private final MeteorHotTopicStrategy meteor = mock(MeteorHotTopicStrategy.class);
    private final LitePickShaper shaper = mock(LitePickShaper.class);
    private final ReachService reach = mock(ReachService.class);
    private final RegionService regions = mock(RegionService.class);
    private final RegionDriveDurationService matrix = mock(RegionDriveDurationService.class);
    private final AstroConditionsService astroService = mock(AstroConditionsService.class);

    private final AuroraStateCache state = new AuroraStateCache();
    private final List<LocationEntity> roster = new ArrayList<>();
    private final Map<LocalDate, List<AuroraForecastResultEntity>> auroraRows = new HashMap<>();
    private final List<HotTopic> served = new ArrayList<>();

    private Instant now = TODAY.atTime(12, 0).toInstant(ZoneOffset.UTC);
    private MeteorHotTopicStrategy meteorStrategy = meteor;

    /** The real shower table and moon gate, so the running night is detected as production would. */
    private MeteorHotTopicStrategy realMeteorStrategy() {
        MeteorClarityService clarity = mock(MeteorClarityService.class);
        when(clarity.getCached()).thenReturn(MeteorClarity.EMPTY);
        MeteorMoonGate gate = new MeteorMoonGate(new LunarCalculator(), new SolarCalculator(),
                new MoonriseMoonsetCalculator());
        return new MeteorHotTopicStrategy(gate, locations, clarity, new MeteorPeakCalendar(
                mock(MeteorShowerPeakRepository.class), mock(ApplicationEventPublisher.class)));
    }

    private static Authentication auth(String role) {
        TestingAuthenticationToken token = new TestingAuthenticationToken("reader", "x", role);
        token.setAuthenticated(true);
        return token;
    }

    @BeforeEach
    void setUp() {
        when(shaper.scopeFor(PRO)).thenReturn(PickScope.unrestricted());
        when(shaper.scopeFor(LITE)).thenReturn(PickScope.unrestricted());
        when(reach.getReach(PRO)).thenReturn(List.of());
    }

    private NightsService service() {
        Clock clock = Clock.fixed(now, ZoneOffset.UTC);
        SolarCalculator solar = new SolarCalculator();
        AuroraProperties properties = new AuroraProperties();
        AuroraForecastRunService run = new AuroraForecastRunService(mock(NoaaSwpcClient.class),
                mock(WeatherTriageService.class), mock(ClaudeAuroraInterpreter.class), locations, aurora,
                properties, TestNightWindows.over(solar), state, mock(AuroraForecastResultWriter.class), clock);
        when(locations.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(roster);
        when(aurora.findForecastDatesWithMinStarsExcludingSimulated(3)).thenReturn(auroraRows.entrySet().stream()
                .filter(e -> e.getValue().stream().anyMatch(r -> r.getStars() >= 3))
                .map(Map.Entry::getKey).sorted().toList());
        auroraRows.forEach((date, rows) -> when(aurora.findByForecastDateAndSimulatedFalseFetchingLocation(date))
                .thenReturn(rows));
        DailyBriefingResponse response = mock(DailyBriefingResponse.class);
        when(response.hotTopics()).thenReturn(served);
        when(briefing.getCachedBriefingForApi()).thenReturn(response);
        NightEventNamer namer = new NightEventNamer(briefing, simulation, meteorStrategy, nlc, travel);
        return new NightsService(locations, astro, astroService, shaper,
                new NightHorizon(run, new AuroraNightsService(run, state), clock),
                new NightReachResolver(reach, regions, matrix),
                new NightAuroraReader(aurora, state, properties, TestNightWindows.over(solar)), namer);
    }

    private LocationEntity add(long id, String name, RegionEntity region, Double sqm, Integer bortle) {
        LocationEntity place = place(id, name, region, sqm, bortle);
        roster.add(place);
        return place;
    }

    private void astroRows(LocalDate date, Map<LocationEntity, Integer> stars) {
        when(astro.findByForecastDateFetchingLocation(date)).thenReturn(stars.entrySet().stream()
                .map(e -> AstroConditionsEntity.builder().location(e.getKey()).forecastDate(date)
                        .stars(e.getValue()).runTimestamp(Instant.parse("2027-03-09T15:00:00Z")).build())
                .toList());
    }

    private void auroraRow(LocalDate date, LocationEntity place, int stars, boolean triaged, Instant runAt) {
        auroraRows.computeIfAbsent(date, d -> new ArrayList<>()).add(AuroraForecastResultEntity.builder()
                .location(place).forecastDate(date).stars(stars).triaged(triaged).runTimestamp(runAt)
                .alertLevel("MODERATE").build());
    }

    private static HotTopic topic(String type, LocalDate date) {
        return new HotTopic(type, type, "detail", date, 1, null, List.of(), null, null);
    }

    private static NightSummary night(NightsResponse response, LocalDate date) {
        return response.nights().stream().filter(n -> n.date().equals(date)).findFirst().orElseThrow();
    }

    private void liveAlert(AuroraForecastScore... scores) {
        state.evaluate(AlertLevel.MODERATE);
        state.updateScores(List.of(scores));
    }

    private static AuroraForecastScore live(LocationEntity place, int stars, String summary) {
        return new AuroraForecastScore(place, stars, AlertLevel.MODERATE, 0, summary, "");
    }

    @Test
    @DisplayName("four nights from UK today, each not scored, with the current night's end")
    void nights_emptyStores_fourUnscored() {
        NightsResponse response = service().nights(PRO, null);

        assertThat(response.nights()).extracting(NightSummary::date)
                .containsExactly(TODAY, TODAY.plusDays(1), TODAY.plusDays(2), TODAY.plusDays(3));
        assertThat(response.currentNightEndsAt()).isAfter(now);
        NightSummary first = response.nights().get(0);
        assertThat(first.darkSky().scored()).isFalse();
        assertThat(first.darkSky().verdict()).isNull();
        assertThat(first.darkSky().best()).isNull();
        assertThat(first.darkSky().byTier()).isEmpty();
        assertThat(first.darkSky().order()).isEmpty();
        assertThat(first.aurora()).isNull();
        assertThat(first.nightEvent()).isNull();
        assertThat(first.nightStart()).isNull();
        assertThat(first.nightEnd()).isNull();
    }

    @Test
    @DisplayName("02:00 on 4 Jan 2027 is still the Quadrantids night: it leads the list, detected directly")
    void runningNight_beforeDawn_quadrantids() {
        now = Instant.parse("2027-01-04T02:00:00Z");
        LocalDate running = LocalDate.of(2027, 1, 3);
        meteorStrategy = realMeteorStrategy();

        NightsResponse response = service().nights(PRO, null);

        assertThat(response.nights()).extracting(NightSummary::date).containsExactly(running,
                LocalDate.of(2027, 1, 4), LocalDate.of(2027, 1, 5), LocalDate.of(2027, 1, 6),
                LocalDate.of(2027, 1, 7));
        assertThat(response.nights().get(0).nightEvent())
                .isEqualTo(new NightEvent(NightEvent.Kind.METEOR, "Meteors", null));
        assertThat(response.currentNightEndsAt()).isAfter(now).isBefore(Instant.parse("2027-01-04T12:00:00Z"));
    }

    @Test
    @DisplayName("a detected night is dropped when the reader is away for what is left of it")
    void runningNight_travelDay_noEvent() {
        now = Instant.parse("2027-01-04T02:00:00Z");
        meteorStrategy = realMeteorStrategy();
        when(travel.isTravelDay(LocalDate.of(2027, 1, 4))).thenReturn(true);

        assertThat(service().nights(PRO, null).nights().get(0).nightEvent()).isNull();
    }

    @Test
    @DisplayName("priority: aurora, then meteors, then noctilucent cloud; topicId only from a served topic")
    void event_priority() {
        LocationEntity a = add(1, "A", dales, 21.0, 3);
        auroraRow(TODAY, a, 4, false, now);
        served.add(topic("METEOR", TODAY));
        served.add(topic("NLC", TODAY));
        served.add(topic("NLC", TODAY.plusDays(1)));
        served.add(topic("METEOR", TODAY.plusDays(2)));
        served.add(topic("NLC", TODAY.plusDays(2)));
        served.add(topic("AURORA", TODAY.plusDays(3)));

        NightsResponse response = service().nights(PRO, null);

        assertThat(night(response, TODAY).nightEvent())
                .isEqualTo(new NightEvent(NightEvent.Kind.AURORA, "Aurora", null));
        assertThat(night(response, TODAY.plusDays(1)).nightEvent())
                .isEqualTo(new NightEvent(NightEvent.Kind.NLC, "Noctilucent cloud",
                        "NLC:" + TODAY.plusDays(1)));
        assertThat(night(response, TODAY.plusDays(2)).nightEvent())
                .isEqualTo(new NightEvent(NightEvent.Kind.METEOR, "Meteors", "METEOR:" + TODAY.plusDays(2)));
        // A served AURORA topic (forecast Kp alone) never creates the event.
        assertThat(night(response, TODAY.plusDays(3)).nightEvent()).isNull();
    }

    @Test
    @DisplayName("a served AURORA topic supplies the topicId of an offered aurora night")
    void event_auroraTopicId() {
        LocationEntity a = add(1, "A", dales, 21.0, 3);
        auroraRow(TODAY, a, 4, false, now);
        served.add(topic("AURORA", TODAY));

        assertThat(night(service().nights(PRO, null), TODAY).nightEvent().topicId())
                .isEqualTo("AURORA:" + TODAY);
    }

    @Test
    @DisplayName("simulations never count: simulated topics are ignored and real detection stands in")
    void simulatedTopics_neverCount() {
        when(simulation.isEnabled()).thenReturn(true);
        served.add(topic("METEOR", TODAY));
        served.add(topic("NLC", TODAY.plusDays(1)));
        when(nlc.detect(TODAY, TODAY.plusDays(3))).thenReturn(List.of(topic("NLC", TODAY.plusDays(2))));

        NightsResponse response = service().nights(PRO, null);

        assertThat(night(response, TODAY).nightEvent()).isNull();
        assertThat(night(response, TODAY.plusDays(1)).nightEvent()).isNull();
        assertThat(night(response, TODAY.plusDays(2)).nightEvent())
                .isEqualTo(new NightEvent(NightEvent.Kind.NLC, "Noctilucent cloud", null));
    }

    @Test
    @DisplayName("a simulated aurora alert is no aurora night")
    void simulatedAlert_neverCounts() {
        add(1, "A", dales, 21.0, 3);
        state.activateSimulation(AlertLevel.STRONG, new AuroraStateCache.SimulatedNoaaData(8, 80, -15, "G4"));

        NightSummary night = night(service().nights(PRO, null), TODAY);

        assertThat(night.aurora()).isNull();
        assertThat(night.nightEvent()).isNull();
    }

    @Test
    @DisplayName("a live alert with no rows yet is an unscored aurora block, not null")
    void liveAlertNoRows_unscored() {
        state.evaluate(AlertLevel.MODERATE);

        NightSummary night = night(service().nights(PRO, null), TODAY);

        assertThat(night.aurora()).isEqualTo(new NightAurora(false, false, null, null, Map.of(), List.of()));
        assertThat(night.nightEvent().kind()).isEqualTo(NightEvent.Kind.AURORA);
    }

    @Test
    @DisplayName("stored stars first, live only where nothing is stored; a live overcast template is triaged")
    void currentNight_storedFirstThenLive() {
        LocationEntity a = add(1, "A", dales, 21.0, 3);
        LocationEntity b = add(2, "B", dales, 22.0, 3);
        LocationEntity c = add(3, "C", dales, 20.0, 3);
        auroraRow(TODAY, a, 3, false, now);
        liveAlert(live(a, 5, "live"), live(b, 4, "live"),
                live(c, 1, AuroraForecastScore.OVERCAST_SUMMARY));

        NightAurora aurora = night(service().nights(PRO, null), TODAY).aurora();

        assertThat(aurora.scored()).isTrue();
        assertThat(aurora.order()).containsExactly(2L, 1L, 3L);
        assertThat(aurora.best()).isEqualTo(new NightBest(2L, "B", 4));
        assertThat(aurora.cloudAssumed()).isFalse();
    }

    @Test
    @DisplayName("triaged stored rows are examined, stay in the order as 1, and alone stand the night down")
    void auroraTriaged_standDown() {
        LocationEntity a = add(1, "A", dales, 21.0, 3);
        LocationEntity b = add(2, "B", dales, 22.0, 3);
        auroraRow(TODAY, a, 1, true, now);
        auroraRow(TODAY, b, 1, true, now);
        liveAlert();

        NightAurora aurora = night(service().nights(PRO, null), TODAY).aurora();

        assertThat(aurora.verdict()).isEqualTo(DisplayVerdict.STAND_DOWN);
        assertThat(aurora.order()).containsExactly(2L, 1L);
        assertThat(aurora.best().rating()).isEqualTo(1);
    }

    @Test
    @DisplayName("an aurora verdict is over the places a run would score: a Bortle 8 town does not dilute it")
    void auroraRoster_bortleThreshold() {
        for (long id = 1; id <= 5; id++) {
            auroraRow(TODAY, add(id, "P" + id, dales, 21.0, 3), 5, false, now);
        }
        for (long id = 6; id <= 16; id++) {
            add(id, "Town" + id, dales, 18.0, 8);
        }

        assertThat(night(service().nights(PRO, null), TODAY).aurora().verdict())
                .isEqualTo(DisplayVerdict.WORTH_IT);
    }

    @Test
    @DisplayName("cloudAssumed: a run made before the night became current, against the previous night's dawn")
    void cloudAssumed_runBeforeDawn() {
        LocalDate tomorrow = TODAY.plusDays(1);
        LocationEntity a = add(1, "A", dales, 21.0, 3);
        auroraRow(TODAY, a, 4, false, TODAY.minusDays(1).atTime(15, 0).toInstant(ZoneOffset.UTC));
        auroraRow(tomorrow, a, 4, false, now);
        NightsResponse response = service().nights(PRO, null);

        // Run yesterday afternoon, before this morning's dawn.
        assertThat(night(response, TODAY).aurora().cloudAssumed()).isTrue();
        // Run today, after this morning's dawn but before tomorrow's.
        assertThat(night(response, tomorrow).aurora().cloudAssumed()).isTrue();
    }

    @Test
    @DisplayName("cloudAssumed is false for a run made after the night became current")
    void cloudAssumed_runAfterDawn() {
        LocationEntity a = add(1, "A", dales, 21.0, 3);
        auroraRow(TODAY, a, 4, false, now.minusSeconds(60));

        assertThat(night(service().nights(PRO, null), TODAY).aurora().cloudAssumed()).isFalse();
    }

    @Test
    @DisplayName("cloudAssumed flips at the night's own nautical dawn, 05:24:21 UTC on 10 March")
    void cloudAssumed_eitherSideOfDawn() {
        LocationEntity a = add(1, "A", dales, 21.0, 3);
        auroraRow(TODAY, a, 4, false, Instant.parse("2027-03-10T05:24:20Z"));

        assertThat(night(service().nights(PRO, null), TODAY).aurora().cloudAssumed()).isTrue();

        auroraRows.clear();
        auroraRow(TODAY, a, 4, false, Instant.parse("2027-03-10T05:24:21Z"));

        assertThat(night(service().nights(PRO, null), TODAY).aurora().cloudAssumed()).isFalse();
    }

    @Test
    @DisplayName("a stored night whose best is under 3 stars with no alert has no aurora block")
    void quietStoredNight_noAurora() {
        auroraRow(TODAY, add(1, "A", dales, 21.0, 3), 2, false, now);

        assertThat(night(service().nights(PRO, null), TODAY).aurora()).isNull();
    }

    @Test
    @DisplayName("LITE never gets an aurora rating or a drive figure, but the night is still named AURORA")
    void lite_noAuroraNoDrives() {
        LocationEntity a = add(1, "A", dales, 21.0, 3);
        auroraRow(TODAY, a, 5, false, now);
        liveAlert(live(a, 5, "live"));
        astroRows(TODAY, Map.of(a, 4));

        NightSummary night = night(service().nights(LITE, null), TODAY);

        assertThat(night.aurora()).isNull();
        assertThat(night.nightEvent().kind()).isEqualTo(NightEvent.Kind.AURORA);
        assertThat(night.darkSky().byTier()).isEmpty();
        verifyNoInteractions(reach, matrix);
    }

    @Test
    @DisplayName("LITE: an unpicked place is never best or ordered, while the verdict stays over every place")
    void lite_picksFilterBestAndOrderOnly() {
        List<LocationEntity> places = new ArrayList<>();
        for (long id = 1; id <= 5; id++) {
            places.add(add(id, "P" + id, dales, 21.0, 3));
        }
        Map<LocationEntity, Integer> stars = new HashMap<>();
        places.forEach(p -> stars.put(p, p.getId() == 1 ? 3 : 5));
        astroRows(TODAY, stars);
        when(shaper.scopeFor(LITE)).thenReturn(PickScope.of(List.of(new SubRegionLocationRow(1L, 1L, "P1", 0.0, 0.0))));

        NightSummary night = night(service().nights(LITE, null), TODAY);

        assertThat(night.darkSky().order()).containsExactly(1L);
        assertThat(night.darkSky().best()).isEqualTo(new NightBest(1L, "P1", 3));
        assertThat(night.darkSky().verdict()).isEqualTo(DisplayVerdict.WORTH_IT);
    }

    @Test
    @DisplayName("Pro: tiers from home, drive breaking a dark-sky tie; a tier with no place in reach is empty")
    void pro_byTier() {
        LocationEntity far = add(1, "A far", dales, 21.0, 3);
        LocationEntity near = add(2, "B near", dales, 21.0, 3);
        when(reach.getReach(PRO)).thenReturn(List.of(
                new ReachEntry(1L, 120, 60, DriveStatus.MEASURED, null, null),
                new ReachEntry(2L, 60, 30, DriveStatus.MEASURED, null, null)));
        astroRows(TODAY, Map.of(far, 5, near, 5));

        Map<String, NightTier> tiers = night(service().nights(PRO, null), TODAY).darkSky().byTier();

        assertThat(tiers).containsOnlyKeys("45", "90", "150");
        assertThat(tiers.get("45")).isEqualTo(new NightTier(null, null));
        assertThat(tiers.get("90").best().locationId()).isEqualTo(2L);
        assertThat(tiers.get("150").best().locationId()).isEqualTo(2L);
        assertThat(night(service().nights(PRO, null), TODAY).darkSky().order()).containsExactly(2L, 1L);
    }

    @Test
    @DisplayName("away: verdict, best and tiers cover the origin region; the order stays roster-wide")
    void away_scopesVerdictAndBest() {
        coast.setBaseName("Base");
        coast.setBaseLat(55.0);
        coast.setBaseLon(-1.5);
        coast.setDrivesMeasuredAt(Instant.parse("2027-03-01T00:00:00Z"));
        LocationEntity inland = add(1, "Inland", dales, 22.0, 2);
        LocationEntity shore = add(2, "Shore", coast, 20.0, 4);
        astroRows(TODAY, Map.of(inland, 5, shore, 3));
        when(regions.findById(2L)).thenReturn(coast);
        when(matrix.getMatrix()).thenReturn(Map.of(2L, Map.of(2L, 20)));

        var darkSky = night(service().nights(PRO, 2L), TODAY).darkSky();

        assertThat(darkSky.order()).containsExactly(1L, 2L);
        assertThat(darkSky.best()).isEqualTo(new NightBest(2L, "Shore", 3));
        assertThat(darkSky.byTier().get("45").best().locationId()).isEqualTo(2L);
        assertThat(darkSky.verdict()).isEqualTo(DisplayVerdict.UNRATED);
    }

    @Test
    @DisplayName("an unknown or disabled origin is not found; a region with no base is a bad request")
    void away_badOrigins() {
        RegionEntity off = region(3, "Off");
        off.setEnabled(false);
        when(regions.findById(3L)).thenReturn(off);
        when(regions.findById(2L)).thenReturn(coast);

        NightsService service = service();

        assertThatThrownBy(() -> service.nights(PRO, 3L)).isInstanceOf(NoSuchElementException.class);
        assertThatThrownBy(() -> service.nights(PRO, 2L)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("a row left over from an earlier run is not ranked beside the latest run's rows")
    void darkSky_latestRunOnly() {
        LocationEntity stale = add(1, "Stale", dales, 22.0, 2);
        LocationEntity fresh = add(2, "Fresh", dales, 20.0, 4);
        when(astro.findByForecastDateFetchingLocation(TODAY)).thenReturn(List.of(
                AstroConditionsEntity.builder().location(stale).forecastDate(TODAY).stars(5)
                        .runTimestamp(Instant.parse("2027-03-09T15:00:00Z")).build(),
                AstroConditionsEntity.builder().location(fresh).forecastDate(TODAY).stars(3)
                        .runTimestamp(Instant.parse("2027-03-10T09:00:00Z")).build()));

        var darkSky = night(service().nights(PRO, null), TODAY).darkSky();

        assertThat(darkSky.order()).containsExactly(2L);
        assertThat(darkSky.best()).isEqualTo(new NightBest(2L, "Fresh", 3));
    }

    @Test
    @DisplayName("rows and live scores for places off the dark-sky roster are ignored")
    void offRosterRows_ignored() {
        add(1, "A", dales, 21.0, 3);
        LocationEntity stray = place(9, "Stray", dales, 22.0, 1);
        astroRows(TODAY, Map.of(stray, 5));
        auroraRow(TODAY, stray, 5, false, now);
        liveAlert(live(stray, 5, "live"));

        NightSummary night = night(service().nights(PRO, null), TODAY);

        assertThat(night.darkSky().scored()).isFalse();
        assertThat(night.aurora().scored()).isFalse();
    }

    @Test
    @DisplayName("a strong alert widens the verdict roster to the strong Bortle threshold")
    void strongAlert_widensRoster() {
        for (long id = 1; id <= 5; id++) {
            auroraRow(TODAY, add(id, "P" + id, dales, 21.0, 3), 5, false, now);
        }
        for (long id = 6; id <= 25; id++) {
            add(id, "Edge" + id, dales, 19.0, 5);
        }
        DisplayVerdict moderate = night(service().nights(PRO, null), TODAY).aurora().verdict();
        state.evaluate(AlertLevel.STRONG);

        DisplayVerdict strong = night(service().nights(PRO, null), TODAY).aurora().verdict();

        assertThat(moderate).isEqualTo(DisplayVerdict.WORTH_IT);
        assertThat(strong).isEqualTo(DisplayVerdict.UNRATED);
    }

    @Test
    @DisplayName("away with no rated place in the origin region: no best, and cloud is not assumed")
    void aurora_awayNoRatingInOrigin() {
        coast.setBaseName("Base");
        coast.setBaseLat(55.0);
        coast.setBaseLon(-1.5);
        coast.setDrivesMeasuredAt(Instant.parse("2027-03-01T00:00:00Z"));
        auroraRow(TODAY, add(1, "A", dales, 21.0, 3), 4, false, now.minusSeconds(86_400));
        when(regions.findById(2L)).thenReturn(coast);

        NightAurora aurora = night(service().nights(PRO, 2L), TODAY).aurora();

        assertThat(aurora.best()).isNull();
        assertThat(aurora.cloudAssumed()).isFalse();
        assertThat(aurora.order()).containsExactly(1L);
    }

    @Test
    @DisplayName("no briefing yet, or one with no topics, names nothing from served topics")
    void event_noBriefing() {
        NightsService service = service();
        when(briefing.getCachedBriefingForApi()).thenReturn(null);
        assertThat(night(service.nights(PRO, null), TODAY).nightEvent()).isNull();

        DailyBriefingResponse empty = mock(DailyBriefingResponse.class);
        when(briefing.getCachedBriefingForApi()).thenReturn(empty);
        when(empty.hotTopics()).thenReturn(null);
        assertThat(night(service.nights(PRO, null), TODAY).nightEvent()).isNull();
    }

    @Test
    @DisplayName("dawn passing between the two current-night reads: the later night is used")
    void dawnBetweenReads_rereads() {
        AuroraForecastRunService run = mock(AuroraForecastRunService.class);
        AuroraNightsService offeredNights = mock(AuroraNightsService.class);
        Instant firstDawn = Instant.parse("2027-03-10T05:30:00Z");
        Instant secondDawn = Instant.parse("2027-03-11T05:30:00Z");
        when(run.currentNight()).thenReturn(new CurrentNight(TODAY.minusDays(1), firstDawn),
                new CurrentNight(TODAY, secondDawn));
        when(offeredNights.offeredNights()).thenReturn(new AuroraNightsResponse(List.of(), secondDawn));
        NightsService service = new NightsService(locations, astro, astroService, shaper,
                new NightHorizon(run, offeredNights, Clock.fixed(now, ZoneOffset.UTC)),
                new NightReachResolver(reach, regions, matrix),
                new NightAuroraReader(aurora, state, new AuroraProperties(),
                        TestNightWindows.over(new SolarCalculator())),
                new NightEventNamer(briefing, simulation, meteorStrategy, nlc, travel));

        NightsResponse response = service.nights(PRO, null);

        assertThat(response.currentNightEndsAt()).isEqualTo(secondDawn);
        assertThat(response.nights()).extracting(NightSummary::date).startsWith(TODAY);
    }
}
