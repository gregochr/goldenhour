package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.entity.TideFetchEntity;
import com.gregochr.goldenhour.model.TideFetchResult;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;
import java.util.stream.LongStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Where a tide fetch used to leave days empty, delete stored days, buy the same days twice or keep a moved
 * point's old tides. The store is a list and WorldTides is {@link FakeWorldTides}.
 */
@ExtendWith(MockitoExtension.class)
class TideFetchGapsTest {

    private static final LocalDateTime TODAY = LocalDateTime.of(2027, 3, 5, 0, 0);
    private static final LocalDateTime HORIZON = TODAY.plusDays(97);
    private static final List<String> FORWARD = List.of(TideFetchEntity.SEED, TideFetchEntity.RESEED,
            TideFetchEntity.TAIL, TideFetchEntity.POINT_CHANGE);

    @Mock private TideFetchRepository tideFetchRepository;
    @Mock private TideFetchRecorder tideFetchRecorder;
    @Mock private WorldTidesProperties worldTidesProperties;
    @Mock private JobRunService jobRunService;

    private final FakeWorldTides worldTides = new FakeWorldTides();
    private final InMemoryTides store = new InMemoryTides();
    private final List<Long> written = new ArrayList<>();

    private WorldTidesIngestionService service() {
        return service("2027-03-05T09:00:00Z");
    }

    private WorldTidesIngestionService service(String now) {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        return new WorldTidesIngestionService(worldTides.client(), store.repository(), tideFetchRepository,
                tideFetchRecorder, worldTidesProperties, jobRunService, written::add,
                Clock.fixed(Instant.parse(now), ZoneOffset.UTC));
    }

    private static LocationEntity location() {
        return LocationEntity.builder().id(1L).name("Bay").lat(55.0).lon(-2.0).build();
    }

    /** Stores a tide every six hours from {@code from} up to but not including {@code to}. */
    private void stored(LocalDateTime from, LocalDateTime to) {
        stored(from, to, TODAY.minusDays(100));
    }

    private void stored(LocalDateTime from, LocalDateTime to, LocalDateTime fetchedAt) {
        int i = 0;
        for (LocalDateTime at = from; at.isBefore(to); at = at.plusHours(6), i++) {
            store.add(at, i % 2 == 0 ? TideExtremeType.HIGH : TideExtremeType.LOW, fetchedAt);
        }
    }

    private static List<LocalDateTime> everySixHours(LocalDateTime from, LocalDateTime to) {
        return LongStream.iterate(0, h -> from.plusHours(h).isBefore(to), h -> h + 6)
                .mapToObj(from::plusHours).toList();
    }

    @Test
    @DisplayName("the backfill fills the days just before a place's first fetch")
    void backfillFillsTheDaysBeforeTheFirstFetch() {
        stored(TODAY.minusDays(2), TODAY.plusDays(3));

        service().backfillTideExtremesWithOutcome(location(), null);

        assertThat(store.times().stream().filter(t -> t.isBefore(TODAY) && !t.isBefore(TODAY.minusDays(30))))
                .containsExactlyElementsOf(everySixHours(TODAY.minusDays(30), TODAY));
    }

    @Test
    @DisplayName("one tide at the first midnight of a week does not count the week as held")
    void oneEdgeTideDoesNotHideAWeek() {
        stored(TODAY.minusDays(400), TODAY.minusDays(365));
        store.add(TODAY.minusDays(365), TideExtremeType.HIGH, TODAY);

        service().backfillTideExtremesWithOutcome(location(), null);

        LocalDateTime yearAgo = TODAY.minusYears(1);
        assertThat(store.times().stream().filter(t -> !t.isBefore(yearAgo) && t.isBefore(yearAgo.plusDays(7))))
                .containsExactlyElementsOf(everySixHours(yearAgo, yearAgo.plusDays(7)));
    }

