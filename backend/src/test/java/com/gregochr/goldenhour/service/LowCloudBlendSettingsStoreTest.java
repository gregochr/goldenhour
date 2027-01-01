package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.LowCloudBlendChangeEntity;
import com.gregochr.goldenhour.entity.LowCloudBlendScope;
import com.gregochr.goldenhour.entity.LowCloudBlendSetting;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.LowCloudBlendResponse;
import com.gregochr.goldenhour.model.LowCloudBlendSettings;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.LowCloudBlendChangeRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;

import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.AZIMUTH;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LAT;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LON;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.NOW;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.SUNSET;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.cells;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.flat;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.response;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The settings against a real (H2) table, and a saved change reaching the real consumers at their next use
 * without a restart. Each test commits its rows, as a save does, and empties the table afterwards.
 */
@DataJpaTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class LowCloudBlendSettingsStoreTest {

    private static final Instant TIME = Instant.parse("2027-01-04T09:12:00Z");

    @Autowired
    private LowCloudBlendChangeRepository repository;

    @Autowired
    private PlatformTransactionManager transactionManager;

    private LowCloudBlendSettingsService service;

    @BeforeEach
    void setUp() {
        service = new LowCloudBlendSettingsService(repository, Clock.fixed(TIME, ZoneOffset.UTC),
                transactionManager);
    }

    @AfterEach
    void empty() {
        repository.deleteAll();
    }

    private void plant(LowCloudBlendScope scope, LowCloudBlendSetting setting, String at) {
        LowCloudBlendChangeEntity row = new LowCloudBlendChangeEntity();
        row.setScope(scope);
        row.setSetting(setting);
        row.setChangedAt(Instant.parse(at));
        row.setChangedBy("admin");
        repository.save(row);
    }

    @Test
    @DisplayName("no rows reads both settings off, with nothing ever changed")
    void noRows() {
        assertThat(service.current()).isEqualTo(LowCloudBlendSettings.ALL_OFF);
        assertThat(service.describe()).isEqualTo(new LowCloudBlendResponse(
                new LowCloudBlendResponse.ScopeState(LowCloudBlendSetting.OFF, null, null),
                new LowCloudBlendResponse.ScopeState(LowCloudBlendSetting.OFF, null, null), null));
    }

    @Test
    @DisplayName("the highest id is in force, even with an equal or an earlier time on it")
    void highestIdWins() {
        plant(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RESCUE, "2027-01-05T00:00:00Z");
        plant(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RECORD, "2027-01-05T00:00:00Z");
        plant(LowCloudBlendScope.NEAR, LowCloudBlendSetting.OFF, "2027-01-01T00:00:00Z");
        plant(LowCloudBlendScope.FURTHER, LowCloudBlendSetting.RECORD, "2027-01-05T00:00:00Z");
        plant(LowCloudBlendScope.FURTHER, LowCloudBlendSetting.TWO_DAYS, "2027-01-02T00:00:00Z");

        assertThat(service.current()).isEqualTo(new LowCloudBlendSettings(LowCloudBlendSetting.OFF,
                LowCloudBlendSetting.TWO_DAYS));
        assertThat(service.describe().near().changedAt()).isEqualTo(Instant.parse("2027-01-01T00:00:00Z"));
    }

    @Test
    @DisplayName("saving what is already in force, including off with no rows, writes no row")
    void sameSettingWritesNothing() {
        service.save(LowCloudBlendScope.NEAR, LowCloudBlendSetting.OFF, "greg");
        assertThat(repository.count()).isZero();

        service.save(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RECORD, "greg");
        service.save(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RECORD, "other");

        assertThat(repository.count()).isEqualTo(1);
        assertThat(service.describe().near()).isEqualTo(
                new LowCloudBlendResponse.ScopeState(LowCloudBlendSetting.RECORD, TIME, "greg"));
    }

    @Test
    @DisplayName("the first rating change is the earliest rating-changing row; recording does not count")
    void firstRatingChange() {
        plant(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RECORD, "2027-01-01T00:00:00Z");
        plant(LowCloudBlendScope.FURTHER, LowCloudBlendSetting.RECORD, "2027-01-02T00:00:00Z");
        assertThat(service.describe().firstRatingChangeAt()).isNull();

        plant(LowCloudBlendScope.FURTHER, LowCloudBlendSetting.TWO_AND_THREE_DAYS, "2027-01-08T00:00:00Z");
        plant(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RESCUE, "2027-01-04T00:00:00Z");
        plant(LowCloudBlendScope.NEAR, LowCloudBlendSetting.OFF, "2027-01-09T00:00:00Z");

        assertThat(service.describe().firstRatingChangeAt()).isEqualTo(Instant.parse("2027-01-04T00:00:00Z"));
    }

    @Test
    @DisplayName("two days ahead alone counts as changing ratings")
    void twoDaysCounts() {
        plant(LowCloudBlendScope.FURTHER, LowCloudBlendSetting.TWO_DAYS, "2027-01-03T00:00:00Z");

        assertThat(service.describe().firstRatingChangeAt()).isEqualTo(Instant.parse("2027-01-03T00:00:00Z"));
    }

    @Test
    @DisplayName("a save is used by the very next slot, through the real step")
    void nextSlotSeesTheChange() {
        LowCloudBlendStep step = new LowCloudBlendStep(service, new WeatherTriageEvaluator());
        LocationEntity location = LocationEntity.builder().id(1L).name("Bamburgh").lat(LAT).lon(LON)
                .locationType(Set.of(LocationType.LANDSCAPE)).build();
        AtmosphericData data = TestAtmosphericData.builder().solarEventTime(SUNSET)
                .targetType(LowCloudBlendFixtures.TARGET)
                .directionalCloud(new DirectionalCloudData(85, 10, 10, 10, 10, 10, 85)).build();
        CloudPointCache cache = new CloudPointCache(cells(response(90, 40, 30, flat(48))));
        ForecastDataAugmentor.SolarPoint sun = new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET);

        assertThat(step.apply(data, location, 0, sun, NOW, cache).lowCloudBlend()).isNull();
        service.save(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RESCUE, "greg");
        AtmosphericData rescued = step.apply(data, location, 0, sun, NOW, cache);
        service.save(LowCloudBlendScope.NEAR, LowCloudBlendSetting.OFF, "greg");

        assertThat(rescued.directionalCloud().solarLowCloudPercent()).isEqualTo(60);
        assertThat(step.apply(data, location, 0, sun, NOW, cache)).isSameAs(data);
    }

    @Test
    @DisplayName("a save is used by the very next cloud prefetch, through the real service and prefetcher")
    void nextPrefetchSeesTheChange() {
        OpenMeteoClient client = mock(OpenMeteoClient.class);
        List<double[]> coords = List.<double[]>of(new double[]{55.0, -1.5});
        OpenMeteoForecastResponse cell = new OpenMeteoForecastResponse();
        when(client.fetchCloudOnlyBatch(argThat(c -> c.size() == 1))).thenReturn(List.of(cell));
        when(client.fetchBlendedCloudBatch(argThat(c -> c.size() == 1))).thenReturn(List.of(cell));
        OpenMeteoService openMeteo = new OpenMeteoService(client, mock(JobRunService.class), service);

        openMeteo.prefetchCloudBatch(coords, null);
        verify(client, never()).fetchBlendedCloudBatch(argThat(c -> c.size() == 1));
        service.save(LowCloudBlendScope.FURTHER, LowCloudBlendSetting.RECORD, "greg");
        openMeteo.prefetchCloudBatch(coords, null);
        service.save(LowCloudBlendScope.FURTHER, LowCloudBlendSetting.OFF, "greg");
        openMeteo.prefetchCloudBatch(coords, null);

        verify(client, times(1)).fetchBlendedCloudBatch(argThat(c -> c.size() == 1));
        verify(client, times(2)).fetchCloudOnlyBatch(argThat(c -> c.size() == 1));
    }
}
