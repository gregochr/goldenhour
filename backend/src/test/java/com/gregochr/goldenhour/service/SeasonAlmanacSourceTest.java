package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationSeasonEntity;
import com.gregochr.goldenhour.entity.SeasonEntity;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.AlmanacKind;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.LocationSeasonRepository;
import com.gregochr.goldenhour.repository.SeasonRepository;
import com.gregochr.goldenhour.service.comingup.ComingUpAssembler;
import com.gregochr.goldenhour.service.comingup.ComingUpScoringProperties;
import com.gregochr.goldenhour.service.comingup.DailyRangeHistory;
import com.gregochr.goldenhour.service.comingup.TideRunPeakHistory;
import com.gregochr.solarutils.MoonriseMoonsetCalculator;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Seasons in the "Coming up" feed (place-highlights-plan.md S4): a season no code has heard of is a row in the
 * repository and arrives in the feed, through the real calendar, source, assembler and service.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class SeasonAlmanacSourceTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 8, 20);

    @Mock
    private SeasonRepository seasons;

    @Mock
    private LocationSeasonRepository links;

    private Clock clock = Clock.fixed(Instant.parse("2026-08-20T12:00:00Z"), ZoneOffset.UTC);
    private final List<SeasonEntity> rows = new ArrayList<>();
    private final List<Long> withPlaces = new ArrayList<>();
    private SeasonCalendar calendar;

    private SeasonAlmanacSource source() {
        when(seasons.findAll()).thenReturn(rows);
        when(links.findAll()).thenReturn(List.<LocationSeasonEntity>of());
        when(links.findSeasonIdsWithEnabledPlaces()).thenReturn(withPlaces);
        calendar = new SeasonCalendar(seasons, links, new ServedBriefingEpoch(), clock);
        return new SeasonAlmanacSource(calendar);
    }

    private SeasonEntity row(long id, String code, String label, String start, String end) {
        SeasonEntity season = SeasonEntity.builder().id(id).code(code).label(label).icon("sprig")
                .startDay(start).endDay(end).build();
        rows.add(season);
        withPlaces.add(id);
        return season;
    }

    private List<AlmanacEvent> feed(SeasonAlmanacSource source) {
        return source.events(TODAY, TODAY.plusDays(89));
    }

    private static ComingUpAssembler assembler() {
        return new ComingUpAssembler(mock(LocationRepository.class), mock(TideRunBuilder.class),
                mock(TideRunPeakHistory.class), mock(DailyRangeHistory.class), mock(TideService.class),
                new ComingUpScoringProperties(), new MoonriseMoonsetCalculator());
    }

    @Test
    @DisplayName("a season under way is one row with its true span, saying only when it is usually at its best")
    void underWayKeepsItsTrueStart() {
        row(1, "example-bloom", "Example Bloom", "08-10", "09-15");

        assertThat(feed(source())).containsExactly(new AlmanacEvent(LocalDate.of(2026, 8, 10),
                LocalDate.of(2026, 9, 15), AlmanacKind.ALMANAC, "season", "Example Bloom",
                "Usually at its best from mid-August to mid-September.",
                Map.of("season", "example-bloom", "icon", "sprig"), List.of()));
    }

    @Test
    @DisplayName("wording follows the served words: one month, several months, part of a month")
    void wording() {
        row(1, "a", "A", "09-01", "09-30");
        row(2, "b", "B", "10-01", "11-30");
        row(3, "c", "C", "09-21", "09-30");

        assertThat(feed(source())).extracting(AlmanacEvent::detail).containsExactly(
                "Usually at its best in September.",
                "Usually at its best in late September.",
                "Usually at its best from October to November.");
    }

    @Test
    @DisplayName("reported out: the span starts that day and the row says so beside the usual dates")
    void reportedOut() {
        row(1, "example-bloom", "Example Bloom", "09-10", "09-30").setOutOn(LocalDate.of(2026, 8, 18));

        List<AlmanacEvent> year = source().events(TODAY, TODAY.plusDays(400));

        assertThat(year).extracting(AlmanacEvent::startDate, AlmanacEvent::detail).containsExactly(
                org.assertj.core.groups.Tuple.tuple(LocalDate.of(2026, 8, 18),
                        SeasonRules.beganOn(LocalDate.of(2026, 8, 18), TODAY)
                                + ". Usually at its best from mid-September to late September."),
                org.assertj.core.groups.Tuple.tuple(LocalDate.of(2027, 9, 10),
                        "Usually at its best from mid-September to late September."));
        assertThat(year).extracting(event -> event.meta().get("reported")).containsExactly("true", null);
    }

    @Test
    @DisplayName("out in late December is one row across New Year, the only one carrying the report")
    void reportedBeforeNewYear() {
        clock = Clock.fixed(Instant.parse("2027-01-01T12:00:00Z"), ZoneOffset.UTC);
        row(1, "new-year", "New Year", "01-20", "02-28").setOutOn(LocalDate.of(2026, 12, 28));

        List<AlmanacEvent> rows = source().events(LocalDate.of(2027, 1, 1), LocalDate.of(2027, 3, 1));

        assertThat(rows).singleElement()
                .satisfies(event -> {
                    assertThat(event.startDate()).isEqualTo(LocalDate.of(2026, 12, 28));
                    assertThat(event.endDate()).isEqualTo(LocalDate.of(2027, 2, 28));
                    assertThat(event.detail()).startsWith("Began on 28 December. Usually at its best");
                    assertThat(event.meta()).containsEntry("reported", "true");
                });
    }

    @Test
    @DisplayName("reported over, switched off, or with no enabled place: no row")
    void noRow() {
        row(1, "over", "Over", "08-10", "09-15").setOverOn(TODAY);
        row(2, "off", "Off", "08-10", "09-15").setEnabled(false);
        row(3, "bare", "Bare", "08-10", "09-15");
        withPlaces.remove(3L);

        assertThat(feed(source())).isEmpty();
    }

    @Test
    @DisplayName("a year the report leaves empty has no row, and next year's still comes into the feed")
    void yearWithNoWindow() {
        SeasonEntity season = row(1, "gone", "Gone", "09-01", "09-30");
        season.setOverOn(LocalDate.of(2026, 9, 1));

        assertThat(source().events(TODAY, TODAY.plusDays(400))).extracting(AlmanacEvent::startDate)
                .containsExactly(LocalDate.of(2027, 9, 1));
    }

    @Test
    @DisplayName("a window outside the range is left out")
    void outsideRange() {
        row(1, "spring", "Spring", "04-01", "04-30");

        assertThat(feed(source())).isEmpty();
    }

    @Test
    @DisplayName("in the feed: its own family, below the announce edge, its own sentence, no door, and an id "
            + "that keeps two seasons with the same dates apart")
    void assembledRows() {
        row(1, "example-bloom", "Example Bloom", "08-10", "09-15");
        row(2, "example-berry", "Example Berry", "08-10", "09-15");

        AlmanacService service = new AlmanacService(List.of(source()), clock, assembler(), Runnable::run);
        List<ComingUpEntry> entries = service.getFeed().entries();

        assertThat(entries).extracting(ComingUpEntry::id).containsExactly(
                "season:example-berry:2026-08-10:2026-09-15", "season:example-bloom:2026-08-10:2026-09-15");
        assertThat(entries).allSatisfy(entry -> {
            assertThat(entry.type()).isEqualTo("season");
            assertThat(entry.family()).isEqualTo("season");
            assertThat(entry.bits()).isLessThan(new ComingUpScoringProperties().getBands().getAnnounce());
            assertThat(entry.prose()).isEqualTo(entry.detail()).isNotBlank();
            assertThat(entry.action()).isNull();
            assertThat(entry.scoreNote()).isNull();
        });
        assertThat(service.getFeed().counts().byFamily()).containsEntry("season", 2);
    }

    @Test
    @DisplayName("a season changed, added or emptied after the feed was cached shows on the next read")
    void changeDropsTheCachedFeed() {
        row(1, "example-bloom", "Example Bloom", "08-10", "09-15");
        AlmanacService service = new AlmanacService(List.of(source()), clock, assembler(), Runnable::run);
        assertThat(service.getFeed().entries()).hasSize(1);

        withPlaces.clear();
        assertThat(service.getFeed().entries()).as("not told yet").hasSize(1);
        calendar.invalidate();
        assertThat(service.getFeed().entries()).isEmpty();

        withPlaces.add(1L);
        calendar.invalidate();
        assertThat(service.getFeed().entries()).hasSize(1);
    }
}
