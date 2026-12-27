package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.LocationTideFact;
import com.gregochr.goldenhour.repository.AstroConditionsRepository;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.service.AlmanacService;
import com.gregochr.goldenhour.service.AstroConditionsService;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.SolarEventFreshness;
import com.gregochr.goldenhour.service.TravelDayService;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.gregochr.goldenhour.service.ask.AskFixtures.NOW;
import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** Exact-value tests for the steps {@link AskSnapshotBuilder} splits the later-window build into. */
@ExtendWith(MockitoExtension.class)
class AskSnapshotBuilderLaterWindowStepsTest {

    private static final LocalDateTime NOW_UTC = LocalDateTime.of(2026, 10, 5, 12, 0);

    @Mock
    private BriefingService briefingService;
    @Mock
    private TravelDayService travelDayService;
    @Mock
    private AlmanacService almanacService;
    @Mock
    private SolarEventFreshness freshness;
    @Mock
    private AstroConditionsRepository astroRepository;
    @Mock
    private AuroraForecastResultRepository auroraRepository;
    @Mock
    private AstroConditionsService astroService;
    @Mock
    private AuroraForecastRunService nightSelector;

    private AskSnapshotBuilder builder;

    @BeforeEach
    void setUp() {
        builder = new AskSnapshotBuilder(briefingService, travelDayService, almanacService, freshness,
                Clock.fixed(NOW.toInstant(ZoneOffset.UTC), ZoneOffset.UTC), astroRepository, auroraRepository,
                astroService, nightSelector, new AuroraStateCache());
    }

    private static BriefingWindow windowWith(LocalDateTime eventTime, List<LocationTideFact> facts) {
        return new BriefingWindow(eventTime, DisplayVerdict.WORTH_IT, 4, null, null, List.of(), null, facts);
    }

    private static LocationEntity place(Long id, String name, String region) {
        return LocationEntity.builder().id(id).name(name).enabled(true)
                .region(RegionEntity.builder().name(region).build()).build();
    }

    private static BriefingEventSummary summary(TargetType type) {
        return new BriefingEventSummary(type, List.of(), List.of(), null, null);
    }

    @Test
    @DisplayName("hasNoLiveTide is true for a window with null tide facts")
    void hasNoLiveTide_nullFacts() {
        assertThat(AskSnapshotBuilder.hasNoLiveTide(windowWith(NOW_UTC.plusDays(2), null), NOW_UTC)).isTrue();
    }

    @Test
    @DisplayName("hasNoLiveTide is true for a window with an empty tide fact list")
    void hasNoLiveTide_emptyFacts() {
        assertThat(AskSnapshotBuilder.hasNoLiveTide(windowWith(NOW_UTC.plusDays(2), List.of()), NOW_UTC)).isTrue();
    }

    @Test
    @DisplayName("hasNoLiveTide is true for a window with facts whose moment has passed beyond the afterglow")
    void hasNoLiveTide_passedWindow() {
        List<LocationTideFact> facts = List.of(AskFixtures.fact(1L, "A", "HIGH", true, "x"));

        assertThat(AskSnapshotBuilder.hasNoLiveTide(windowWith(NOW_UTC.minusHours(2), facts), NOW_UTC)).isTrue();
    }

    @Test
    @DisplayName("hasNoLiveTide is false for a future window with facts, and for one with no event time")
    void hasNoLiveTide_liveWindow() {
        List<LocationTideFact> facts = List.of(AskFixtures.fact(1L, "A", "HIGH", true, "x"));

        assertThat(AskSnapshotBuilder.hasNoLiveTide(windowWith(NOW_UTC.plusDays(2), facts), NOW_UTC)).isFalse();
        assertThat(AskSnapshotBuilder.hasNoLiveTide(windowWith(null, facts), NOW_UTC)).isFalse();
    }

    @Test
    @DisplayName("isAskWindow is false for an event that is not rendered, and never asks the travel service")
    void isAskWindow_notRendered() {
        Map<LocalDate, Boolean> travel = new HashMap<>();

        boolean result = builder.isAskWindow(TODAY, summary(TargetType.SUNSET), travel,
                Set.of(new AskSnapshotBuilder.AskWindowKey(TODAY, TargetType.SUNRISE)));

        assertThat(result).isFalse();
        assertThat(travel).isEmpty();
        verifyNoInteractions(travelDayService);
    }

