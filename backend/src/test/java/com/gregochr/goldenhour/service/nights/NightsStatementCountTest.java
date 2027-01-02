package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AstroConditionsEntity;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.AuroraNightsResponse;
import com.gregochr.goldenhour.model.CurrentNight;
import com.gregochr.goldenhour.model.NightsResponse;
import com.gregochr.goldenhour.repository.AstroConditionsRepository;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.AstroConditionsService;
import com.gregochr.goldenhour.service.LitePickShaper;
import com.gregochr.goldenhour.service.PickScope;
import com.gregochr.goldenhour.service.ReachService;
import com.gregochr.goldenhour.service.RegionDriveDurationService;
import com.gregochr.goldenhour.service.RegionService;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.aurora.AuroraNightsService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.aurora.TestNightWindows;
import com.gregochr.solarutils.SolarCalculator;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.security.authentication.TestingAuthenticationToken;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * The reads of {@code GET /api/nights} over real SQL: the statement count does not grow with the number of
 * places.
 */
@DataJpaTest(properties = {"spring.jpa.properties.hibernate.generate_statistics=true",
        "spring.jpa.properties.hibernate.default_batch_fetch_size=32"})
class NightsStatementCountTest {

    private static final LocalDate TODAY = LocalDate.of(2027, 3, 10);
    private static final int PLACES = 40;
    private static final int STATEMENT_CAP = 25;

    @Autowired
    private LocationRepository locations;

    @Autowired
    private AstroConditionsRepository astro;

    @Autowired
    private AuroraForecastResultRepository aurora;

    @Autowired
    private TestEntityManager entities;

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    private void seed() {
        RegionEntity region = entities.persist(RegionEntity.builder().name("Dales").enabled(true)
                .createdAt(LocalDateTime.of(2026, 1, 1, 0, 0)).build());
        for (int i = 0; i < PLACES; i++) {
            LocationEntity place = entities.persist(LocationEntity.builder().name("Place " + i).lat(54.0)
                    .lon(-2.0).region(region).bortleClass(3).skyBrightnessSqm(21.0)
                    .createdAt(LocalDateTime.of(2026, 1, 1, 0, 0)).build());
            for (int day = 0; day < 4; day++) {
                entities.persist(AstroConditionsEntity.builder().location(place).forecastDate(TODAY.plusDays(day))
                        .runTimestamp(Instant.parse("2027-03-09T12:00:00Z")).stars(4).summary("s")
                        .fogCapped(false).build());
            }
            entities.persist(AuroraForecastResultEntity.builder().location(place).forecastDate(TODAY)
                    .runTimestamp(Instant.parse("2027-03-10T12:00:00Z")).stars(4).triaged(false)
                    .alertLevel("MODERATE").build());
        }
        entities.flush();
        entities.clear();
    }

    @Test
    @DisplayName("40 places, four astro nights and an aurora night stay under the statement cap")
    void statementCountDoesNotGrowWithPlaces() {
        seed();
        AuroraForecastRunService run = mock(AuroraForecastRunService.class);
        CurrentNight current = new CurrentNight(TODAY, Instant.parse("2027-03-11T05:00:00Z"));
        when(run.currentNight()).thenReturn(current);
        AuroraNightsService offered = mock(AuroraNightsService.class);
        when(offered.offeredNights())
                .thenReturn(new AuroraNightsResponse(List.of(TODAY.toString()), current.endsAt()));
        TestingAuthenticationToken pro = new TestingAuthenticationToken("r", "x", "ROLE_PRO_USER");
        pro.setAuthenticated(true);
        LitePickShaper shaper = mock(LitePickShaper.class);
        when(shaper.scopeFor(pro)).thenReturn(PickScope.unrestricted());
        NightEventNamer namer = mock(NightEventNamer.class);
        when(namer.name(List.of(TODAY, TODAY.plusDays(1), TODAY.plusDays(2), TODAY.plusDays(3)), TODAY,
                Set.of(TODAY))).thenReturn(Map.of());
        Clock clock = Clock.fixed(TODAY.atTime(12, 0).toInstant(ZoneOffset.UTC), ZoneOffset.UTC);
        NightsService service = new NightsService(locations, astro, mock(AstroConditionsService.class), shaper,
                new NightHorizon(run, offered, clock),
                new NightReachResolver(mock(ReachService.class), mock(RegionService.class),
                        mock(RegionDriveDurationService.class)),
                new NightAuroraReader(aurora, new AuroraStateCache(), new AuroraProperties(),
                        TestNightWindows.over(new SolarCalculator())), namer);
        Statistics stats = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        stats.clear();

        NightsResponse response = service.nights(pro, null);

        assertThat(response.nights().get(0).darkSky().order()).hasSize(PLACES);
        assertThat(response.nights().get(0).aurora().order()).hasSize(PLACES);
        assertThat(new ArrayList<>(response.nights()).get(3).darkSky().scored()).isTrue();
        assertThat(stats.getPrepareStatementCount()).isLessThanOrEqualTo(STATEMENT_CAP);
    }
}
