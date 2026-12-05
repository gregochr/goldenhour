package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.controller.PassedSlotResolver.PassedSlot;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.LocationEvaluationView;
import com.gregochr.goldenhour.model.TriageReason;
import com.gregochr.goldenhour.service.AsOfEventResolver;
import com.gregochr.goldenhour.service.AsOfEventResolver.AsOfEvent;
import com.gregochr.goldenhour.service.SolarEventFreshness;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.function.Function;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isA;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** {@link PassedSlotResolver}: which slots have passed, how they are resolved, how a result is presented. */
@ExtendWith(MockitoExtension.class)
class PassedSlotResolverTest {

    /** 13:00 on 15 October in Europe/London; 12:00 UTC. */
    private static final Clock NOW = Clock.fixed(Instant.parse("2026-10-15T12:00:00Z"), ZoneOffset.UTC);
    private static final LocalDate TODAY = LocalDate.of(2026, 10, 15);
    private static final LocalDate YESTERDAY = LocalDate.of(2026, 10, 14);

    @Mock
    private SolarEventFreshness solarEventFreshness;
    @Mock
    private AsOfEventResolver asOfEventResolver;

    private final LocationEntity alpha = LocationEntity.builder().id(1L).name("Alpha").build();
    private final LocationEntity bravo = LocationEntity.builder().id(2L).name("Bravo").build();
    private final LocationEntity charlie = LocationEntity.builder().id(3L).name("Charlie").build();

    private PassedSlotResolver resolver() {
        return new PassedSlotResolver(NOW, solarEventFreshness, asOfEventResolver);
    }

    private static AsOfEvent answer(int rating) {
        return new AsOfEvent(null, null, null, null, rating, null);
    }

    @Test
    @DisplayName("slotKey joins name, date and type with pipes")
    void slotKey_joinsNameDateAndType() {
        assertThat(PassedSlotResolver.slotKey("Hartside", YESTERDAY, TargetType.SUNSET))
                .isEqualTo("Hartside|2026-10-14|SUNSET");
    }

    @Test
    @DisplayName("slotKey keeps a null name as the text null")
    void slotKey_nullNameIsTextNull() {
        assertThat(PassedSlotResolver.slotKey(null, YESTERDAY, TargetType.SUNRISE))
                .isEqualTo("null|2026-10-14|SUNRISE");
    }

    @Test
    @DisplayName("resolve with no enabled places is empty and never calls the resolver")
    void resolve_noPlaces_isEmpty() {
        Map<String, PassedSlot> out = resolver().resolve(List.of(), YESTERDAY, YESTERDAY);

        assertThat(out).isEmpty();
        verifyNoInteractions(asOfEventResolver);
    }

    @Test
    @DisplayName("resolve with a start date after today has nothing passed and asks nothing")
    void resolve_fromAfterToday_isEmpty() {
        LocalDate tomorrow = TODAY.plusDays(1);

        Map<String, PassedSlot> out = resolver().resolve(List.of(alpha), tomorrow, tomorrow.plusDays(2));

        assertThat(out).isEmpty();
        verifyNoInteractions(solarEventFreshness, asOfEventResolver);
    }

    @Test
    @DisplayName("resolve stops at today even when the range runs on")
    void resolve_capsAtToday() {
        when(solarEventFreshness.eventTime(alpha, TODAY, TargetType.SUNRISE)).thenReturn(null);
        when(solarEventFreshness.eventTime(alpha, TODAY, TargetType.SUNSET)).thenReturn(null);

        Map<String, PassedSlot> out = resolver().resolve(List.of(alpha), TODAY, TODAY.plusDays(3));

        assertThat(out).isEmpty();
        verify(solarEventFreshness, never()).eventTime(alpha, TODAY.plusDays(1), TargetType.SUNRISE);
    }