    @Test
    @DisplayName("a tide missing at the first midnight of a week is seen from the tide just before it")
    void missingTideAtTheStartOfAWeekIsNoticed() {
        LocalDateTime yearAgo = TODAY.minusYears(1);
        stored(yearAgo.minusHours(6), yearAgo);
        stored(yearAgo.plusHours(6), TODAY);

        service().backfillTideExtremesWithOutcome(location(), null);

        assertThat(store.times()).contains(yearAgo);
    }

    @ParameterizedTest(name = "an answer of one tide {0} hours outside the window")
    @CsvSource({"-24", "2400"})
    @DisplayName("an answer that lies wholly outside the asked window deletes nothing")
    void answerOutsideTheWindowDeletesNothing(int hours) {
        stored(TODAY, HORIZON);
        worldTides.answer(uri -> answer(TODAY.plusHours(hours), TODAY.plusHours(hours + 1)));

        assertThat(service().fetchAndStoreTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.failed());

        assertThat(store.times()).containsExactlyElementsOf(everySixHours(TODAY, HORIZON));
    }

    @ParameterizedTest(name = "answer from hour {0}, ending hour {1} before the horizon")
    @CsvSource({"6, 0", "0, 12"})
    @DisplayName("a whole-window answer that lacks the first or last tide keeps the stored one")
    void missingEndTideKeepsTheStoredOne(int lateHours, int earlyHours) {
        stored(TODAY, HORIZON);
        worldTides.answer(uri -> answer(TODAY.plusHours(lateHours), HORIZON.minusHours(earlyHours)));

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(store.times()).containsExactlyElementsOf(everySixHours(TODAY, HORIZON));
    }

    @Test
    @DisplayName("a forward answer's tides before today are not stored beside the past ones")
    void forwardDropsTidesOutsideTheWindow() {
        store.add(TODAY.minusHours(6).plusMinutes(10), TideExtremeType.LOW, TODAY.minusDays(1));
        worldTides.answer(uri -> answer(TODAY.minusHours(6), TODAY.plusHours(12)));

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(store.times()).containsExactly(TODAY.minusHours(6).plusMinutes(10), TODAY,
                TODAY.plusHours(6));
    }

    @Test
    @DisplayName("a tide on the window's end is stored, and nothing past the end is deleted")
    void windowEndIsIncludedAndNotPassed() {
        store.add(HORIZON.plusHours(1), TideExtremeType.LOW, TODAY.minusDays(1));
        worldTides.answer(uri -> answer(TODAY, HORIZON.plusHours(6)));

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(store.times()).containsSequence(HORIZON.minusHours(6), HORIZON, HORIZON.plusHours(1));
    }

    @Test
    @DisplayName("a backfill answered with other days fails, so it stops after three weeks and stores nothing")
    void backfillAnsweredForOtherDaysStops() {
        worldTides.answer(uri -> {
            LocalDateTime early = FakeWorldTides.dayAsked(uri).minusDays(30).atStartOfDay();
            return answer(early, early.plusDays(7));
        });

        assertThat(service().backfillTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.failed());

        assertThat(worldTides.requestCount()).isEqualTo(3);
        assertThat(store.times()).isEmpty();
    }

    @ParameterizedTest(name = "rows 100 days old, re-seeded {0} days ago: {1} request(s)")
    @CsvSource({"30, 0", "90, 0", "91, 1"})
    @DisplayName("old rows left by a short re-seed do not buy it again within 90 days")
    void recentReseedIsNotRepeated(int daysAgo, int requests) {
        stored(TODAY, HORIZON);
        // No forward fetch on record, asked for first: the pin is taken to be the point fetched.
        when(tideFetchRepository.findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(1L,
                FORWARD)).thenReturn(Optional.empty());
        when(tideFetchRepository.findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(1L,
                List.of(TideFetchEntity.RESEED))).thenReturn(Optional.of(TideFetchEntity.builder()
                .fetchedAt(TODAY.minusDays(daysAgo)).build()));

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(worldTides.requestCount()).isEqualTo(requests);
    }

