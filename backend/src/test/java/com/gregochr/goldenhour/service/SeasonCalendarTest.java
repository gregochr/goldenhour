package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationSeasonEntity;
import com.gregochr.goldenhour.entity.LocationSeasonId;
import com.gregochr.goldenhour.entity.SeasonEntity;
import com.gregochr.goldenhour.model.PlaceSeason;
import com.gregochr.goldenhour.model.SeasonDto;
import com.gregochr.goldenhour.model.SeasonWindow;
import com.gregochr.goldenhour.repository.LocationSeasonRepository;
import com.gregochr.goldenhour.repository.SeasonRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** {@link SeasonCalendar}: what is served, what is on at a place, and when the snapshot is read again. */
@ExtendWith(MockitoExtension.class)
class SeasonCalendarTest {

    /** 23:30 UTC on 3 August is 4 August in London. */
    private static final Instant NOW = Instant.parse("2026-08-03T23:30:00Z");

    @Mock
    private SeasonRepository seasons;

    @Mock
    private LocationSeasonRepository links;

    private final ServedBriefingEpoch epoch = new ServedBriefingEpoch();
    private final MovableClock clock = new MovableClock(NOW);
    private SeasonCalendar calendar;

    /** A clock the test moves. */
    private static final class MovableClock extends Clock {
        private Instant now;