    @Test
    @DisplayName("resolve keeps passed places only, resolves them once, in roster order, NONE when unanswered")
    void resolve_passedPlacesOnly_oneCallPerDateAndType() {
        LocalDateTime sunrise = LocalDateTime.of(2026, 10, 14, 6, 0);
        when(solarEventFreshness.eventTime(alpha, YESTERDAY, TargetType.SUNRISE)).thenReturn(sunrise);
        when(solarEventFreshness.eventTime(bravo, YESTERDAY, TargetType.SUNRISE)).thenReturn(null);
        when(solarEventFreshness.eventTime(charlie, YESTERDAY, TargetType.SUNRISE))
                .thenReturn(sunrise.plusMinutes(5));
        when(solarEventFreshness.eventTime(alpha, YESTERDAY, TargetType.SUNSET)).thenReturn(null);
        when(solarEventFreshness.eventTime(bravo, YESTERDAY, TargetType.SUNSET)).thenReturn(null);
        when(solarEventFreshness.eventTime(charlie, YESTERDAY, TargetType.SUNSET)).thenReturn(null);
        AsOfEvent alphaAnswer = answer(4);
        when(asOfEventResolver.resolveAll(eq(List.of(alpha, charlie)), eq(YESTERDAY),
                eq(TargetType.SUNRISE), isA(Function.class))).thenReturn(Map.of(1L, alphaAnswer));

        Map<String, PassedSlot> out = resolver().resolve(List.of(alpha, bravo, charlie), YESTERDAY, YESTERDAY);

        assertThat(out.keySet()).containsExactly("Alpha|2026-10-14|SUNRISE", "Charlie|2026-10-14|SUNRISE");
        assertThat(out.get("Alpha|2026-10-14|SUNRISE"))
                .isEqualTo(new PassedSlot(alpha, YESTERDAY, TargetType.SUNRISE, alphaAnswer));
        assertThat(out.get("Charlie|2026-10-14|SUNRISE"))
                .isEqualTo(new PassedSlot(charlie, YESTERDAY, TargetType.SUNRISE, AsOfEvent.NONE));
        verify(asOfEventResolver, never()).resolveAll(eq(List.of()), eq(YESTERDAY),
                eq(TargetType.SUNSET), isA(Function.class));
    }

    @Test
    @DisplayName("resolve hands the resolver each place's own event instant")
    void resolve_eventFunctionYieldsEachPlacesInstant() {
        LocalDateTime alphaEvent = LocalDateTime.of(2026, 10, 14, 6, 0);
        LocalDateTime charlieEvent = LocalDateTime.of(2026, 10, 14, 6, 7);
        when(solarEventFreshness.eventTime(alpha, YESTERDAY, TargetType.SUNRISE)).thenReturn(alphaEvent);
        when(solarEventFreshness.eventTime(charlie, YESTERDAY, TargetType.SUNRISE)).thenReturn(charlieEvent);
        when(solarEventFreshness.eventTime(alpha, YESTERDAY, TargetType.SUNSET)).thenReturn(null);
        when(solarEventFreshness.eventTime(charlie, YESTERDAY, TargetType.SUNSET)).thenReturn(null);
        when(asOfEventResolver.resolveAll(eq(List.of(alpha, charlie)), eq(YESTERDAY),
                eq(TargetType.SUNRISE), isA(Function.class))).thenReturn(Map.of());

        resolver().resolve(List.of(alpha, charlie), YESTERDAY, YESTERDAY);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Function<LocationEntity, Instant>> events = ArgumentCaptor.forClass(Function.class);
        verify(asOfEventResolver).resolveAll(eq(List.of(alpha, charlie)), eq(YESTERDAY),
                eq(TargetType.SUNRISE), events.capture());
        assertThat(events.getValue().apply(alpha)).isEqualTo(Instant.parse("2026-10-14T06:00:00Z"));
        assertThat(events.getValue().apply(charlie)).isEqualTo(Instant.parse("2026-10-14T06:07:00Z"));
    }

    @Test
    @DisplayName("resolve treats an event exactly 30 minutes old as not passed and 31 as passed")
    void resolve_afterglowBoundary() {
        LocalDateTime exactlyThirty = LocalDateTime.of(2026, 10, 15, 11, 30);
        LocalDateTime thirtyOne = LocalDateTime.of(2026, 10, 15, 11, 29);
        when(solarEventFreshness.eventTime(alpha, TODAY, TargetType.SUNRISE)).thenReturn(exactlyThirty);
        when(solarEventFreshness.eventTime(bravo, TODAY, TargetType.SUNRISE)).thenReturn(thirtyOne);
        when(solarEventFreshness.eventTime(alpha, TODAY, TargetType.SUNSET)).thenReturn(null);
        when(solarEventFreshness.eventTime(bravo, TODAY, TargetType.SUNSET)).thenReturn(null);
        when(asOfEventResolver.resolveAll(eq(List.of(bravo)), eq(TODAY), eq(TargetType.SUNRISE),
                isA(Function.class))).thenReturn(Map.of());

        Map<String, PassedSlot> out = resolver().resolve(List.of(alpha, bravo), TODAY, TODAY);

        assertThat(out.keySet()).containsExactly("Bravo|2026-10-15|SUNRISE");
    }

    @Test
    @DisplayName("resolve with a range ending yesterday never looks at today, even when today has passed")
    void resolve_toYesterday_neverIncludesPassedToday() {
        LocalDateTime past = LocalDateTime.of(2026, 10, 1, 6, 0);
        when(solarEventFreshness.eventTime(alpha, YESTERDAY, TargetType.SUNRISE)).thenReturn(past);
        when(solarEventFreshness.eventTime(alpha, YESTERDAY, TargetType.SUNSET)).thenReturn(null);
        when(asOfEventResolver.resolveAll(eq(List.of(alpha)), eq(YESTERDAY), eq(TargetType.SUNRISE),
                isA(Function.class))).thenReturn(Map.of());

        Map<String, PassedSlot> out = resolver().resolve(List.of(alpha), YESTERDAY, YESTERDAY);

        assertThat(out.keySet()).containsExactly("Alpha|2026-10-14|SUNRISE");
        verify(solarEventFreshness, never()).eventTime(alpha, TODAY, TargetType.SUNRISE);
        verify(solarEventFreshness, never()).eventTime(alpha, TODAY, TargetType.SUNSET);
    }