    @ParameterizedTest(name = "moved from latitude {0}, answer {1}: old tides kept {2}")
    @CsvSource({"54.983, empty, true", "54.983, timeout, true", "54.983, refused, true",
            "54.983, elsewhere, true", "54.981, empty, false", "54.981, elsewhere, false"})
    @DisplayName("a failed call after a move of 2 km or less keeps the stored tides")
    void smallMoveKeepsTidesWhenTheCallFails(double from, String reply, boolean kept) {
        stored(TODAY, HORIZON);
        movedFrom(from);
        worldTides.answer(uri -> switch (reply) {
            case "empty" -> FakeWorldTides.json("{\"status\":200,\"extremes\":[]}");
            case "timeout" -> FakeWorldTides.timeout();
            case "refused" -> FakeWorldTides.http(402);
            default -> answer(HORIZON.plusDays(5), HORIZON.plusDays(6));
        });

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(store.times()).hasSize(kept ? everySixHours(TODAY, HORIZON).size() : 0);
    }

    @Test
    @DisplayName("a failed call keeps the tides another fetch stored for the new point while it was out")
    void newPointTidesStoredMeanwhileAreKept() {
        stored(TODAY, HORIZON);
        when(tideFetchRepository.findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(1L,
                FORWARD)).thenReturn(Optional.of(requested(54.0)), Optional.of(requested(55.0)));
        worldTides.answer(uri -> FakeWorldTides.timeout());

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(store.times()).containsExactlyElementsOf(everySixHours(TODAY, HORIZON));
    }

    @ParameterizedTest(name = "answer from day {0} to day {1}")
    @CsvSource({"0, 30", "40, 97", "0, 1"})
    @DisplayName("a short answer replaces only what it covers")
    void shortAnswerKeepsStoredDays(int firstDay, int lastDay) {
        stored(TODAY, HORIZON);
        worldTides.answer(uri -> answer(TODAY.plusDays(firstDay), TODAY.plusDays(lastDay)));

        assertThat(service().fetchAndStoreTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.stored(null));

        assertThat(store.times()).containsExactlyElementsOf(everySixHours(TODAY, HORIZON));
    }

    @Test
    @DisplayName("an answer with a hole in it keeps the stored days inside the hole")
    void answerWithAHoleKeepsStoredDays() {
        stored(TODAY, HORIZON);
        worldTides.answer(uri -> FakeWorldTides.json("{\"status\":200,\"extremes\":["
                + entries(TODAY, TODAY.plusDays(10)) + "," + entries(TODAY.plusDays(20), HORIZON) + "]}"));

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(store.times()).containsExactlyElementsOf(everySixHours(TODAY, HORIZON));
    }

