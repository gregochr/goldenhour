package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SeasonEntity;
import com.gregochr.goldenhour.exception.SeasonConflictException;
import com.gregochr.goldenhour.model.AdminSeasonDto;
import com.gregochr.goldenhour.model.SeasonRequest;
import com.gregochr.goldenhour.repository.LocationSeasonRepository;
import com.gregochr.goldenhour.repository.SeasonRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Objects;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/** The admin season list: validation, the code, and the delete refusal. */
@ExtendWith(MockitoExtension.class)
class SeasonServiceTest {

    @Mock
    private SeasonRepository seasons;

    @Mock
    private LocationSeasonRepository links;

    private final ServedBriefingEpoch epoch = new ServedBriefingEpoch();
    private SeasonService service;

    @BeforeEach
    void setUp() {
        Clock clock = Clock.fixed(Instant.parse("2026-08-05T12:00:00Z"), ZoneOffset.UTC);
        service = new SeasonService(seasons, links, new SeasonCalendar(seasons, links, epoch, clock));
    }

    private static SeasonRequest request(String label) {
        return new SeasonRequest(label, "flower", "08-10", "09-15", null, null, null);
    }

    private static SeasonEntity stored() {
        return SeasonEntity.builder().id(4L).code("example-bloom").label("Example Bloom").icon("flower")
                .startDay("08-10").endDay("09-15").enabled(false).build();
    }

    /** Matches only a row whose every persisted field is as given, so a wrongly written field fails the stub. */
    private static SeasonEntity row(String code, String label, String icon, LocalDate out, LocalDate over,
            boolean enabled) {
        return argThat(s -> s != null && s.getId() == null && code.equals(s.getCode()) && label.equals(s.getLabel())
                && icon.equals(s.getIcon()) && "08-10".equals(s.getStartDay()) && "09-15".equals(s.getEndDay())
                && Objects.equals(out, s.getOutOn()) && Objects.equals(over, s.getOverOn())
                && s.isEnabled() == enabled);
    }

    private void echoSave(SeasonEntity matcher) {
        when(seasons.save(matcher)).thenAnswer(i -> i.getArgument(0));
    }

    private SeasonEntity savedBy(Runnable action) {
        ArgumentCaptor<SeasonEntity> captor = ArgumentCaptor.forClass(SeasonEntity.class);
        action.run();
        verify(seasons).save(captor.capture());
        return captor.getValue();
    }

    @ParameterizedTest
    @CsvSource({
        "Example Bloom,example-bloom",
        "  Bloom: the late one!  ,bloom-the-late-one",
        "Fête d'été,fete-d-ete",
        "!!!,season",
        "An extremely long season name of forty c,an-extremely-long-season-name",
    })
    @DisplayName("the code is made from the name, at most 30 characters")
    void codeFromName(String label, String code) {
        echoSave(row(code, label.strip(), "flower", null, null, true));

        SeasonEntity saved = savedBy(() -> service.create(request(label)));

        assertThat(saved.getCode()).isEqualTo(code);
        assertThat(saved.getLabel()).isEqualTo(label.strip());
        assertThat(saved.isEnabled()).isTrue();
        assertThat(epoch.current()).isEqualTo(1);
    }