    @Test
    @DisplayName("isAskWindow is true for a rendered event on a day that is not a travel day, and remembers the day")
    void isAskWindow_renderedNotTravel() {
        when(travelDayService.isTravelDay(TODAY)).thenReturn(false);
        Map<LocalDate, Boolean> travel = new HashMap<>();

        boolean result = builder.isAskWindow(TODAY, summary(TargetType.SUNSET), travel,
                Set.of(new AskSnapshotBuilder.AskWindowKey(TODAY, TargetType.SUNSET)));

        assertThat(result).isTrue();
        assertThat(travel).containsExactlyEntriesOf(Map.of(TODAY, false));
    }

    @Test
    @DisplayName("isAskWindow is false for a rendered event on a travel day, and remembers the day")
    void isAskWindow_renderedTravel() {
        when(travelDayService.isTravelDay(TODAY)).thenReturn(true);
        Map<LocalDate, Boolean> travel = new HashMap<>();

        boolean result = builder.isAskWindow(TODAY, summary(TargetType.SUNSET), travel,
                Set.of(new AskSnapshotBuilder.AskWindowKey(TODAY, TargetType.SUNSET)));

        assertThat(result).isFalse();
        assertThat(travel).containsExactlyEntriesOf(Map.of(TODAY, true));
    }

    @Test
    @DisplayName("isAskWindow uses the remembered travel answer rather than asking again")
    void isAskWindow_usesRememberedAnswer() {
        Map<LocalDate, Boolean> travel = new HashMap<>(Map.of(TODAY, true));

        boolean result = builder.isAskWindow(TODAY, summary(TargetType.SUNSET), travel,
                Set.of(new AskSnapshotBuilder.AskWindowKey(TODAY, TargetType.SUNSET)));

        assertThat(result).isFalse();
        verify(travelDayService, never()).isTravelDay(TODAY);
    }

    @Test
    @DisplayName("laterTides keeps roster places in the facts' order with exact fields, and skips "
            + "facts with no id and ids off the roster")
    void laterTides_mapsAndSkips() {
        Map<Long, LocationEntity> roster = Map.of(3L, place(3L, "Bamburgh", "Coast"),
                4L, place(4L, "Seahouses", "Coast"));
        BriefingWindow window = windowWith(NOW_UTC.plusDays(2), List.of(
                AskFixtures.factNearest(4L, "Seahouses", "LOW", false, "low water", "low at 18:10"),
                AskFixtures.fact(null, "Legacy", "HIGH", true, "x"),
                AskFixtures.fact(9L, "Off roster", "HIGH", true, "x"),
                AskFixtures.fact(3L, "Bamburgh", "HIGH", true, "high water")));

        assertThat(AskSnapshotBuilder.laterTides(window, roster)).containsExactly(
                new AskSnapshot.LaterTide(4L, "Seahouses", "Coast", "LOW", true, false, "low water", "low at 18:10"),
                new AskSnapshot.LaterTide(3L, "Bamburgh", "Coast", "HIGH", true, true, "high water", null));
    }

    @Test
    @DisplayName("laterTides marks a stateless fact not coastal and an unset aligned flag not aligned")
    void laterTides_statelessFact() {
        Map<Long, LocationEntity> roster = Map.of(3L, place(3L, "Bamburgh", "Coast"));
        LocationTideFact stateless = new LocationTideFact(3L, "Bamburgh", null, null, null, null, null, null,
                null, null, null, null);

        assertThat(AskSnapshotBuilder.laterTides(windowWith(NOW_UTC.plusDays(2), List.of(stateless)), roster))
                .containsExactly(new AskSnapshot.LaterTide(3L, "Bamburgh", "Coast", null, false, false, null, null));
    }

    @Test
    @DisplayName("laterTides is empty for an empty roster")
    void laterTides_emptyRoster() {
        BriefingWindow window = windowWith(NOW_UTC.plusDays(2),
                List.of(AskFixtures.fact(3L, "Bamburgh", "HIGH", true, "x")));

        assertThat(AskSnapshotBuilder.laterTides(window, Map.of())).isEmpty();
    }
}
