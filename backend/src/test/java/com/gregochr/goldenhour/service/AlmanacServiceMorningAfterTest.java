package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.RewindAwareClock;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.AlmanacKind;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import com.gregochr.goldenhour.model.comingup.ComingUpResponse;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.comingup.ComingUpAssembler;
import com.gregochr.goldenhour.service.comingup.ComingUpScoringProperties;
import com.gregochr.goldenhour.service.comingup.DailyRangeHistory;
import com.gregochr.goldenhour.service.comingup.TideRunPeakHistory;
import com.gregochr.goldenhour.util.Rewind;
import com.gregochr.solarutils.LunarCalculator;
import com.gregochr.solarutils.MoonriseMoonsetCalculator;
import com.gregochr.solarutils.SolarCalculator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * A meteor shower stays listed until its best hours end ({@code meteor-morning-after-plan.md}), over the real meteor
 * source and moon gate with a pinned, movable clock.
 */
class AlmanacServiceMorningAfterTest {

    private static final LocalDate QUADRANTIDS = LocalDate.of(2027, 1, 3);

    /** Civil dawn at the gate's reference point on 4 January 2027, the end of the Quadrantids' best hours. */
    private static final Instant QUADRANTIDS_DAWN = new SolarCalculator()
            .civilDawn(54.8, -2.0, LocalDate.of(2027, 1, 4), ZoneId.of("Europe/London"))
            .atZone(ZoneId.of("Europe/London")).toInstant();

    private final SettableClock clock = new SettableClock("2027-01-03T23:59:00Z");

    private final MeteorAlmanacSource meteors = new MeteorAlmanacSource(
            new MeteorMoonGate(new LunarCalculator(), new SolarCalculator(), new MoonriseMoonsetCalculator()),
            MeteorPeakCalendars.empty());

    @AfterEach
    void clearRewind() {
        Rewind.clear();
    }

