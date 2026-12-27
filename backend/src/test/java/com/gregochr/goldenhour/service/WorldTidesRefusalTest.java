package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.TideFetchResult;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.web.client.ResponseCreator;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * What a refusal or a failure from WorldTides stops: the account's codes stop everything, a bad
 * request stops one place, and three failures in a row stop one place's backfill.
 */
@ExtendWith(MockitoExtension.class)
class WorldTidesRefusalTest {

    /** A 12-month backfill of an empty store asks for this many 7-day chunks. */
    private static final int CHUNKS = 53;

    @Mock private TideExtremeRepository tideExtremeRepository;
    @Mock private TideFetchRepository tideFetchRepository;
    @Mock private TideFetchRecorder tideFetchRecorder;
    @Mock private WorldTidesProperties worldTidesProperties;
    @Mock private JobRunService jobRunService;

    private final FakeWorldTides worldTides = new FakeWorldTides();

    private WorldTidesIngestionService service() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        return new WorldTidesIngestionService(worldTides.client(), tideExtremeRepository,
                tideFetchRepository, tideFetchRecorder, worldTidesProperties, jobRunService, id -> { },
                Clock.fixed(Instant.parse("2027-03-05T09:00:00Z"), ZoneOffset.UTC));
    }

    private static LocationEntity location() {
        return LocationEntity.builder().id(1L).name("Bay").lat(55.0).lon(-2.0).build();
    }

    private TideFetchResult backfill() {
        return service().backfillTideExtremesWithOutcome(location(), null);
    }

    private void assertStoppedAfterOne(ResponseCreator reply, TideFetchResult end) {
        worldTides.answer(uri -> reply);
        int before = worldTides.requestCount();

        assertThat(backfill()).isEqualTo(end);
        assertThat(worldTides.requestCount() - before).isEqualTo(1);
    }

    @ParameterizedTest(name = "status {0}: account refused {1}")
    @CsvSource({"400, false", "401, true", "402, true", "403, true", "429, true"})
    @DisplayName("a refusal, as an HTTP status or inside a 200, ends the backfill at the first request")
    void backfill_refusal(int status, boolean account) {
        TideFetchResult end = account ? TideFetchResult.accountRefused(status) : TideFetchResult.failed();
        assertStoppedAfterOne(FakeWorldTides.http(status), end);
        assertStoppedAfterOne(FakeWorldTides.inside200(status), end);
    }

    @ParameterizedTest(name = "status {0}")
    @ValueSource(ints = {404, 500, 503})
    @DisplayName("another error, repeated, ends the backfill after three requests")
    void backfill_threeInARow(int status) {
        worldTides.answer(uri -> FakeWorldTides.http(status));

        assertThat(backfill()).isEqualTo(TideFetchResult.failed());
        assertThat(worldTides.requestCount()).isEqualTo(3);
    }

    @Test
    @DisplayName("timeouts and empty answers count towards the three")
    void backfill_timeoutsAndEmptyAnswersCount() {
        worldTides.script(List.of(FakeWorldTides.timeout(),
                FakeWorldTides.json("{\"status\":200,\"extremes\":[]}"), FakeWorldTides.timeout()));

        assertThat(backfill()).isEqualTo(TideFetchResult.failed());
        assertThat(worldTides.requestCount()).isEqualTo(3);
    }

    @Test
    @DisplayName("a success resets the count, so two failures either side of one stop nothing")
    void backfill_successResetsTheCount() {
        List<ResponseCreator> script = new ArrayList<>(List.of(FakeWorldTides.http(503), FakeWorldTides.http(503)));
        script.add(null);
        script.add(FakeWorldTides.http(503));
        script.add(FakeWorldTides.timeout());
        script.add(null);
        worldTides.script(script);

        assertThat(backfill()).isEqualTo(TideFetchResult.stored(null));
        assertThat(worldTides.requestCount()).isEqualTo(CHUNKS);
    }

    @Test
    @DisplayName("a chunk whose tides are saved is not a failure, though what follows throws")
    void backfill_savedChunkIsNotAFailure() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        WorldTidesIngestionService service = new WorldTidesIngestionService(worldTides.client(),
                tideExtremeRepository, tideFetchRepository, tideFetchRecorder, worldTidesProperties,
                jobRunService, id -> {
                    throw new IllegalStateException("evict");
                }, Clock.fixed(Instant.parse("2027-03-05T09:00:00Z"), ZoneOffset.UTC));

        assertThat(service.backfillTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.stored(null));
        assertThat(worldTides.requestCount()).isEqualTo(CHUNKS);
    }

    @ParameterizedTest(name = "HTTP {0}")
    @ValueSource(ints = {401, 402, 403, 429})
    @DisplayName("a forward fetch refused on the account says so, in the status or inside a 200")
    void forward_accountRefused(int status) {
        WorldTidesIngestionService service = service();

        worldTides.answer(uri -> FakeWorldTides.http(status));
        assertThat(service.fetchAndStoreTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.accountRefused(status));

        worldTides.answer(uri -> FakeWorldTides.inside200(status));
        assertThat(service.fetchAndStoreTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.accountRefused(status));
    }

    @ParameterizedTest(name = "HTTP {0}")
    @ValueSource(ints = {400, 500})
    @DisplayName("a forward fetch of a bad place, or a server error, is an ordinary failure")
    void forward_ordinaryFailure(int status) {
        worldTides.answer(uri -> FakeWorldTides.http(status));

        assertThat(service().fetchAndStoreTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.failed());
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = {
        "{\"status\":200,\"extremes\":[]}",
        "{\"status\":200,\"extremes\":[{\"dt\":1804204800,\"height\":1,\"type\":\"Slack\"}]}"
    })
    @DisplayName("an answer with no high or low water fails and deletes nothing")
    void forward_noTidesIsAFailure(String body) {
        worldTides.answer(uri -> FakeWorldTides.json(body));

        assertThat(service().fetchAndStoreTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.failed());
        verify(tideExtremeRepository, never())
                .deleteByLocationIdAndEventTimeBetween(1L,
                        Instant.parse("2027-03-05T00:00:00Z").atZone(ZoneOffset.UTC).toLocalDateTime(),
                        Instant.parse("2027-06-10T00:00:00Z").atZone(ZoneOffset.UTC).toLocalDateTime());
    }
}
