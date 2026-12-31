package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.service.PaidWork;
import com.gregochr.goldenhour.client.OpenMeteoForecastApi;
import com.gregochr.goldenhour.client.PostcodesIoClient;
import com.gregochr.goldenhour.client.LightPollutionClient;
import com.gregochr.goldenhour.client.OpenRouteServiceClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.config.WarningsProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.WeatherWarningVersionEntity;
import com.gregochr.goldenhour.model.LocationDtoMapper;
import com.gregochr.goldenhour.model.PlaceResult;
import com.gregochr.goldenhour.model.PostcodeLookupResult;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.RegionRepository;
import com.gregochr.goldenhour.repository.BriefingRegionSnapshotRepository;
import com.gregochr.goldenhour.repository.WeatherWarningVersionRepository;
import com.gregochr.goldenhour.service.DrivePointLookupService;
import com.gregochr.goldenhour.service.DriveRoutabilityGuard;
import com.gregochr.goldenhour.service.LocationEnrichmentService;
import com.gregochr.goldenhour.service.LocationService;
import com.gregochr.goldenhour.service.ParkingSpotService;
import com.gregochr.goldenhour.service.PlaceSeasonService;
import com.gregochr.goldenhour.service.SeasonCalendar;
import com.gregochr.goldenhour.service.NameNamespaceGuard;
import com.gregochr.goldenhour.service.OpenMeteoUsage;
import com.gregochr.goldenhour.service.RegionDriveDurationService;
import com.gregochr.goldenhour.service.RegionDriveTimeWriter;
import com.gregochr.goldenhour.service.RegionService;
import com.gregochr.goldenhour.service.ServedBriefingEpoch;
import com.gregochr.goldenhour.service.SubRegionMembershipService;
import com.gregochr.goldenhour.service.TideService;
import com.gregochr.goldenhour.service.UnroutableLocationService;
import com.gregochr.goldenhour.service.UserDriveTimeWriter;
import com.gregochr.goldenhour.service.UserSettingsService;
import com.gregochr.goldenhour.service.DriveDurationService;
import com.gregochr.goldenhour.service.ReachService;
import com.gregochr.goldenhour.service.ReachVerdictService;
import com.gregochr.goldenhour.service.TodaysLightService;
import com.gregochr.goldenhour.service.ask.AskService;
import com.gregochr.goldenhour.service.aurora.AuroraAlertSnapshotStore;
import com.gregochr.goldenhour.service.aurora.AuroraPollingJob;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.aurora.BortleEnrichmentService;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.warnings.WarningCoverage;
import com.gregochr.goldenhour.service.warnings.WarningPollStatus;
import com.gregochr.goldenhour.service.warnings.WarningService;
import com.gregochr.goldenhour.service.warnings.WarningTimeline;
import com.gregochr.goldenhour.repository.AppUserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.json.JsonMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Answers.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockingDetails;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * What every number a request can carry does when it is {@code NaN}, {@code Infinity} or {@code -Infinity}.
 *
 * <p>The real controllers over the real services, with every repository and upstream client mocked, and the
 * app's own auto-configured Jackson 3 mapper reading the bodies (it takes a quoted {@code "NaN"} for a
 * {@code double}). Security is not under test here.
 */
class NonFiniteNumberRefusalTest extends AbstractControllerTest {

    private static final String LATITUDE = "Latitude must be between -90 and 90";
    private static final String LONGITUDE = "Longitude must be between -180 and 180";
    private static final String BOTH =
            "Latitude must be between -90 and 90 and longitude between -180 and 180";

    @Autowired
    private JsonMapper jsonMapper;

    private final RegionRepository regions = mock(RegionRepository.class);
    private final LocationRepository locations = mock(LocationRepository.class);
    private final AppUserRepository users = mock(AppUserRepository.class);
    private final WeatherWarningVersionRepository warnings = mock(WeatherWarningVersionRepository.class);
    private final PostcodesIoClient postcodes = mock(PostcodesIoClient.class);
    private final LightPollutionClient lightPollution = mock(LightPollutionClient.class);
    private final RestClient restClient = mock(RestClient.class, RETURNS_DEEP_STUBS);
    private final OpenMeteoForecastApi openMeteo = mock(OpenMeteoForecastApi.class);
    private final OpenMeteoUsage usage = mock(OpenMeteoUsage.class);
    private final AuroraStateCache auroraState = mock(AuroraStateCache.class);
    private final ServedBriefingEpoch epoch = mock(ServedBriefingEpoch.class);
    private final OpenRouteServiceClient ors = mock(OpenRouteServiceClient.class);

