package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.AlmanacKind;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.model.comingup.ComingUpDayRange;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import com.gregochr.goldenhour.model.comingup.ComingUpResponse;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.comingup.ComingUpAssembler;
import com.gregochr.goldenhour.service.comingup.ComingUpScoringProperties;
import com.gregochr.goldenhour.service.comingup.DailyRangeHistory;
import com.gregochr.goldenhour.service.comingup.TideRunPeakHistory;
import com.gregochr.solarutils.MoonriseMoonsetCalculator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

/**
 * A "Coming up" tide read that throws costs only what that read supplied: the feed is still served,
 * the other entries are untouched, and {@link AlmanacService} never puts the thinner feed over a
 * complete one.
 */
@ExtendWith(MockitoExtension.class)
class ComingUpDegradedFeedTest {

    private static final LocalDate DAY = LocalDate.of(2027, 9, 10);
    private static final LocalDate END = DAY.plusDays(1);
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2027-09-10T12:00:00Z"), ZoneOffset.UTC);
    private static final LocationEntity SEAHAM =
            LocationEntity.builder().id(1L).name("Seaham").lat(54.84).lon(-1.33).build();
    private static final List<LocationEntity> ROSTER = List.of(SEAHAM);
    private static final List<LocalDate> RUN_DATES = List.of(DAY, END);

    /** Every read the assembler makes, each able to be broken on its own. */
    private enum Read {
        ROSTER, PEAK, BARS, YEAR, STATS, HISTORY
    }

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private TideRunBuilder tideRunBuilder;

    @Mock
    private TideRunPeakHistory tideRunPeakHistory;

    @Mock
    private DailyRangeHistory dailyRangeHistory;

    @Mock
    private TideService tideService;