    @Test
    @DisplayName("a taken code gets a number")
    void takenCodeNumbered() {
        when(seasons.existsByCode("example-bloom")).thenReturn(true);
        when(seasons.existsByCode("example-bloom-2")).thenReturn(false);
        echoSave(row("example-bloom-2", "Example Bloom", "flower", null, null, true));

        assertThat(savedBy(() -> service.create(request("Example Bloom"))).getCode()).isEqualTo("example-bloom-2");
    }

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {
        "null,flower,08-10,09-15,null,null,The name must be 1 to 40 characters",
        "A name that is one character over forty!!,flower,08-10,09-15,null,null,"
                + "The name must be 1 to 40 characters",
        "Bloom,star,08-10,09-15,null,null,'The icon must be one of flower, bell, sprig, leaf, berry'",
        "Bloom,flower,02-30,09-15,null,null,The first day must be a date as MM-dd",
        "Bloom,flower,08-10,null,null,null,The last day must be a date as MM-dd",
        "Bloom,flower,09-16,09-15,null,null,The first day must not be after the last: a season cannot cross New Year",
        "Bloom,flower,08-10,09-15,2026-08-10,2026-08-09,It cannot be over before it was out",
        "Bloom,flower,08-10,09-15,2026-06-10,null,'The \"out\" date is more than 60 days from the season''s usual "
                + "first day. To move the season, change its dates instead and clear this one.'",
        "Bloom,flower,08-10,09-15,null,2026-11-15,'The \"over\" date is more than 60 days from the season''s usual "
                + "last day. To move the season, change its dates instead and clear this one.'",
    })
    @DisplayName("a wrong field is refused with its sentence and nothing is saved")
    void refusals(String label, String icon, String start, String end, LocalDate out, LocalDate over,
            String message) {
        SeasonRequest request = new SeasonRequest(label, icon, start, end, out, over, null);

        assertThatThrownBy(() -> service.create(request))
                .isInstanceOf(IllegalArgumentException.class).hasMessage(message);
        verifyNoInteractions(seasons, links);
        assertThat(epoch.current()).isZero();
    }

    @Test
    @DisplayName("last winter's over, early in the year, does not refuse this winter's out")
    void overOfAnotherSeasonAccepted() {
        SeasonRequest request = new SeasonRequest("Bloom", "flower", "12-20", "12-31", LocalDate.of(2026, 12, 20),
                LocalDate.of(2026, 1, 5), null);
        when(seasons.save(argThat(s -> s != null && "12-20".equals(s.getStartDay()))))
                .thenAnswer(i -> i.getArgument(0));

        assertThat(savedBy(() -> service.create(request)).getOverOn()).isEqualTo(LocalDate.of(2026, 1, 5));
    }

    @Test
    @DisplayName("a report 60 days from the usual day is accepted")
    void reportAtTheLimit() {
        SeasonRequest request = new SeasonRequest("Bloom", "flower", "08-10", "09-15", LocalDate.of(2026, 6, 11),
                LocalDate.of(2026, 11, 14), null);
        when(seasons.save(argThat(s -> s != null && "08-10".equals(s.getStartDay()))))
                .thenAnswer(i -> i.getArgument(0));

        assertThat(savedBy(() -> service.create(request)).getOverOn()).isEqualTo(LocalDate.of(2026, 11, 14));
    }

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {
        "08-10,09-15,2026-03-01,null,false",
        "08-10,09-15,2026-02-01,null,true",
        "08-09,09-15,2026-03-01,null,true",
        "08-10,09-16,2026-03-01,null,true",
        "08-10,09-15,2026-03-01,2026-12-31,true",
    })
    @DisplayName("an untouched far report never blocks an edit; a changed one, or changed dates, is checked")
    void storedFarReport(String start, String end, LocalDate out, LocalDate over, boolean refused) {
        SeasonEntity season = stored();
        season.setOutOn(LocalDate.of(2026, 3, 1));
        when(seasons.findByCode("example-bloom")).thenReturn(Optional.of(season));
        SeasonRequest request = new SeasonRequest("Example Bloom", "flower", start, end, out, over, true);
        if (refused) {
            assertThatThrownBy(() -> service.update("example-bloom", request))
                    .hasMessageContaining("more than 60 days");
        } else {
            when(seasons.save(season)).thenReturn(season);
            assertThat(service.update("example-bloom", request).enabled()).isTrue();
        }
    }

    @Test
    @DisplayName("a name already used is refused")
    void duplicateName() {
        when(seasons.existsByLabelIgnoreCase("Example Bloom")).thenReturn(true);

        assertThatThrownBy(() -> service.create(request("Example Bloom")))
                .hasMessage("A season named 'Example Bloom' already exists");
    }

    @Test
    @DisplayName("an update replaces the values and the report, keeps the code, and keeps enabled when absent")
    void update() {
        SeasonEntity season = stored();
        season.setOutOn(LocalDate.of(2026, 8, 1));
        when(seasons.findByCode("example-bloom")).thenReturn(Optional.of(season));
        when(seasons.save(season)).thenReturn(season);
        when(links.countBySeason(4L)).thenReturn(2L);

        AdminSeasonDto row = service.update("example-bloom",
                new SeasonRequest("EXAMPLE bloom", "bell", "08-11", "09-16", null, LocalDate.of(2026, 9, 1), null));

        assertThat(row.code()).isEqualTo("example-bloom");
        assertThat(row.label()).isEqualTo("EXAMPLE bloom");
        assertThat(row.icon()).isEqualTo("bell");
        assertThat(row.startDay()).isEqualTo("08-11");
        assertThat(row.endDay()).isEqualTo("09-16");
        assertThat(row.outOn()).isNull();
        assertThat(row.overOn()).isEqualTo(LocalDate.of(2026, 9, 1));
        assertThat(row.enabled()).isFalse();
        assertThat(row.placeCount()).isEqualTo(2);
    }

    @Test
    @DisplayName("an update of an unknown code is not found")
    void updateUnknown() {
        assertThatThrownBy(() -> service.update("none", request("Bloom")))
                .isInstanceOf(NoSuchElementException.class).hasMessage("No season 'none'");
    }

    @ParameterizedTest
    @CsvSource({"1,1 place", "2,2 places"})
    @DisplayName("a season with places cannot be deleted")
    void deleteRefused(long count, String words) {
        when(seasons.findByCode("example-bloom")).thenReturn(Optional.of(stored()));
        when(links.countBySeason(4L)).thenReturn(count);

        assertThatThrownBy(() -> service.delete("example-bloom"))
                .isInstanceOf(SeasonConflictException.class)
                .hasMessage("'Example Bloom' has " + words + ". Remove it from them first, or switch it off");
        verify(seasons).findByCode("example-bloom");
        verifyNoMoreInteractions(seasons);
    }

    @Test
    @DisplayName("a season with no places is deleted and the calendar told")
    void deleteUnused() {
        SeasonEntity season = stored();
        when(seasons.findByCode("example-bloom")).thenReturn(Optional.of(season));

        service.delete("example-bloom");

        verify(seasons).delete(season);
        assertThat(epoch.current()).isEqualTo(1);
    }

    @Test
    @DisplayName("the list is by start day then code, switched-off seasons included")
    void list() {
        SeasonEntity late = stored();
        SeasonEntity early = SeasonEntity.builder().id(5L).code("b").label("B").icon("leaf").startDay("04-01")
                .endDay("04-30").build();
        when(seasons.findAll()).thenReturn(List.of(late, early));

        assertThat(service.list()).extracting(AdminSeasonDto::code).containsExactly("b", "example-bloom");
    }

    @Test
    @DisplayName("a row added by SQL that cannot be read is still listed, so it can be fixed")
    void unreadableRowListed() {
        SeasonEntity bad = stored();
        bad.setStartDay("99-99");
        when(seasons.findAll()).thenReturn(List.of(bad));

        AdminSeasonDto row = service.list().getFirst();

        assertThat(row.startDay()).isEqualTo("99-99");
        assertThat(row.windows()).isEmpty();
        assertThat(row.when()).isEmpty();
    }

    @Test
    @DisplayName("an update to a name already used is refused")
    void updateToTakenName() {
        when(seasons.findByCode("example-bloom")).thenReturn(Optional.of(stored()));
        when(seasons.existsByLabelIgnoreCase("Heather")).thenReturn(true);

        assertThatThrownBy(() -> service.update("example-bloom", request("Heather")))
                .hasMessage("A season named 'Heather' already exists");
        verify(seasons).findByCode("example-bloom");
        verify(seasons).existsByLabelIgnoreCase("Heather");
        verifyNoMoreInteractions(seasons);
    }

    @Test
    @DisplayName("an update can switch a season back on, with a report from one year and an over from another")
    void updateSwitchesOnAndAllowsDifferentYears() {
        SeasonEntity season = stored();
        when(seasons.findByCode("example-bloom")).thenReturn(Optional.of(season));
        when(seasons.save(season)).thenReturn(season);

        AdminSeasonDto row = service.update("example-bloom", new SeasonRequest("Example Bloom", "leaf", "08-10",
                "09-15", LocalDate.of(2026, 8, 10), LocalDate.of(2025, 8, 9), true));

        assertThat(row.enabled()).isTrue();
        assertThat(row.outOn()).isEqualTo(LocalDate.of(2026, 8, 10));
    }

    @Test
    @DisplayName("a missing icon is refused")
    void missingIcon() {
        assertThatThrownBy(() -> service.create(new SeasonRequest("Bloom", null, "08-10", "09-15", null, null,
                null))).hasMessageStartingWith("The icon must be one of");
    }

    @Test
    @DisplayName("out with no over, and over with no out, are both accepted")
    void oneSidedReports() {
        echoSave(row("out-only", "Out only", "berry", LocalDate.of(2026, 8, 10), null, false));
        echoSave(row("over-only", "Over only", "berry", null, LocalDate.of(2026, 9, 1), true));

        assertThat(service.create(new SeasonRequest("Out only", "berry", "08-10", "09-15",
                LocalDate.of(2026, 8, 10), null, false)).enabled()).isFalse();
        assertThat(service.create(new SeasonRequest("Over only", "berry", "08-10", "09-15", null,
                LocalDate.of(2026, 9, 1), null)).overOn()).isEqualTo(LocalDate.of(2026, 9, 1));
    }
}