    private MockMvc mvc;

    @BeforeEach
    void buildControllers() {
        Clock clock = Clock.fixed(Instant.parse("2026-11-01T12:00:00Z"), ZoneOffset.UTC);
        AuroraProperties aurora = new AuroraProperties();
        aurora.setLightPollutionApiKey("test-key");
        // A region with a base, so the routability guard has somewhere to route from.
        RegionEntity base = new RegionEntity();
        base.setBaseName("Penrith");
        base.setBaseLat(54.66);
        base.setBaseLon(-2.75);
        when(regions.findAll()).thenReturn(List.of(base));
        LocationEnrichmentService enrichment = new LocationEnrichmentService(lightPollution,
                aurora, restClient, openMeteo, usage, Runnable::run);
        LocationService locationWrites = new LocationService(locations, regions, mock(TideService.class),
                enrichment, mock(NameNamespaceGuard.class), mock(SubRegionMembershipService.class), epoch,
                mock(UserDriveTimeWriter.class), mock(RegionDriveTimeWriter.class), mock(ParkingSpotService.class),
                mock(PlaceSeasonService.class), mock(SeasonCalendar.class));
        RegionService regionWrites = new RegionService(regions, mock(RegionDriveTimeWriter.class),
                mock(BriefingRegionSnapshotRepository.class), epoch, locations);
        UserSettingsService userWrites = new UserSettingsService(users, postcodes,
                mock(DriveDurationService.class), mock(UserDriveTimeWriter.class), clock);
        WarningService warningWrites = new WarningService(warnings, new WarningTimeline(clock),
                new WarningCoverage(), locations, mock(WarningPollStatus.class),
                mock(WarningsProperties.class), epoch, clock);
        mvc = MockMvcBuilders.standaloneSetup(
                        new RegionController(regionWrites, mock(RegionDriveDurationService.class)),
                        new LocationController(locationWrites, enrichment, mock(LocationDtoMapper.class),
                                mock(SubRegionMembershipService.class), mock(ParkingSpotService.class),
                                new DriveRoutabilityGuard(ors, regions, locationWrites,
                                        mock(ParkingSpotService.class)), mock(SeasonCalendar.class)),
                        new AdminDriveTimesController(mock(UnroutableLocationService.class),
                                new DrivePointLookupService(postcodes)),
                        new UserSettingsController(userWrites, mock(ReachService.class),
                                mock(ReachVerdictService.class), mock(TodaysLightService.class),
                                mock(AskService.class)),
                        new WarningsAdminController(warningWrites),
                        new AuroraAdminController(mock(BortleEnrichmentService.class),
                                aurora, auroraState, mock(AuroraPollingJob.class),
                                mock(JobRunService.class), Runnable::run, locations,
                                mock(AuroraAlertSnapshotStore.class), mock(PaidWork.class)))
                .setControllerAdvice(new GlobalExceptionHandler())
                .setMessageConverters(new JacksonJsonHttpMessageConverter(jsonMapper))
                .build();
    }

    // ── Refusals ──────────────────────────────────────────────────────────────