    @Test
    @DisplayName("resolve orders by date, then type, then roster")
    void resolve_ordersByDateThenType() {
        LocalDate first = YESTERDAY.minusDays(2);
        LocalDateTime anyPast = LocalDateTime.of(2026, 10, 1, 6, 0);
        LocationEntity zulu = LocationEntity.builder().id(11L).name("Zulu").build();
        LocationEntity mike = LocationEntity.builder().id(12L).name("Mike").build();
        LocationEntity kilo = LocationEntity.builder().id(13L).name("Kilo").build();
        List<LocationEntity> roster = List.of(zulu, mike, kilo);
        for (LocalDate date : List.of(first, first.plusDays(1), YESTERDAY)) {
            for (TargetType type : List.of(TargetType.SUNRISE, TargetType.SUNSET)) {
                for (LocationEntity place : roster) {
                    when(solarEventFreshness.eventTime(place, date, type)).thenReturn(anyPast);
                }
                when(asOfEventResolver.resolveAll(eq(roster), eq(date), eq(type), isA(Function.class)))
                        .thenReturn(Map.of());
            }
        }

        Map<String, PassedSlot> out = resolver().resolve(roster, first, YESTERDAY);

        assertThat(List.copyOf(out.keySet())).isEqualTo(List.of(
                "Zulu|2026-10-12|SUNRISE", "Mike|2026-10-12|SUNRISE", "Kilo|2026-10-12|SUNRISE",
                "Zulu|2026-10-12|SUNSET", "Mike|2026-10-12|SUNSET", "Kilo|2026-10-12|SUNSET",
                "Zulu|2026-10-13|SUNRISE", "Mike|2026-10-13|SUNRISE", "Kilo|2026-10-13|SUNRISE",
                "Zulu|2026-10-13|SUNSET", "Mike|2026-10-13|SUNSET", "Kilo|2026-10-13|SUNSET",
                "Zulu|2026-10-14|SUNRISE", "Mike|2026-10-14|SUNRISE", "Kilo|2026-10-14|SUNRISE",
                "Zulu|2026-10-14|SUNSET", "Mike|2026-10-14|SUNSET", "Kilo|2026-10-14|SUNSET"));
    }

    @Test
    @DisplayName("viewOf copies the result, the captured star and the run instant, with the region")
    void viewOf_withRegion() {
        RegionEntity region = RegionEntity.builder().id(9L).name("North Pennines").build();
        LocationEntity place = LocationEntity.builder().id(5L).name("Hartside").region(region).build();
        BriefingEvaluationResult result = new BriefingEvaluationResult("Hartside", 3, 61, 47, "A summary",
                TriageReason.GENERIC, "Stood down", "A headline");
        Instant runAt = Instant.parse("2026-10-14T03:00:00Z");
        AsOfEvent asOf = new AsOfEvent(result, 7L, runAt, 8L, 4, null);
        PassedSlot slot = new PassedSlot(place, YESTERDAY, TargetType.SUNSET, asOf);

        LocationEvaluationView view = PassedSlotResolver.viewOf(slot, asOf);

        assertThat(view).isEqualTo(new LocationEvaluationView(5L, "Hartside", 9L, "North Pennines", YESTERDAY,
                TargetType.SUNSET, LocationEvaluationView.Source.CACHED_EVALUATION, 4, "A summary", 61, 47,
                TriageReason.GENERIC, "Stood down", null, runAt, null, null, null, null, null));
    }

    @Test
    @DisplayName("viewOf leaves region fields null for a place with no region and keeps a null star")
    void viewOf_withoutRegion() {
        LocationEntity place = LocationEntity.builder().id(5L).name("Hartside").build();
        BriefingEvaluationResult result = new BriefingEvaluationResult("Hartside", null, null, null, null,
                null, null, null);
        AsOfEvent asOf = new AsOfEvent(result, null, null, null, null, null);
        PassedSlot slot = new PassedSlot(place, TODAY, TargetType.SUNRISE, asOf);

        LocationEvaluationView view = PassedSlotResolver.viewOf(slot, asOf);

        assertThat(view).isEqualTo(new LocationEvaluationView(5L, "Hartside", null, null, TODAY,
                TargetType.SUNRISE, LocationEvaluationView.Source.CACHED_EVALUATION, null, null, null, null,
                null, null, null, null, null, null, null, null, null));
    }
}