        private MovableClock(Instant now) {
            this.now = now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return Clock.fixed(now, zone);
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @BeforeEach
    void setUp() {
        calendar = new SeasonCalendar(seasons, links, epoch, clock);
    }

    private static SeasonEntity season(long id, String code, String start, String end) {
        return SeasonEntity.builder().id(id).code(code).label("Label " + code).icon("flower").startDay(start)
                .endDay(end).build();
    }

    private static LocationSeasonEntity link(long location, long season, String note) {
        return new LocationSeasonEntity(new LocationSeasonId(location, season), note);
    }

    private static SeasonWindow dates(String from, String to) {
        return new SeasonWindow(LocalDate.parse(from), LocalDate.parse(to), false);
    }

    private static SeasonWindow out(String from, String to) {
        return new SeasonWindow(LocalDate.parse(from), LocalDate.parse(to), true);
    }

    private void rows(List<SeasonEntity> rows, List<LocationSeasonEntity> linkRows, Long... withPlaces) {
        when(seasons.findAll()).thenReturn(rows);
        when(links.findAll()).thenReturn(linkRows);
        when(links.findSeasonIdsWithEnabledPlaces()).thenReturn(List.of(withPlaces));
    }

    @Test
    @DisplayName("served: enabled seasons with an enabled place, by start day, with this year's report on this year")
    void servedList() {
        SeasonEntity heather = season(1, "heather", "08-10", "09-15");
        heather.setOutOn(LocalDate.of(2026, 8, 4));
        SeasonEntity early = season(2, "early", "03-01", "03-31");
        SeasonEntity off = season(3, "off", "04-01", "04-30");
        off.setEnabled(false);
        SeasonEntity noPlaces = season(4, "empty", "05-01", "05-31");
        rows(List.of(heather, early, off, noPlaces), List.of(), 1L, 2L, 3L);

        List<SeasonDto> served = calendar.served();

        assertThat(served).extracting(SeasonDto::code).containsExactly("early", "heather");
        assertThat(served.get(1)).isEqualTo(new SeasonDto("heather", "Label heather", "flower",
                "Mid-August to mid-September", "Began on 4 August this year",
                List.of(out("2026-08-04", "2026-09-15"), dates("2027-08-10", "2027-09-15"))));
        assertThat(served.get(0).reported()).isNull();
    }

    @Test
    @DisplayName("a report from another year, or one already over, is not worded")
    void staleReports() {
        SeasonEntity last = season(1, "last", "08-10", "09-15");
        last.setOutOn(LocalDate.of(2025, 8, 4));
        SeasonEntity over = season(2, "over", "08-11", "09-15");
        over.setOutOn(LocalDate.of(2026, 7, 20));
        over.setOverOn(LocalDate.of(2026, 8, 4));
        rows(List.of(last, over), List.of(), 1L, 2L);

        assertThat(calendar.served()).extracting(SeasonDto::reported).containsExactly(null, null);
    }

    @Test
    @DisplayName("a stored report far from the usual dates is neither worded nor applied")
    void farReportNotServed() {
        SeasonEntity far = season(1, "far", "08-10", "09-15");
        far.setOutOn(LocalDate.of(2026, 3, 1));
        rows(List.of(far), List.of(), 1L);

        SeasonDto served = calendar.served().getFirst();

        assertThat(served.reported()).isNull();
        assertThat(served.windows()).containsExactly(dates("2026-08-10", "2026-09-15"),
                dates("2027-08-10", "2027-09-15"));
    }

    @Test
    @DisplayName("an unreadable row is skipped and the rest are served")
    void unreadableRowSkipped() {
        rows(List.of(season(1, "bad", "13-01", "13-02"), season(2, "backwards", "09-01", "08-01"),
                season(3, "good", "08-01", "08-31")), List.of(), 1L, 2L, 3L);

        assertThat(calendar.served()).extracting(SeasonDto::code).containsExactly("good");
        assertThat(calendar.window("bad", 2026)).isEmpty();
    }

    @Test
    @DisplayName("on at a place: linked, enabled and inside the window; the roster keeps switched-off links")
    void atAPlace() {
        SeasonEntity bloom = season(1, "bloom", "08-01", "08-31");
        SeasonEntity later = season(2, "later", "09-01", "09-30");
        SeasonEntity off = season(3, "off", "08-02", "08-31");
        off.setEnabled(false);
        rows(List.of(bloom, later, off), List.of(link(7, 1, "Above Example Farm"), link(7, 2, null),
                link(7, 3, null), link(8, 2, null)));

        assertThat(calendar.at(7L, LocalDate.of(2026, 8, 31)))
                .containsExactly(new PlaceSeason("bloom", "Above Example Farm"));
        assertThat(calendar.at(7L, LocalDate.of(2026, 9, 1))).containsExactly(new PlaceSeason("later", null));
        assertThat(calendar.at(9L, LocalDate.of(2026, 9, 1))).isEmpty();
        assertThat(calendar.byLocation().get(7L)).extracting(PlaceSeason::code)
                .containsExactly("bloom", "off", "later");
        assertThat(calendar.window("bloom", 2027)).contains(dates("2027-08-01", "2027-08-31"));
        assertThat(calendar.window("none", 2027)).isEmpty();
    }

    @Test
    @DisplayName("one snapshot is kept until just short of the expiry, then read again")
    void expiry() {
        rows(List.of(), List.of());

        calendar.served();
        clock.now = NOW.plus(SeasonCalendar.TTL).minusMillis(1);
        calendar.served();
        verify(seasons, times(1)).findAll();

        clock.now = NOW.plus(SeasonCalendar.TTL);
        calendar.served();
        verify(seasons, times(2)).findAll();
    }

    @Test
    @DisplayName("a clock moved back further than the expiry reads again")
    void rewoundClock() {
        rows(List.of(), List.of());

        calendar.served();
        clock.now = NOW.minus(Duration.ofDays(1));
        calendar.served();

        verify(seasons, times(2)).findAll();
    }

    @Test
    @DisplayName("a write outside a transaction is seen at once and bumps the served epoch")
    void invalidateNow() {
        rows(List.of(), List.of());
        calendar.served();
        long before = epoch.current();

        calendar.invalidate();
        calendar.served();

        verify(seasons, times(2)).findAll();
        assertThat(epoch.current()).isEqualTo(before + 1);
    }

    @Test
    @DisplayName("inside a transaction nothing is read again until the commit")
    void invalidateAfterCommit() {
        rows(List.of(), List.of());
        calendar.served();
        TransactionSynchronizationManager.initSynchronization();
        TransactionSynchronizationManager.setActualTransactionActive(true);
        try {
            calendar.invalidate();
            calendar.served();
            verify(seasons, times(1)).findAll();

            TransactionSynchronizationManager.getSynchronizations()
                    .forEach(TransactionSynchronization::afterCommit);
            calendar.served();
            verify(seasons, times(2)).findAll();
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
            TransactionSynchronizationManager.setActualTransactionActive(false);
        }
    }

    @Test
    @DisplayName("synchronisation without a transaction is not waited for")
    void invalidateWithoutTransaction() {
        rows(List.of(), List.of());
        calendar.served();
        TransactionSynchronizationManager.initSynchronization();
        try {
            calendar.invalidate();
            calendar.served();
            verify(seasons, times(2)).findAll();
        } finally {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    @DisplayName("over last year, or later this year, does not hide this year's report")
    void reportStandsUntilOver() {
        SeasonEntity lastYear = season(1, "a", "08-01", "08-31");
        lastYear.setOutOn(LocalDate.of(2026, 8, 1));
        lastYear.setOverOn(LocalDate.of(2025, 8, 20));
        SeasonEntity tomorrow = season(2, "b", "08-01", "08-31");
        tomorrow.setOutOn(LocalDate.of(2026, 8, 1));
        tomorrow.setOverOn(LocalDate.of(2026, 8, 5));
        rows(List.of(tomorrow, lastYear), List.of(), 1L, 2L);

        List<SeasonDto> served = calendar.served();

        assertThat(served).extracting(SeasonDto::code).containsExactly("a", "b");
        assertThat(served).extracting(SeasonDto::reported)
                .containsExactly("Began on 1 August this year", "Began on 1 August this year");
    }

    @Test
    @DisplayName("a row with a missing day, code, label or icon is unreadable")
    void missingFields() {
        SeasonEntity noStart = season(1, "s", "08-01", "08-31");
        noStart.setStartDay(null);
        SeasonEntity noEnd = season(2, "e", "08-01", "08-31");
        noEnd.setEndDay(null);
        SeasonEntity noCode = season(3, "c", "08-01", "08-31");
        noCode.setCode(null);
        SeasonEntity noLabel = season(4, "l", "08-01", "08-31");
        noLabel.setLabel(null);
        SeasonEntity noIcon = season(5, "i", "08-01", "08-31");
        noIcon.setIcon(null);
        rows(List.of(noStart, noEnd, noCode, noLabel, noIcon), List.of(), 1L, 2L, 3L, 4L, 5L);

        assertThat(calendar.served()).isEmpty();
    }

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {
        "2026-08-05,null",
        "2026-08-04,Began on 4 August this year",
        "2026-08-03,Began on 3 August this year",
    })
    @DisplayName("a report is worded on its day and after, never before it (today is 4 August in London)")
    void reportedOnlyOnceTheDayArrives(LocalDate outOn, String expected) {
        SeasonEntity bloom = season(1, "bloom", "08-10", "09-15");
        bloom.setOutOn(outOn);
        rows(List.of(bloom), List.of(), 1L);

        assertThat(calendar.served()).extracting(SeasonDto::reported).containsExactly(expected);
    }

    @ParameterizedTest
    @CsvSource({
        "2026-12-31T12:00:00Z,Began on 28 December this year",
        "2027-01-01T12:00:00Z,Began on 28 December",
    })
    @DisplayName("a late December report on a January season is one window, still reported in the new year")
    void reportAcrossNewYear(Instant now, String reported) {
        clock.now = now;
        SeasonEntity early = season(1, "early", "01-20", "02-28");
        early.setOutOn(LocalDate.of(2026, 12, 28));
        rows(List.of(early), List.of(link(7, 1, null)), 1L);

        SeasonDto served = calendar.served().getFirst();

        assertThat(served.reported()).isEqualTo(reported);
        assertThat(served.windows()).filteredOn(SeasonWindow::reported)
                .containsExactly(out("2026-12-28", "2027-02-28"));
        assertThat(served.windows()).filteredOn(w -> w.start().getYear() == 2027).isEmpty();
        assertThat(calendar.at(7L, LocalDate.of(2026, 12, 28))).extracting(PlaceSeason::code)
                .containsExactly("early");
        assertThat(calendar.at(7L, LocalDate.of(2026, 12, 27))).isEmpty();
    }

    @Test
    @DisplayName("over in January keeps last December's window served until that day, and next December usual")
    void overAfterNewYear() {
        clock.now = Instant.parse("2027-01-02T12:00:00Z");
        SeasonEntity late = season(1, "late", "12-20", "12-31");
        late.setOverOn(LocalDate.of(2027, 1, 5));
        rows(List.of(late), List.of(link(7, 1, null)), 1L);

        assertThat(calendar.served().getFirst().windows()).containsExactly(
                dates("2026-12-20", "2027-01-04"), dates("2027-12-20", "2027-12-31"),
                dates("2028-12-20", "2028-12-31"));
        assertThat(calendar.at(7L, LocalDate.of(2027, 1, 4))).hasSize(1);
        assertThat(calendar.at(7L, LocalDate.of(2027, 1, 5))).isEmpty();
    }

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {
        "2027-01-03T12:00:00Z,2026-12-28,null,2026-12-28,null",
        "2027-01-03T12:00:00Z,2026-12-28,2027-01-02,null,2027-01-02",
        "2027-01-03T12:00:00Z,2026-12-28,2027-02-10,2026-12-28,2027-02-10",
        "2027-03-01T12:00:00Z,2026-12-28,null,null,null",
        "2027-01-03T12:00:00Z,2026-03-01,2026-03-02,null,null",
    })
    @DisplayName("the current reports are what Operations shows: across New Year, over, to come, and too far")
    void currentReports(Instant day, LocalDate outOn, LocalDate overOn, LocalDate currentOut, LocalDate currentOver) {
        clock.now = day;
        SeasonEntity early = season(1, "early", "01-20", "02-28");
        early.setOutOn(outOn);
        early.setOverOn(overOn);

        assertThat(calendar.currentReports(early))
                .isEqualTo(new SeasonCalendar.CurrentReports(currentOut, currentOver));
    }

    @Test
    @DisplayName("an unreadable row has no current report")
    void unreadableRowHasNoCurrentReport() {
        assertThat(calendar.currentReports(season(1, "bad", "13-01", "13-02")))
                .isEqualTo(new SeasonCalendar.CurrentReports(null, null));
    }
}