    private final Set<Read> broken = EnumSet.noneOf(Read.class);
    private boolean sourceDown;
    private int sourceCalls;
    private LocalDate runStart = DAY;
    /** Runs once inside the next source call, standing in for whatever happens during a slow build. */
    private Runnable duringBuild;
    /** Runs on the given clock read from now: a reader's second is after it looked at the slot. */
    private Runnable betweenLookAndClaim;
    private int clockReads;
    private final List<AlmanacEvent> extraEvents = new ArrayList<>();
    private Instant now = CLOCK.instant();
    private final Clock clock = new Clock() {
        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            if (clockReads > 0 && --clockReads == 0) {
                betweenLookAndClaim.run();
            }
            return now;
        }
    };
    private AlmanacService service;
    private ListAppender<ILoggingEvent> logs;

    @BeforeEach
    void setUp() {
        AlmanacSource meteors = (f, t) -> List.of(event("meteor", DAY.plusDays(5), DAY.plusDays(5), Map.of()),
                event("equinox", DAY.plusDays(13), DAY.plusDays(13), Map.of()));
        AlmanacSource tides = (f, t) -> {
            sourceCalls++;
            Runnable hook = duringBuild;
            duringBuild = null;
            if (hook != null) {
                hook.run();
            }
            if (sourceDown) {
                throw new IllegalStateException("source down");
            }
            List<AlmanacEvent> events = new ArrayList<>(extraEvents);
            events.removeIf(extra -> extra.startDate().isAfter(t));
            events.add(event("spring-tide", runStart, runStart.plusDays(1),
                    Map.of("range", "4.9 m", "rangeAnomaly", "+1.6")));
            return events;
        };
        service = new AlmanacService(List.of(meteors, tides), clock, new ComingUpAssembler(locationRepository,
                tideRunBuilder, tideRunPeakHistory, dailyRangeHistory, tideService, new ComingUpScoringProperties(),
                new MoonriseMoonsetCalculator()));
        logs = new ListAppender<>();
        logs.start();
        ((Logger) LoggerFactory.getLogger(ComingUpAssembler.class)).addAppender(logs);
    }

    @AfterEach
    void tearDown() {
        ((Logger) LoggerFactory.getLogger(ComingUpAssembler.class)).detachAppender(logs);
    }

    @ParameterizedTest
    @EnumSource(Read.class)
    @DisplayName("cold: the feed is served thinner, the other entries are exactly as usual, one warning")
    void coldDegraded(Read read) {
        stubHealthyRunThenBroken(read);
        ComingUpResponse healthy = service.getFeed();
        service.evict();
        logs.list.clear();
        broken.add(read);

        ComingUpResponse feed = service.getFeed();

        assertThat(feed.degraded()).isTrue();
        assertThat(others(feed)).hasSize(2).isEqualTo(others(healthy));
        assertThat(tide(feed)).isNotEqualTo(tide(healthy));
        assertThat(logs.list).extracting(ILoggingEvent::getLevel).containsExactly(Level.WARN);
    }

    @ParameterizedTest
    @EnumSource(Read.class)
    @DisplayName("warm: a refresh with a failed read keeps the complete feed; the next good one replaces it")
    void warmKeepsThenRecovers(Read read) {
        stubHealthyRunThenBroken(read);
        ComingUpResponse complete = service.getFeed();
        broken.add(read);

        assertThat(service.refresh()).isFalse();
        assertThat(service.getFeed()).isSameAs(complete);

        broken.clear();
        assertThat(service.refresh()).isTrue();
        assertThat(service.getFeed()).isNotSameAs(complete).isEqualTo(complete);
    }

    @ParameterizedTest
    @EnumSource(Read.class)
    @DisplayName("cold: a degraded feed is rebuilt whole by the next refresh")
    void coldRecovers(Read read) {
        stubHealthyRunThenBroken(read);
        broken.add(read);
        assertThat(service.refresh()).isTrue();
        assertThat(service.getFeed().degraded()).isTrue();

        broken.clear();
        assertThat(service.refresh()).isTrue();

        assertThat(service.getFeed().degraded()).isFalse();
        assertThat(tide(service.getFeed()).tide()).isNotNull();
    }

    @Test
    @DisplayName("a failed peak read leaves the run on the no-derivable-peak path")
    void peakShape() {
        stubUpToPeak();
        broken.add(Read.PEAK);

        ComingUpEntry run = tide(service.getFeed());

        assertThat(run.metric()).isNull();
        assertThat(run.tide()).isNull();
        assertThat(run.dayRanges()).isEmpty();
        assertThat(run.interim()).isTrue();
        assertThat(run.meta()).containsEntry("rangeAnomaly", "+1.6");
    }

    @ParameterizedTest
    @EnumSource(value = Read.class, names = {"STATS", "HISTORY"})
    @DisplayName("a failed statistics or history read leaves an interim run with its metric and bars")
    void statsAndHistoryShape(Read read) {
        if (read == Read.STATS) {
            stubUpToStats();
        } else {
            stubHealthyRun();
        }
        broken.add(read);

        ComingUpEntry run = tide(service.getFeed());

        assertThat(run.metric()).isEqualTo("4.9 m");
        assertThat(run.dayRanges()).extracting(ComingUpDayRange::rangeMetres).containsExactly(4.0, 4.9);
        assertThat(run.interim()).isTrue();
        assertThat(run.tide()).isNull();
        assertThat(run.meta()).containsEntry("rangeAnomaly", "+1.6");
    }

    @Test
    @DisplayName("two reads failing at once: two warnings, the feed served, a complete one still kept")
    void twoAtOnce() {
        stubHealthyRun();
        ComingUpResponse complete = service.getFeed();
        broken.addAll(EnumSet.of(Read.BARS, Read.STATS));
        logs.list.clear();

        assertThat(service.refresh()).isFalse();
        assertThat(service.getFeed()).isSameAs(complete);
        assertThat(logs.list).hasSize(2);
        service.evict();
        assertThat(service.getFeed().entries()).hasSize(3);
    }

    @Test
    @DisplayName("a missing source is worse than a thin read: it cannot replace one, and is replaced by one")
    void sourceFailureRanksBelowThinRead() {
        stubUpToStats();
        broken.add(Read.STATS);
        service.refresh();
        ComingUpResponse thin = service.getFeed();

        broken.clear();
        sourceDown = true;
        assertThat(service.refresh()).isFalse();
        assertThat(service.getFeed()).isSameAs(thin);

        service.evict();
        assertThat(service.refresh()).isTrue();
        assertThat(service.getFeed().entries()).hasSize(2);
        sourceDown = false;
        broken.add(Read.STATS);
        assertThat(service.refresh()).isTrue();
        assertThat(service.getFeed().entries()).hasSize(3);
    }

    @Test
    @DisplayName("a reader asking for another length is answered thin without losing the complete feed")
    void otherLengthDoesNotEvictTheCompleteFeed() {
        stubHealthyRun();
        extraEvents.add(event("supermoon", DAY.plusDays(40), DAY.plusDays(40), Map.of()));
        ComingUpResponse complete = service.getFeed();
        broken.add(Read.STATS);

        assertThat(service.getFeed(30).degraded()).isTrue();

        assertThat(service.getFeed()).isSameAs(complete);
    }

    @Test
    @DisplayName("a complete feed kept for today is not kept past midnight")
    void aCompleteFeedStillAges() {
        stubHealthyRun();
        stubYear(END);
        service.getFeed();
        now = now.plusSeconds(86_400);
        broken.add(Read.STATS);

        assertThat(service.refresh()).isTrue();

        assertThat(service.getFeed().builtFor()).isEqualTo(END);
    }

    @Test
    @DisplayName("the degraded mark is not part of the wire shape")
    void degradedIsNotSerialised() {
        stubUpToStats();
        broken.add(Read.STATS);

        String json = JsonMapper.builder().build().writeValueAsString(service.getFeed());

        assertThat(json).contains("\"entries\"").doesNotContain("degraded");
        assertThat(service.getFeed().withEntries(List.of()).degraded()).isTrue();
    }

    @Test
    @DisplayName("an Error from a read is not swallowed")
    void errorPropagates() {
        stubUpToYear();
        org.mockito.Mockito.doThrow(new AssertionError("fatal")).when(tideService).getTideStats(1L);

        assertThatThrownBy(service::getFeed).isInstanceOf(AssertionError.class).hasMessage("fatal");
    }

    private static Map<LocalDate, Double> ranges() {
        Map<LocalDate, Double> out = new LinkedHashMap<>();
        out.put(DAY, 4.0);
        out.put(END, 4.9);
        return out;
    }

    @Test
    @DisplayName("a thin feed is served for five minutes, then the next reader rebuilds it")
    void thinFeedExpires() {
        stubHealthyRun();
        broken.add(Read.STATS);
        ComingUpResponse thin = service.getFeed();
        broken.clear();

        after(Duration.ofMinutes(5));
        assertThat(service.getFeed()).isSameAs(thin);
        assertThat(sourceCalls).isEqualTo(1);

        after(Duration.ofSeconds(1));
        assertThat(service.getFeed().degraded()).isFalse();
    }

    @Test
    @DisplayName("a feed short of a source expires too")
    void sourceShortFeedExpires() {
        stubHealthyRun();
        sourceDown = true;
        assertThat(service.getFeed().entries()).hasSize(2);
        sourceDown = false;

        after(Duration.ofMinutes(6));

        assertThat(service.getFeed().entries()).hasSize(3);
    }

    @Test
    @DisplayName("a complete feed does not expire")
    void completeFeedDoesNotExpire() {
        stubHealthyRun();
        ComingUpResponse complete = service.getFeed();

        after(Duration.ofHours(6));

        assertThat(service.getFeed()).isSameAs(complete);
        assertThat(sourceCalls).isEqualTo(1);
    }

    @Test
    @DisplayName("a thinner rebuild does not replace the standing thin feed, and restarts its five minutes")
    void thinnerRebuildKeepsTheStandingFeed() {
        stubUpToStats();
        broken.add(Read.STATS);
        ComingUpResponse thin = service.getFeed();
        sourceDown = true;
        after(Duration.ofMinutes(6));

        assertThat(service.getFeed()).isSameAs(thin);
        assertThat(service.getFeed()).isSameAs(thin);
        assertThat(sourceCalls).isEqualTo(2);
    }

    @Test
    @DisplayName("a thinner refresh that keeps the standing thin feed restarts its five minutes")
    void thinnerRefreshRestartsTheClock() {
        stubUpToStats();
        broken.add(Read.STATS);
        ComingUpResponse thin = service.getFeed();
        sourceDown = true;
        after(Duration.ofMinutes(6));
        assertThat(service.refresh()).isFalse();

        assertThat(service.getFeed()).isSameAs(thin);
        assertThat(sourceCalls).isEqualTo(2);
    }

    @Test
    @DisplayName("an equally thin newer feed replaces a thin one")
    void equallyThinNewerFeedReplaces() {
        stubUpToStats();
        broken.add(Read.STATS);
        ComingUpResponse older = service.getFeed();

        assertThat(service.refresh()).isTrue();

        assertThat(service.getFeed()).isNotSameAs(older);
    }

    @Test
    @DisplayName("when only reads failed, new dates from the sources are served rather than held back")
    void newDatesAreServedDespiteAFailedRead() {
        stubHealthyRun();
        service.getFeed();
        extraEvents.add(event("supermoon", DAY.plusDays(20), DAY.plusDays(20), Map.of()));
        broken.add(Read.STATS);

        assertThat(service.refresh()).isTrue();

        assertThat(service.getFeed().entries()).hasSize(4);
    }

    @Test
    @DisplayName("a complete feed for fewer days does not keep a thin longer one out of the cache")
    void shorterFeedDoesNotBlockALongerOne() {
        stubHealthyRun();
        service.getFeed(1);
        broken.add(Read.STATS);

        ComingUpResponse thin = service.getFeed();

        assertThat(service.getFeed()).isSameAs(thin);
        assertThat(sourceCalls).isEqualTo(2);
    }

    @Test
    @DisplayName("a failing request for another length leaves the complete default feed standing")
    void aFailingLongRequestLeavesTheDefaultFeed() {
        stubHealthyRun();
        ComingUpResponse complete = service.getFeed();
        broken.add(Read.STATS);

        assertThat(service.getFeed(365).degraded()).isTrue();

        assertThat(service.getFeed()).isSameAs(complete);
        assertThat(sourceCalls).isEqualTo(2);
    }

    @Test
    @DisplayName("a complete feed of another length does not keep a thin default one out of its own slot")
    void aCompleteLongFeedLeavesTheDefaultSlot() {
        stubHealthyRun();
        ComingUpResponse complete = service.getFeed(365);
        broken.add(Read.STATS);

        ComingUpResponse thin = service.getFeed();

        assertThat(service.getFeed()).isSameAs(thin);
        assertThat(service.getFeed(365)).isSameAs(complete);
        assertThat(sourceCalls).isEqualTo(2);
    }

    @Test
    @DisplayName("within the second slot a different length simply replaces")
    void anotherLengthReplacesInTheSecondSlot() {
        stubHealthyRun();
        service.getFeed(30);
        broken.add(Read.STATS);

        ComingUpResponse thin = service.getFeed(45);

        assertThat(service.getFeed(45)).isSameAs(thin);
        assertThat(sourceCalls).isEqualTo(2);
    }

    @Test
    @DisplayName("a run moved by a day is a different feed, though the event count is the same")
    void aMovedRunIsServed() {
        stubHealthyRun();
        stubPeakWithoutRoster(List.of(DAY.plusDays(1), DAY.plusDays(2)));
        service.getFeed();
        runStart = DAY.plusDays(1);
        broken.add(Read.ROSTER);

        assertThat(service.refresh()).isTrue();

        assertThat(tide(service.getFeed()).startDate()).isEqualTo(DAY.plusDays(1));
    }

    @Test
    @DisplayName("a refresh that lands during a reader's rebuild is not overwritten by it")
    void refreshDuringARebuildWins() {
        stubHealthyRun();
        broken.add(Read.STATS);
        service.getFeed();
        after(Duration.ofMinutes(6));
        duringBuild = () -> {
            broken.clear();
            service.refresh();
            broken.add(Read.STATS);
        };

        service.getFeed();

        assertThat(service.getFeed().degraded()).isFalse();
    }

    @Test
    @DisplayName("twenty readers at expiry make one build; the rest are answered from the standing feed")
    void oneBuildAtExpiry() throws Exception {
        stubUpToStats();
        broken.add(Read.STATS);
        ComingUpResponse thin = service.getFeed();
        after(Duration.ofMinutes(6));
        CountDownLatch release = new CountDownLatch(1);
        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch answered = new CountDownLatch(19);
        duringBuild = () -> await(release);
        ExecutorService pool = Executors.newFixedThreadPool(20);
        try {
            List<Future<ComingUpResponse>> readers = IntStream.range(0, 20).mapToObj(i -> pool.submit(() -> {
                await(start);
                ComingUpResponse response = service.getFeed();
                answered.countDown();
                return response;
            })).toList();
            start.countDown();

            assertThat(answered.await(10, TimeUnit.SECONDS)).isTrue();
            release.countDown();
            for (Future<ComingUpResponse> reader : readers) {
                reader.get(10, TimeUnit.SECONDS);
            }
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
        assertThat(sourceCalls).isEqualTo(2);
        assertThat(thin.degraded()).isTrue();
    }

    @Test
    @DisplayName("a reader who loses the claim is answered from the standing feed and builds nothing")
    void theLoserOfTheClaimGetsTheStandingFeed() {
        stubHealthyRun();
        broken.add(Read.STATS);
        ComingUpResponse thin = service.getFeed();
        broken.clear();
        after(Duration.ofMinutes(6));
        betweenLookAndClaim = () -> service.getFeed();
        clockReads = 2;

        assertThat(service.getFeed()).isSameAs(thin);

        assertThat(sourceCalls).isEqualTo(2);
        assertThat(service.getFeed().degraded()).isFalse();
    }

    @Test
    @DisplayName("a rebuild that throws holds readers on the standing feed for one interval only")
    void aThrowingRebuildIsRetriedAfterOneInterval() {
        stubHealthyRun();
        broken.add(Read.STATS);
        ComingUpResponse thin = service.getFeed();
        after(Duration.ofMinutes(6));
        duringBuild = () -> {
            throw new AssertionError("fatal");
        };
        assertThatThrownBy(service::getFeed).isInstanceOf(AssertionError.class);
        broken.clear();

        assertThat(service.getFeed()).isSameAs(thin);
        after(Duration.ofMinutes(6));
        assertThat(service.getFeed().degraded()).isFalse();
    }

    @Test
    @DisplayName("a build slower than the retry interval is not stored already expired")
    void aSlowBuildIsStampedWhenItEnds() {
        stubUpToStats();
        broken.add(Read.STATS);
        duringBuild = () -> after(Duration.ofMinutes(6));
        ComingUpResponse thin = service.getFeed();

        assertThat(service.getFeed()).isSameAs(thin);
        assertThat(sourceCalls).isEqualTo(1);
    }

    @Test
    @DisplayName("a clock stepping back does not hold a thin feed for longer")
    void aClockSteppingBackStillExpires() {
        stubHealthyRun();
        broken.add(Read.STATS);
        service.getFeed();
        broken.clear();

        after(Duration.ofHours(-1));

        assertThat(service.getFeed().degraded()).isFalse();
    }

    // ── strict stubs, by how far a build gets; a test names the furthest one any of its builds reaches ──

    private void stubRosterRead() {
        when(locationRepository.findCoastalLocations()).thenAnswer(i -> answer(Read.ROSTER, () -> ROSTER));
    }

    private void stubUpToPeak() {
        stubRosterRead();
        when(tideRunBuilder.peakRange(RUN_DATES, ROSTER)).thenAnswer(i -> answer(Read.PEAK,
                () -> Optional.of(new TideRunBuilder.RunPeak(SEAHAM, 4.9))));
    }

    private void stubUpToYear() {
        stubUpToPeak();
        when(tideRunBuilder.dailyRangesAt(SEAHAM, RUN_DATES))
                .thenAnswer(i -> answer(Read.BARS, ComingUpDegradedFeedTest::ranges));
        stubYear(DAY);
    }

    private void stubYear(LocalDate builtFor) {
        when(dailyRangeHistory.sampleFor(SEAHAM, builtFor)).thenAnswer(i -> answer(Read.YEAR,
                () -> new DailyRangeHistory.YearSample(365, 3.5, List.of(3.0, 4.0, 4.9), true)));
    }

    private void stubUpToStats() {
        stubUpToYear();
        when(tideService.getTideStats(1L)).thenAnswer(i -> answer(Read.STATS,
                () -> Optional.of(new TideStats(null, null, null, null, 800L, new BigDecimal("3.3"), null, null,
                        null, 0L, null, null, null, 0L))));
    }

    private void stubHealthyRun() {
        stubUpToStats();
        when(tideRunPeakHistory.peakRanges(SEAHAM, ROSTER, DAY, DAY)).thenAnswer(i -> answer(Read.HISTORY,
                () -> IntStream.range(0, 80).mapToObj(n -> 3.0).toList()));
    }

    /** What an unreadable roster leads to: the run's peak asked of no locations, which finds none. */
    private void stubPeakWithoutRoster(List<LocalDate> runDates) {
        when(tideRunBuilder.peakRange(runDates, List.of())).thenReturn(Optional.empty());
    }

    /** A healthy run that the given read then breaks. */
    private void stubHealthyRunThenBroken(Read read) {
        stubHealthyRun();
        if (read == Read.ROSTER) {
            stubPeakWithoutRoster(RUN_DATES);
        }
    }

    private static void await(CountDownLatch latch) {
        try {
            if (!latch.await(20, TimeUnit.SECONDS)) {
                throw new IllegalStateException("latch never released");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    private void after(Duration time) {
        now = now.plus(time);
    }

    private Object answer(Read read, Supplier<Object> healthy) {
        if (broken.contains(read)) {
            throw new IllegalStateException(read + " down");
        }
        return healthy.get();
    }

    private static List<ComingUpEntry> others(ComingUpResponse feed) {
        return feed.entries().stream().filter(e -> !"spring-tide".equals(e.type())).toList();
    }

    private static ComingUpEntry tide(ComingUpResponse feed) {
        return feed.entries().stream().filter(e -> "spring-tide".equals(e.type())).findFirst().orElseThrow();
    }

    private static AlmanacEvent event(String type, LocalDate start, LocalDate end, Map<String, String> meta) {
        return new AlmanacEvent(start, end, AlmanacKind.ALMANAC, type, type, "detail", meta, List.of());
    }
}