    @Test
    @DisplayName("the pinned dawn is a winter dawn, so the cases either side of it mean something")
    void dawnIsPlausible() {
        assertThat(QUADRANTIDS_DAWN).isBetween(Instant.parse("2027-01-04T07:00:00Z"),
                Instant.parse("2027-01-04T08:30:00Z"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"2027-01-03T23:59:00Z", "2027-01-04T00:01:00Z", "2027-01-04T04:00:00Z"})
    @DisplayName("the Quadrantids are listed on the evening of the 3rd and into the morning of the 4th, unchanged")
    void listedIntoTheMorning(String at) {
        clock.set(at);

        ComingUpResponse feed = service(meteors).getFeed();

        ComingUpEntry entry = quadrantids(feed);
        assertThat(entry.startDate()).isEqualTo(QUADRANTIDS);
        assertThat(entry.endDate()).isEqualTo(QUADRANTIDS);
        assertThat(entry.id()).isEqualTo("meteor:2027-01-03:2027-01-03");
    }

    @Test
    @DisplayName("listed one minute before civil dawn, gone at dawn and a minute after it")
    void leavesAtDawn() {
        clock.set(QUADRANTIDS_DAWN.minusSeconds(60));
        assertThat(titles(service(meteors).getFeed())).contains("Quadrantids");

        clock.set(QUADRANTIDS_DAWN);
        assertThat(titles(service(meteors).getFeed())).doesNotContain("Quadrantids");

        clock.set(QUADRANTIDS_DAWN.plusSeconds(60));
        assertThat(titles(service(meteors).getFeed())).doesNotContain("Quadrantids");
    }

    @Test
    @DisplayName("BST: the Perseids (01:00–04:00 UK on the 13th) leave at 03:00 UTC, not 04:00")
    void perseidsInSummerTime() {
        clock.set("2026-08-12T23:00:00Z");
        assertThat(titles(service(meteors).getFeed())).contains("Perseids");

        clock.set("2026-08-13T02:59:00Z");
        assertThat(titles(service(meteors).getFeed())).contains("Perseids");

        clock.set("2026-08-13T03:00:00Z");
        assertThat(titles(service(meteors).getFeed())).doesNotContain("Perseids");
    }

    @Test
    @DisplayName("a shower ending before midnight (the Draconids, 20:00–23:00) still leaves at midnight")
    void anEveningShowerLeavesAtMidnight() {
        clock.set("2026-10-08T22:30:00Z");
        assertThat(titles(service(meteors).getFeed())).contains("Draconids");

        clock.set("2026-10-08T23:01:00Z");
        assertThat(titles(service(meteors).getFeed())).doesNotContain("Draconids");
    }

    @Test
    @DisplayName("a shower ending at 02:00 (the Geminids) is listed at 01:59 and gone at 02:00")
    void aShowerEndingAtTwo() {
        clock.set("2026-12-15T01:59:00Z");
        assertThat(titles(service(meteors).getFeed())).contains("Geminids");

        clock.set("2026-12-15T02:00:00Z");
        assertThat(titles(service(meteors).getFeed())).doesNotContain("Geminids");
    }

    @Test
    @DisplayName("New Year: a peak on 31 December is still listed on 1 January until its hours end")
    void newYear() {
        MeteorAlmanacSource moved = new MeteorAlmanacSource(
                new MeteorMoonGate(new LunarCalculator(), new SolarCalculator(), new MoonriseMoonsetCalculator()),
                MeteorPeakCalendars.over(List.of(
                        MeteorPeakCalendars.row("QUA", 2027, LocalDate.of(2026, 12, 31), 80))));
        clock.set("2027-01-01T05:00:00Z");

        ComingUpEntry entry = quadrantids(service(moved).getFeed());

        assertThat(entry.startDate()).isEqualTo(LocalDate.of(2026, 12, 31));
    }

    @Test
    @DisplayName("every other source's entry dated yesterday is still dropped at midnight")
    void otherTypesStillLeaveAtMidnight() {
        LocalDate yesterday = QUADRANTIDS;
        AlmanacSource others = (f, t) -> List.of("eclipse", "supermoon", "equinox", "spring-tide").stream()
                .map(type -> AlmanacEvent.onDay(yesterday, AlmanacKind.ALMANAC, type, type, "d",
                        Map.of("bestHours", "04:00–dawn"), List.of()))
                .toList();
        clock.set("2027-01-04T00:01:00Z");

        assertThat(service(others).getFeed().entries()).isEmpty();
    }

    @Test
    @DisplayName("the cached feed answers until the best hours end, then is rebuilt without the shower")
    void cacheTurnsOverAtTheEnd() {
        CountingSource counter = new CountingSource();
        AlmanacService service = service(meteors, counter);
        clock.set("2027-01-04T00:01:00Z");
        ComingUpResponse early = service.getFeed();
        clock.set(QUADRANTIDS_DAWN.minusSeconds(60));
        assertThat(service.getFeed()).isSameAs(early);
        assertThat(counter.calls.get()).isEqualTo(1);

        clock.set(QUADRANTIDS_DAWN);
        ComingUpResponse after = service.getFeed();

        assertThat(titles(after)).doesNotContain("Quadrantids");
        assertThat(counter.calls.get()).isEqualTo(2);
        assertThat(service.getFeed()).isSameAs(after);
        assertThat(counter.calls.get()).isEqualTo(2);
    }

    @Test
    @DisplayName("a source down at that moment: the thinner rebuild still replaces the expired feed, and is retried "
            + "after five minutes rather than on every request")
    void failedSourceAtExpiry() {
        AtomicBoolean down = new AtomicBoolean();
        CountingSource other = new CountingSource(down);
        AlmanacService service = service(meteors, other);
        clock.set("2027-01-04T00:01:00Z");
        assertThat(titles(service.getFeed())).contains("Quadrantids");

        down.set(true);
        clock.set(QUADRANTIDS_DAWN);
        ComingUpResponse thin = service.getFeed();
        assertThat(titles(thin)).doesNotContain("Quadrantids");
        assertThat(other.calls.get()).isEqualTo(2);

        clock.set(QUADRANTIDS_DAWN.plusSeconds(60));
        assertThat(service.getFeed()).isSameAs(thin);
        assertThat(other.calls.get()).isEqualTo(2);

        clock.set(QUADRANTIDS_DAWN.plusSeconds(6 * 60));
        service.getFeed();
        assertThat(other.calls.get()).isEqualTo(3);
    }

    @Test
    @DisplayName("refresh with a failed source keeps the fuller feed before the end and replaces it from the end")
    void refreshEitherSideOfTheEnd() {
        AtomicBoolean down = new AtomicBoolean();
        AlmanacService service = service(meteors, new CountingSource(down));
        clock.set("2027-01-04T00:01:00Z");
        ComingUpResponse full = service.getFeed();
        down.set(true);

        clock.set(QUADRANTIDS_DAWN.minusSeconds(60));
        assertThat(service.refresh()).isFalse();
        assertThat(service.getFeed()).isSameAs(full);

        // Kept, and still due to leave at the same moment.
        clock.set(QUADRANTIDS_DAWN);
        assertThat(service.refresh()).isTrue();
        assertThat(titles(service.getFeed())).doesNotContain("Quadrantids");
    }

    @Test
    @DisplayName("a rebuild that fails a source before the end is not served past it: the kept feed keeps its expiry")
    void aClaimedRetryKeepsTheExpiry() {
        AtomicBoolean down = new AtomicBoolean();
        CountingSource other = new CountingSource(down);
        AlmanacService service = service(meteors, other);
        down.set(true);
        clock.set("2027-01-04T00:01:00Z");
        ComingUpResponse thin = service.getFeed();
        assertThat(titles(thin)).contains("Quadrantids");

        // The retry five minutes on is no fuller, so it replaces; the one after keeps the same expiry.
        clock.set("2027-01-04T00:07:00Z");
        ComingUpResponse retried = service.getFeed();
        assertThat(titles(retried)).contains("Quadrantids");

        clock.set(QUADRANTIDS_DAWN);
        assertThat(titles(service.getFeed())).doesNotContain("Quadrantids");
    }

    @Test
    @DisplayName("the other-length slot turns over at the same moment")
    void otherLengthSlot() {
        AlmanacService service = service(meteors);
        clock.set("2027-01-04T00:01:00Z");
        assertThat(titles(service.getFeed(30))).contains("Quadrantids");

        clock.set(QUADRANTIDS_DAWN);

        assertThat(titles(service.getFeed(30))).doesNotContain("Quadrantids");
    }

    @Test
    @DisplayName("a rewound request is judged at the rewound moment and leaves the cached feed alone")
    void rewind() {
        RewindAwareClock rewindable = new RewindAwareClock(clock);
        AlmanacService service = new AlmanacService(List.of(meteors), rewindable, assembler());
        clock.set("2027-01-10T12:00:00Z");
        ComingUpResponse live = service.getFeed();

        Rewind.set(Instant.parse("2027-01-04T00:01:00Z"));
        assertThat(titles(service.getFeed())).contains("Quadrantids");
        Rewind.set(QUADRANTIDS_DAWN.plusSeconds(60));
        assertThat(titles(service.getFeed())).doesNotContain("Quadrantids");
        Rewind.clear();

        assertThat(service.getFeed()).isSameAs(live);
    }

    private AlmanacService service(AlmanacSource... sources) {
        return new AlmanacService(List.of(sources), clock, assembler());
    }

    private static ComingUpAssembler assembler() {
        return new ComingUpAssembler(mock(LocationRepository.class), mock(TideRunBuilder.class),
                mock(TideRunPeakHistory.class), mock(DailyRangeHistory.class), mock(TideService.class),
                new ComingUpScoringProperties(), new MoonriseMoonsetCalculator());
    }

    private static List<String> titles(ComingUpResponse feed) {
        return feed.entries().stream().map(ComingUpEntry::title).toList();
    }

    private static ComingUpEntry quadrantids(ComingUpResponse feed) {
        return feed.entries().stream().filter(e -> "Quadrantids".equals(e.title())
                && e.startDate().isBefore(feed.builtFor().plusDays(1))).findFirst().orElseThrow();
    }

    /** An empty source that counts its builds and can be switched off. */
    private static final class CountingSource implements AlmanacSource {
        private final AtomicInteger calls = new AtomicInteger();
        private final AtomicBoolean down;

        CountingSource() {
            this(new AtomicBoolean());
        }

        CountingSource(AtomicBoolean down) {
            this.down = down;
        }

        @Override
        public List<AlmanacEvent> events(LocalDate from, LocalDate to) {
            calls.incrementAndGet();
            if (down.get()) {
                throw new IllegalStateException("db down");
            }
            return List.of();
        }
    }

    private static final class SettableClock extends Clock {
        private Instant now;

        SettableClock(String start) {
            set(start);
        }

        void set(String at) {
            now = Instant.parse(at);
        }

        void set(Instant at) {
            now = at;
        }

        @Override
        public Instant instant() {
            return now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return Clock.fixed(now, zone);
        }
    }
}