    static Stream<Refusal> bodyRefusals() {
        return Stream.of(
                new Refusal("region base latitude", "PUT", "/api/regions/3/base",
                        "{\"baseName\":\"Keswick\",\"baseLat\":%s,\"baseLon\":-3.1}",
                        "Base coordinates are out of range"),
                new Refusal("region base longitude", "PUT", "/api/regions/3/base",
                        "{\"baseName\":\"Keswick\",\"baseLat\":54.6,\"baseLon\":%s}",
                        "Base coordinates are out of range"),
                new Refusal("new location latitude", "POST", "/api/locations",
                        "{\"name\":\"Latrigg\",\"lat\":%s,\"lon\":-3.1}", LATITUDE),
                new Refusal("new location longitude", "POST", "/api/locations",
                        "{\"name\":\"Latrigg\",\"lat\":54.6,\"lon\":%s}", LONGITUDE),
                new Refusal("new location sky brightness", "POST", "/api/locations",
                        "{\"name\":\"Latrigg\",\"lat\":54.6,\"lon\":-3.1,\"skyBrightnessSqm\":%s}",
                        "Sky brightness must be a number"),
                new Refusal("new location grid latitude", "POST", "/api/locations",
                        "{\"name\":\"Latrigg\",\"lat\":54.6,\"lon\":-3.1,\"gridLat\":%s}", LATITUDE),
                new Refusal("new location grid longitude", "POST", "/api/locations",
                        "{\"name\":\"Latrigg\",\"lat\":54.6,\"lon\":-3.1,\"gridLng\":%s}", LONGITUDE),
                new Refusal("new location drive point latitude", "POST", "/api/locations",
                        "{\"name\":\"Latrigg\",\"lat\":54.6,\"lon\":-3.1,\"drivePointName\":\"Keswick\","
                                + "\"drivePointLat\":%s,\"drivePointLon\":-3.1}",
                        "Drive point coordinates are out of range"),
                new Refusal("new location drive point longitude", "POST", "/api/locations",
                        "{\"name\":\"Latrigg\",\"lat\":54.6,\"lon\":-3.1,\"drivePointName\":\"Keswick\","
                                + "\"drivePointLat\":54.6,\"drivePointLon\":%s}",
                        "Drive point coordinates are out of range"),
                new Refusal("location latitude", "PUT", "/api/locations/7", "{\"lat\":%s}", LATITUDE),
                new Refusal("location longitude", "PUT", "/api/locations/7", "{\"lon\":%s}", LONGITUDE),
                new Refusal("tide point latitude", "PUT", "/api/locations/7",
                        "{\"tideLat\":%s,\"tideLng\":-3.1}", "Tide point coordinates are out of range"),
                new Refusal("tide point longitude", "PUT", "/api/locations/7",
                        "{\"tideLat\":54.6,\"tideLng\":%s}", "Tide point coordinates are out of range"),
                new Refusal("valley floor latitude", "PUT", "/api/locations/7",
                        "{\"valleyFloorMetres\":80,\"valleyFloorLat\":%s,\"valleyFloorLng\":-3.1}",
                        "Valley floor coordinates are out of range"),
                new Refusal("valley floor longitude", "PUT", "/api/locations/7",
                        "{\"valleyFloorMetres\":80,\"valleyFloorLat\":54.6,\"valleyFloorLng\":%s}",
                        "Valley floor coordinates are out of range"),
                new Refusal("drive point latitude", "PUT", "/api/locations/7",
                        "{\"drivePointName\":\"Keswick\",\"drivePointLat\":%s,\"drivePointLon\":-3.1}",
                        "Drive point coordinates are out of range"),
                new Refusal("drive point longitude", "PUT", "/api/locations/7",
                        "{\"drivePointName\":\"Keswick\",\"drivePointLat\":54.6,\"drivePointLon\":%s}",
                        "Drive point coordinates are out of range"),
                new Refusal("reverse lookup latitude", "POST", "/api/user/settings/home/reverse",
                        "{\"latitude\":%s,\"longitude\":-3.1}", "latitude must be between -90 and 90"),
                new Refusal("reverse lookup longitude", "POST", "/api/user/settings/home/reverse",
                        "{\"latitude\":54.6,\"longitude\":%s}", "longitude must be between -180 and 180"),
                new Refusal("simulated warning latitude", "POST", "/api/admin/warnings/simulate",
                        "{\"latitude\":%s,\"longitude\":-3.1}", "latitude or longitude out of range"),
                new Refusal("simulated warning longitude", "POST", "/api/admin/warnings/simulate",
                        "{\"latitude\":54.6,\"longitude\":%s}", "latitude or longitude out of range"),
                new Refusal("aurora simulation Kp", "POST", "/api/aurora/admin/simulate",
                        "{\"kp\":%s,\"ovationProbability\":40,\"bzNanoTesla\":-8}",
                        "kp, ovationProbability and bzNanoTesla must be numbers"),
                new Refusal("aurora simulation OVATION", "POST", "/api/aurora/admin/simulate",
                        "{\"kp\":6,\"ovationProbability\":%s,\"bzNanoTesla\":-8}",
                        "kp, ovationProbability and bzNanoTesla must be numbers"),
                new Refusal("aurora simulation Bz", "POST", "/api/aurora/admin/simulate",
                        "{\"kp\":6,\"ovationProbability\":40,\"bzNanoTesla\":%s}",
                        "kp, ovationProbability and bzNanoTesla must be numbers"));
    }