    @Test
    @DisplayName("a second refresh on the same day asks for nothing")
    void secondRefreshSameDayBuysNothing() {
        WorldTidesIngestionService service = service();
        service.fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(service.fetchAndStoreTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.unchanged());
        assertThat(worldTides.requestCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("an answer listed latest first replaces the window as an ordered one does")
    void answerOutOfOrderIsStored() {
        stored(TODAY, HORIZON);
        List<String> latestFirst = new ArrayList<>(List.of(entries(TODAY, HORIZON).split("(?<=\\}),")));
        Collections.reverse(latestFirst);
        worldTides.answer(uri -> FakeWorldTides.json(
                "{\"status\":200,\"extremes\":[" + String.join(",", latestFirst) + "]}"));

        assertThat(service().fetchAndStoreTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.stored(null));

        assertThat(store.times()).containsExactlyElementsOf(everySixHours(TODAY, HORIZON));
    }

    @ParameterizedTest(name = "nothing stored from {0} to {1} days before the horizon")
    @CsvSource({"5, 3", "8, 5"})
    @DisplayName("stored tides that reach the horizon but miss days of the last week are bought again")
    void holeInTheLastWeekIsRefetched(int holeFrom, int holeTo) {
        // Fetched yesterday, so the 90-day re-seed is not what asks.
        stored(TODAY, HORIZON.minusDays(holeFrom), TODAY.minusDays(1));
        stored(HORIZON.minusDays(holeTo), HORIZON, TODAY.minusDays(1));

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(worldTides.requestCount()).isEqualTo(1);
        assertThat(store.times().stream().filter(t -> !t.isBefore(HORIZON.minusDays(7))))
                .containsExactlyElementsOf(everySixHours(HORIZON.minusDays(7), HORIZON));
    }

    @Test
    @DisplayName("a year of history is held even when nothing is stored from today on")
    void backfillDoesNotAskForTheFuture() {
        stored(TODAY.minusDays(400), TODAY);

        service().backfillTideExtremesWithOutcome(location(), null);

        assertThat(worldTides.requestCount()).isZero();
    }

    @Test
    @DisplayName("dropping a moved point's tides is reported as a write")
    void droppingOldTidesIsAWrite() {
        stored(TODAY, HORIZON);
        movedFrom(54.0);
        worldTides.answer(uri -> FakeWorldTides.http(500));

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(written).containsExactly(1L);
    }

    @Test
    @DisplayName("after a database write fails the transaction is not asked to delete again")
    void failedWriteIsNotFollowedByAnotherDelete() {
        stored(TODAY, HORIZON);
        movedFrom(54.0);
        store.refuseWrites();

        assertThat(service().fetchAndStoreTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.failed());

        verify(store.repository(), times(1)).deleteByLocationIdAndEventTimeBetween(1L, TODAY, HORIZON);
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource({"empty", "timeout", "refused", "short"})
    @DisplayName("after the tide point moves, the old point's forward tides do not survive the new one's answer")
    void movedPointDropsOldTides(String answer) {
        stored(TODAY.minusDays(10), HORIZON);
        movedFrom(54.0);
        worldTides.answer(uri -> switch (answer) {
            case "empty" -> FakeWorldTides.json("{\"status\":200,\"extremes\":[]}");
            case "timeout" -> FakeWorldTides.timeout();
            case "refused" -> FakeWorldTides.http(402);
            default -> answer(TODAY, TODAY.plusDays(2));
        });

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        LocalDateTime kept = "short".equals(answer) ? TODAY.plusDays(2) : TODAY;
        assertThat(store.times()).containsExactlyElementsOf(everySixHours(TODAY.minusDays(10), kept));
    }

    @Test
    @DisplayName("a hole after today does not make the backfill buy the last week of history again")
    void holeAfterTodayIsNotHistory() {
        stored(TODAY.minusDays(400), TODAY.plusDays(1));
        stored(TODAY.plusDays(3), HORIZON);

        service().backfillTideExtremesWithOutcome(location(), null);

        assertThat(worldTides.requestCount()).isZero();
    }

    @Test
    @DisplayName("tides that begin part-way through the first week do not count that week as held")
    void tidesBeginningPartWayThroughAWeek() {
        LocalDateTime yearAgo = TODAY.minusYears(1);
        stored(yearAgo.plusDays(3), TODAY);

        service().backfillTideExtremesWithOutcome(location(), null);

        assertThat(worldTides.requestCount()).isEqualTo(1);
        assertThat(store.times()).containsExactlyElementsOf(everySixHours(yearAgo, TODAY));
    }

    @Test
    @DisplayName("a resumed backfill keeps the earlier run's weeks, so it asks only for the ones still missing")
    void resumedBackfillAsksOnlyForMissingWeeks() {
        // Run three days ago, stopped after the week of 25 January: five weeks are still missing.
        stored(TODAY.minusYears(1).minusDays(3), LocalDateTime.of(2027, 2, 1, 0, 0));
        when(tideFetchRepository.findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(1L,
                List.of(TideFetchEntity.BACKFILL))).thenReturn(Optional.of(TideFetchEntity.builder()
                .windowFrom(LocalDateTime.of(2027, 1, 25, 0, 0)).build()));

        service().backfillTideExtremesWithOutcome(location(), null);

        assertThat(worldTides.requestCount()).isEqualTo(5);
    }

    @Test
    @DisplayName("history ends at the UTC day, not the British one: at 23:30 UTC in summer nothing is missing")
    void backfillUsesTheUtcDayInSummer() {
        LocalDateTime utcToday = LocalDateTime.of(2027, 6, 15, 0, 0);
        stored(utcToday.minusDays(400), utcToday);

        service("2027-06-15T23:30:00Z").backfillTideExtremesWithOutcome(location(), null);

        assertThat(worldTides.requestCount()).isZero();
    }

    @ParameterizedTest(name = "a gap of 9 h and {0} s: {1} request(s)")
    @CsvSource({"0, 0", "1, 1"})
    @DisplayName("nine hours between two stored tides is complete, a second more is not")
    void gapOfExactlyNineHours(int seconds, int requests) {
        LocalDateTime before = TODAY.minusDays(100);
        stored(TODAY.minusDays(400), before);
        stored(before.minusHours(6).plusHours(9).plusSeconds(seconds), TODAY);

        service().backfillTideExtremesWithOutcome(location(), null);

        assertThat(worldTides.requestCount()).isEqualTo(requests);
    }

    @ParameterizedTest(name = "last tide 9 h and {0} s before the horizon: {1} request(s)")
    @CsvSource({"0, 0", "1, 1"})
    @DisplayName("stored tides reach the horizon when the last is within nine hours of it")
    void lastTideNineHoursShortOfTheHorizon(int seconds, int requests) {
        stored(TODAY, HORIZON.minusHours(12), TODAY.minusDays(1));
        store.add(HORIZON.minusHours(9).minusSeconds(seconds), TideExtremeType.LOW, TODAY.minusDays(1));

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(worldTides.requestCount()).isEqualTo(requests);
    }

    @ParameterizedTest(name = "stored tide 3 h and {0} s before the answer's first: kept {1}")
    @CsvSource({"0, false", "1, true"})
    @DisplayName("a stored tide exactly three hours from an answered one is the same turn and is replaced")
    void threeHoursIsTheSameTideWhenReplacing(int seconds, boolean kept) {
        LocalDateTime old = TODAY.plusHours(9).minusSeconds(seconds);
        store.add(old, TideExtremeType.LOW, TODAY.minusDays(1));
        worldTides.answer(uri -> answer(TODAY.plusHours(12), HORIZON));

        service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(store.times().contains(old)).isEqualTo(kept);
    }

    @ParameterizedTest(name = "stored tide 3 h and {0} s after the fetched one: fetched one stored {1}")
    @CsvSource({"0, false", "1, true"})
    @DisplayName("a backfilled tide exactly three hours from a stored one is the same turn and is not added")
    void threeHoursIsTheSameTideWhenBackfilling(int seconds, boolean added) {
        LocalDateTime yearAgo = TODAY.minusYears(1);
        store.add(yearAgo.plusHours(3).plusSeconds(seconds), TideExtremeType.LOW, TODAY.minusDays(1));

        service().backfillTideExtremesWithOutcome(location(), null);

        assertThat(store.times().contains(yearAgo)).isEqualTo(added);
    }

    /** The last successful forward fetch asked about another latitude: the tide point has moved since. */
    private void movedFrom(double latitude) {
        when(tideFetchRepository.findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(1L,
                FORWARD)).thenReturn(Optional.of(requested(latitude)));
    }

    private static TideFetchEntity requested(double latitude) {
        return TideFetchEntity.builder().requestLat(latitude).requestLng(-2.0).build();
    }

    private static org.springframework.test.web.client.ResponseCreator answer(LocalDateTime from,
            LocalDateTime to) {
        return FakeWorldTides.json("{\"status\":200,\"extremes\":[" + entries(from, to) + "]}");
    }

    private static String entries(LocalDateTime from, LocalDateTime to) {
        return everySixHours(from, to).stream()
                .map(t -> "{\"dt\":" + t.toEpochSecond(ZoneOffset.UTC) + ",\"height\":1,\"type\":\""
                        + (java.time.Duration.between(TODAY, t).toHours() % 12 == 0 ? "High" : "Low") + "\"}")
                .collect(Collectors.joining(","));
    }
}