    static Stream<Refusal> nonFiniteBodies() {
        return bodyRefusals().flatMap(refusal -> Stream.of("\"NaN\"", "\"Infinity\"", "\"-Infinity\"", "1e400")
                .map(refusal::with));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("nonFiniteBodies")
    @DisplayName("a non-finite number in a body is a 400 in the endpoint's own words, and nothing is written")
    void nonFiniteBodyIsRefused(Refusal refusal) throws Exception {
        RegionEntity region = new RegionEntity();
        when(regions.findById(3L)).thenReturn(Optional.of(region));
        when(regions.save(region)).thenReturn(region);
        when(locations.findById(7L)).thenReturn(Optional.of(stored()));
        saveEchoes("Latrigg");
        simulatedWarningEchoes();

        MockHttpServletRequestBuilder request =
                "PUT".equals(refusal.method()) ? put(refusal.url()) : post(refusal.url());

        mvc.perform(request.contentType(MediaType.APPLICATION_JSON).content(refusal.body()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(refusal.message()));

        verifyNothingWritten();
    }

    @ParameterizedTest(name = "{0} {1}")
    @CsvSource({
            "latitude, NaN", "latitude, Infinity", "latitude, -Infinity",
            "longitude, NaN", "longitude, Infinity", "longitude, -Infinity"})
    @DisplayName("a non-finite home coordinate is a 400 before anything is read or written")
    void nonFiniteHomeIsRefused(String field, String value) throws Exception {
        String other = "latitude".equals(field) ? "longitude" : "latitude";

        mvc.perform(put("/api/user/settings/home").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"" + field + "\":\"" + value + "\",\"" + other + "\":1}"))
                .andExpect(status().isBadRequest());

        verifyNoInteractions(users);
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', textBlock = """
            /api/locations/enrich?lat=NaN&lon=-3.1
            /api/locations/enrich?lat=54.6&lon=NaN
            /api/locations/enrich?lat=Infinity&lon=-3.1
            /api/locations/enrich?lat=54.6&lon=-Infinity
            /api/locations/enrich?lat=90.1&lon=-3.1
            /api/locations/enrich?lat=54.6&lon=-180.1
            /api/locations/valley-floor-candidates?lat=NaN&lon=-3.1
            /api/locations/valley-floor-candidates?lat=54.6&lon=NaN
            /api/locations/valley-floor-candidates?lat=-Infinity&lon=-3.1
            /api/locations/valley-floor-candidates?lat=54.6&lon=Infinity
            /api/locations/valley-floor-cell?lat=NaN&lon=-3.1&elevation=80
            /api/locations/valley-floor-cell?lat=54.6&lon=Infinity&elevation=80
            """)
    @DisplayName("a lookup coordinate that is not on the globe is a 400 and no upstream is called")
    void nonFiniteLookupIsRefused(String url) throws Exception {
        mvc.perform(get(url))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(BOTH));

        verifyNoInteractions(lightPollution, restClient, openMeteo, usage);
    }

    @ParameterizedTest(name = "elevation {0}")
    @CsvSource({"NaN", "Infinity", "-Infinity"})
    @DisplayName("a non-finite valley floor height is a 400 and no upstream is called")
    void nonFiniteFloorHeightIsRefused(String value) throws Exception {
        mvc.perform(get("/api/locations/valley-floor-cell?lat=54.6&lon=-3.1&elevation=" + value))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Elevation must be between -50 and 1500 metres"));

        verifyNoInteractions(openMeteo, usage);
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', textBlock = """
            q=Keswick&lat=NaN&lon=-3.1
            q=Keswick&lat=54.6&lon=NaN
            q=Keswick&lat=Infinity&lon=-3.1
            q=Keswick&lat=54.6&lon=-Infinity
            q=CA12 5JR&lat=NaN&lon=-3.1
            q=Keswick&lat=-90.1&lon=-3.1
            q=Keswick&lat=54.6&lon=180.05
            """)
    @DisplayName("a drive-point search origin that is not on the globe is a 400 and postcodes.io is not asked")
    void nonFinitePlacesOriginIsRefused(String query) throws Exception {
        when(postcodes.searchPlaces("Keswick")).thenReturn(List.of(keswick(54.6, -3.1)));
        when(postcodes.lookup("CA12 5JR"))
                .thenReturn(new PostcodeLookupResult("CA12 5JR", 54.6, -3.1, "Keswick"));
        mvc.perform(get("/api/admin/drive-times/places?" + query))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(BOTH));

        verifyNoInteractions(postcodes);
    }

    @ParameterizedTest(name = "{0} {1} {2}")
    @CsvSource(delimiter = '|', textBlock = """
            POST|/api/locations|{"name":"Latrigg","lat":"NaN","lon":-3.1}|Latitude must be between -90 and 90
            POST|/api/locations|{"name":"Latrigg","lat":1e400,"lon":-3.1}|Latitude must be between -90 and 90
            POST|/api/locations|{"name":"Latrigg","lat":91,"lon":-3.1}|Latitude must be between -90 and 90
            POST|/api/locations|{"name":"Latrigg","lat":-91,"lon":-3.1}|Latitude must be between -90 and 90
            POST|/api/locations|{"name":"Latrigg","lat":54.6,"lon":181}|Longitude must be between -180 and 180
            POST|/api/locations|{"name":"Latrigg","lat":54.6,"lon":-181}|Longitude must be between -180 and 180
            PUT|/api/locations/7|{"lat":"NaN"}|Latitude must be between -90 and 90
            PUT|/api/locations/7|{"lat":91}|Latitude must be between -90 and 90
            PUT|/api/locations/7|{"lat":-91}|Latitude must be between -90 and 90
            PUT|/api/locations/7|{"lon":181}|Longitude must be between -180 and 180
            PUT|/api/locations/7|{"lon":-181}|Longitude must be between -180 and 180
            """)
    @DisplayName("a pin off the globe is the service's own 400, and OpenRouteService is never asked about it")
    void offGlobePinNeverReachesTheRouter(String method, String url, String body, String message) throws Exception {
        when(locations.findById(7L)).thenReturn(Optional.of(stored()));
        MockHttpServletRequestBuilder request = "PUT".equals(method) ? put(url) : post(url);

        mvc.perform(request.contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(message));

        verifyNothingWritten();
        verifyNoInteractions(ors);
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', textBlock = """
            "gridLat":999|Latitude must be between -90 and 90
            "gridLat":-90.1|Latitude must be between -90 and 90
            "gridLng":180.1|Longitude must be between -180 and 180
            "gridLng":-999|Longitude must be between -180 and 180
            """)
    @DisplayName("a new location's grid cell off the globe is refused in the words it states")
    void offGlobeGridCellIsRefused(String field, String message) throws Exception {
        mvc.perform(post("/api/locations").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Latrigg\",\"lat\":54.6,\"lon\":-3.1," + field + "}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(message));

        verifyNothingWritten();
    }

    @ParameterizedTest(name = "{0} {1}")
    @CsvSource(delimiter = '|', textBlock = """
            POST|/api/locations|{"name":"Latrigg","lat":54.6,"lon":-3.1,"elevationMetres":"NaN"}
            POST|/api/locations|{"name":"Latrigg","lat":54.6,"lon":-3.1,"bortleClass":"Infinity"}
            PUT|/api/locations/7|{"elevationMetres":"-Infinity"}
            PUT|/api/locations/7|{"valleyFloorMetres":"NaN","valleyFloorLat":54.6,"valleyFloorLng":-3.1}
            PUT|/api/user/settings/home|{"latitude":54.6,"longitude":-3.1,"localRadiusMiles":"NaN"}
            POST|/api/admin/warnings/simulate|{"latitude":54.6,"longitude":-3.1,"durationHours":"Infinity"}
            """)
    @DisplayName("a whole-number field never takes a non-finite value: the body is a 400 and nothing is written")
    void nonFiniteWholeNumberIsRefused(String method, String url, String body) throws Exception {
        MockHttpServletRequestBuilder request = "PUT".equals(method) ? put(url) : post(url);

        mvc.perform(request.contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest());

        verifyNothingWritten();
    }

    // ── What still works ──────────────────────────────────────────────────────

    @ParameterizedTest(name = "{0}, {1}")
    @CsvSource({"90, 180", "-90, -180", "0, 0", "-0.0, -0.0", "54.6, -3.1"})
    @DisplayName("the exact limits and both zeros are still saved as a region base")
    void validRegionBaseIsSaved(double lat, double lon) throws Exception {
        RegionEntity region = new RegionEntity();
        when(regions.findById(3L)).thenReturn(Optional.of(region));
        when(regions.save(region)).thenReturn(region);

        mvc.perform(put("/api/regions/3/base").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"baseName\":\"Keswick\",\"baseLat\":" + lat + ",\"baseLon\":" + lon + "}"))
                .andExpect(status().isOk());

        assertThat(region.getBaseLat()).isEqualTo(lat);
        assertThat(region.getBaseLon()).isEqualTo(lon);
    }

    @Test
    @DisplayName("a null region base still clears it")
    void nullRegionBaseStillClears() throws Exception {
        RegionEntity region = new RegionEntity();
        region.setBaseLat(54.6);
        when(regions.findById(3L)).thenReturn(Optional.of(region));
        when(regions.save(region)).thenReturn(region);

        mvc.perform(put("/api/regions/3/base").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"baseName\":null,\"baseLat\":null,\"baseLon\":null}"))
                .andExpect(status().isOk());

        assertThat(region.getBaseLat()).isNull();
    }

    @ParameterizedTest(name = "{0}, {1}")
    @CsvSource({"90, 180", "-90, -180", "0, 0", "-0.0, -0.0"})
    @DisplayName("a new location still takes the limits and zeros, on the pin and the grid cell")
    void validNewLocationIsSaved(double lat, double lon) throws Exception {
        saveEchoes("Latrigg");

        mvc.perform(post("/api/locations").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Latrigg\",\"lat\":" + lat + ",\"lon\":" + lon
                                + ",\"gridLat\":" + lat + ",\"gridLng\":" + lon + ",\"skyBrightnessSqm\":0}"))
                .andExpect(status().isOk());

        LocationEntity saved = savedLocation();
        assertThat(saved.getLat()).isEqualTo(lat);
        assertThat(saved.getLon()).isEqualTo(lon);
        assertThat(saved.getGridLat()).isEqualTo(lat);
        assertThat(saved.getGridLng()).isEqualTo(lon);
        assertThat(saved.getSkyBrightnessSqm()).isZero();
    }

    @Test
    @DisplayName("a new location without the optional numbers still saves them as null")
    void newLocationOptionalNumbersStayNull() throws Exception {
        saveEchoes("Latrigg");

        mvc.perform(post("/api/locations").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Latrigg\",\"lat\":54.6,\"lon\":-3.1,\"gridLat\":null}"))
                .andExpect(status().isOk());

        LocationEntity saved = savedLocation();
        assertThat(saved.getSkyBrightnessSqm()).isNull();
        assertThat(saved.getGridLat()).isNull();
        assertThat(saved.getGridLng()).isNull();
    }

    @ParameterizedTest(name = "{0}, {1}")
    @CsvSource({"90, 180", "-90, -180", "0, -0.0"})
    @DisplayName("a location can still be moved to the limits and zeros")
    void validMoveIsSaved(double lat, double lon) throws Exception {
        when(locations.findById(7L)).thenReturn(Optional.of(stored()));
        saveEchoes("Latrigg");

        mvc.perform(put("/api/locations/7").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"lat\":" + lat + ",\"lon\":" + lon + "}"))
                .andExpect(status().isOk());

        LocationEntity saved = savedLocation();
        assertThat(saved.getLat()).isEqualTo(lat);
        assertThat(saved.getLon()).isEqualTo(lon);
    }

    @ParameterizedTest(name = "{0}, {1}")
    @CsvSource({"90, 180", "-90, -180", "0, -0.0"})
    @DisplayName("a warning can still be simulated at the limits and zeros")
    void validSimulatedWarningIsSaved(double lat, double lon) throws Exception {
        simulatedWarningEchoes();

        mvc.perform(post("/api/admin/warnings/simulate").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"latitude\":" + lat + ",\"longitude\":" + lon + "}"))
                .andExpect(status().isCreated());
    }

    @ParameterizedTest(name = "kp {0}")
    @CsvSource({"0", "-0.0", "9"})
    @DisplayName("an aurora simulation still takes any finite values")
    void validSimulationIsActivated(double kp) throws Exception {
        mvc.perform(post("/api/aurora/admin/simulate").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"kp\":" + kp + ",\"ovationProbability\":0,\"bzNanoTesla\":-8}"))
                .andExpect(status().isOk());

        ArgumentCaptor<AuroraStateCache.SimulatedNoaaData> data =
                ArgumentCaptor.forClass(AuroraStateCache.SimulatedNoaaData.class);
        verify(auroraState).activateSimulation(
                eq(AlertLevel.fromKp(kp)),
                data.capture());
        assertThat(data.getValue().kp()).isEqualTo(kp);
    }

    @ParameterizedTest(name = "{0}, {1}")
    @CsvSource({"90, 180", "-90, -180", "0, -0.0"})
    @DisplayName("the drive-point search still accepts the limits and zeros")
    void validPlacesOriginIsSearched(double lat, double lon) throws Exception {
        when(postcodes.searchPlaces("Keswick"))
                .thenReturn(List.of(keswick(lat, lon)));

        mvc.perform(get("/api/admin/drive-times/places?q=Keswick&lat=" + lat + "&lon=" + lon))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].name").value("Keswick"));
    }

    @Test
    @DisplayName("enrichment still answers for a place on the globe")
    void validEnrichmentAnswers() throws Exception {
        mvc.perform(get("/api/locations/enrich?lat=54.6&lon=-3.1"))
                .andExpect(status().isOk());
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private void verifyNothingWritten() {
        for (Object repository : List.of(regions, locations, warnings)) {
            assertThat(mockingDetails(repository).getInvocations())
                    .extracting(invocation -> invocation.getMethod().getName())
                    .doesNotContain("save", "updateDrivePoint");
        }
        verifyNoInteractions(users, postcodes, auroraState);
    }

    private void simulatedWarningEchoes() {
        when(warnings.save(argThat((WeatherWarningVersionEntity row) -> row != null && row.isSimulated())))
                .thenAnswer(invocation -> invocation.getArgument(0));
    }

    private static PlaceResult keswick(double lat, double lon) {
        return new PlaceResult("Keswick", "Town", lat, lon, "Cumbria", "North West");
    }

    private void saveEchoes(String name) {
        when(locations.save(argThat((LocationEntity l) -> l != null && name.equals(l.getName()))))
                .thenAnswer(invocation -> invocation.getArgument(0));
    }

    private LocationEntity savedLocation() {
        ArgumentCaptor<LocationEntity> saved = ArgumentCaptor.forClass(LocationEntity.class);
        verify(locations).save(saved.capture());
        return saved.getValue();
    }

    private static LocationEntity stored() {
        return LocationEntity.builder()
                .id(7L)
                .name("Latrigg")
                .lat(54.6)
                .lon(-3.1)
                .locationType(new HashSet<>(Set.of(LocationType.LANDSCAPE)))
                .solarEventType(new HashSet<>(Set.of(SolarEventType.SUNRISE)))
                .tideType(new HashSet<>())
                .build();
    }

    /** One number of one endpoint: the request with a hole for the value, and the refusal expected. */
    record Refusal(String field, String method, String url, String body, String message) {

        Refusal with(String value) {
            return new Refusal(field + " " + value, method, url, String.format(body, value), message);
        }

        @Override
        public String toString() {
            return field;
        }
    }
}
