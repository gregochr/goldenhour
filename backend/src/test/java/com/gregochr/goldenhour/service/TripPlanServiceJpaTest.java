package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.exception.TripPlanLimitException;
import com.gregochr.goldenhour.model.TripPlanList;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The trip plan service on a real JPA stack (H2) with real transaction boundaries, so the per-reader lock and
 * the cap can be raced. The V246 SQL (constraints, cascades) is proven on Postgres by
 * {@code TripPlanMigrationTest} in CI. The clock reads 2026-12-27 12:00 UTC.
 */
@DataJpaTest
@Import({TripPlanService.class, SolarEventFreshness.class, SolarService.class,
        TripPlanServiceJpaTest.ClockConfig.class})
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class TripPlanServiceJpaTest {

    private static final Instant NOW = Instant.parse("2026-12-27T12:00:00Z");
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 27);
    private static final LocalDate TOMORROW = TODAY.plusDays(1);
    private static final String PAT = "pat";

    @TestConfiguration
    static class ClockConfig {
        @Bean
        Clock clock() {
            return Clock.fixed(NOW, ZoneOffset.UTC);
        }
    }

    @Autowired
    private TripPlanService service;
    @Autowired
    private AppUserRepository users;
    @Autowired
    private LocationRepository locations;
    @Autowired
    private JdbcTemplate jdbc;

    private final List<Long> userIds = new ArrayList<>();

    @BeforeEach
    void plantReader() {
        user(PAT);
    }

    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM trip_plan_place");
        jdbc.update("DELETE FROM trip_plan");
        users.deleteAllById(userIds);
        locations.deleteAll();
    }

    private void user(String name) {
        userIds.add(users.save(AppUserEntity.builder().username(name).password("hash").role(UserRole.PRO_USER)
                .enabled(true).createdAt(LocalDateTime.of(2019, 1, 1, 12, 0)).email(name + "@example.com")
                .build()).getId());
    }

    private Long location(String name, boolean enabled, LocationType... types) {
        return locations.save(LocationEntity.builder().name(name).lat(55.0).lon(-2.0).enabled(enabled)
                .locationType(Set.of(types)).createdAt(LocalDateTime.of(2019, 1, 1, 12, 0)).build()).getId();
    }

    private Long place(String name) {
        return location(name, true, LocationType.LANDSCAPE);
    }

    private TripPlanList add(LocalDate date, TargetType type, Long location) {
        return service.add(PAT, date, type, location);
    }

    private long plans() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM trip_plan", Long.class);
    }

    private long placeRows() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM trip_plan_place", Long.class);
    }

    @Test
    @DisplayName("adding creates the plan, keeps the order added, and repeating changes nothing")
    void addKeepsOrderAndIsIdempotent() {
        Long b = place("Example Bay");
        Long a = place("Example Castle");

        add(TOMORROW, TargetType.SUNRISE, b);
        add(TOMORROW, TargetType.SUNRISE, a);
        TripPlanList list = add(TOMORROW, TargetType.SUNRISE, b);

        assertThat(list.plans()).containsExactly(new TripPlanList.Plan(TOMORROW, TargetType.SUNRISE,
                List.of(b, a), null, null));
        assertThat(plans()).isEqualTo(1);
        assertThat(service.placesOf(PAT, TOMORROW, TargetType.SUNRISE)).containsExactly(b, a);
    }

    @Test
    @DisplayName("the fifth place is refused with the reader's sentence; a repeat of a held one is not")
    void capOfFour() {
        List<Long> ids = new ArrayList<>();
        for (int i = 0; i < 5; i++) {
            ids.add(place("Example " + i));
        }
        ids.subList(0, 4).forEach(id -> add(TOMORROW, TargetType.SUNRISE, id));

        assertThatThrownBy(() -> add(TOMORROW, TargetType.SUNRISE, ids.get(4)))
                .isInstanceOf(TripPlanLimitException.class)
                .hasMessage("A plan holds four places. Remove one first.");
        assertThat(add(TOMORROW, TargetType.SUNRISE, ids.get(0)).plans().getFirst().locationIds()).hasSize(4);
        assertThat(add(TOMORROW, TargetType.SUNSET, ids.get(4)).plans()).hasSize(2);
    }

    @Test
    @DisplayName("two adds at once for the last free slot leave exactly four places")
    void capHoldsUnderConcurrentAdds() throws Exception {
        for (int i = 0; i < 3; i++) {
            add(TOMORROW, TargetType.SUNRISE, place("Example " + i));
        }
        List<Long> contenders = List.of(place("Example A"), place("Example B"));
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch go = new CountDownLatch(1);
        try {
            List<Future<Boolean>> results = new ArrayList<>();
            for (Long id : contenders) {
                Callable<Boolean> attempt = () -> {
                    go.await();
                    try {
                        add(TOMORROW, TargetType.SUNRISE, id);
                        return true;
                    } catch (TripPlanLimitException e) {
                        return false;
                    }
                };
                results.add(pool.submit(attempt));
            }
            go.countDown();
            assertThat(List.of(results.get(0).get(), results.get(1).get())).containsExactlyInAnyOrder(true, false);
        } finally {
            pool.shutdownNow();
        }
        assertThat(placeRows()).isEqualTo(4);
    }

    @Test
    @DisplayName("an add is refused for a passed event, a date past the horizon and a disabled place")
    void refusedAdds() {
        Long good = place("Example Castle");
        Long off = location("Example Moor", false, LocationType.LANDSCAPE);

        assertThatThrownBy(() -> add(TODAY, TargetType.SUNRISE, good))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("That sunrise has already happened.");
        assertThatThrownBy(() -> add(TODAY.minusDays(1), TargetType.SUNSET, good))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("That sunset has already happened.");
        assertThatThrownBy(() -> add(TODAY.plusDays(4), TargetType.SUNRISE, good))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("That date is too far ahead to plan.");
        assertThatThrownBy(() -> add(TOMORROW, TargetType.SUNRISE, off))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("That place is not available.");
        assertThatThrownBy(() -> add(TOMORROW, TargetType.SUNRISE, 999_999L))
                .isInstanceOf(NoSuchElementException.class);
        assertThat(plans()).isZero();

        add(TODAY, TargetType.SUNSET, good);
        add(TODAY.plusDays(3), TargetType.SUNSET, good);
        assertThat(plans()).isEqualTo(2);
    }

    @Test
    @DisplayName("a place is planned only for the events it is forecast for")
    void unsupportedEvent() {
        Long evenings = location("Example Point", SolarEventType.SUNSET);
        Long mornings = location("Example Sands", SolarEventType.SUNRISE);
        Long any = location("Example Fell", SolarEventType.ALLDAY);

        assertThatThrownBy(() -> add(TOMORROW, TargetType.SUNRISE, evenings))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("That place is not forecast at sunrise.");
        assertThatThrownBy(() -> add(TOMORROW, TargetType.SUNSET, mornings))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("That place is not forecast at sunset.");
        add(TOMORROW, TargetType.SUNSET, evenings);
        add(TOMORROW, TargetType.SUNRISE, mornings);
        add(TOMORROW, TargetType.SUNRISE, any);
        assertThat(placeRows()).isEqualTo(3);
    }

    private Long location(String name, SolarEventType solar) {
        return locations.save(LocationEntity.builder().name(name).lat(55.0).lon(-2.0).enabled(true)
                .solarEventType(Set.of(solar)).createdAt(LocalDateTime.of(2019, 1, 1, 12, 0)).build()).getId();
    }

    @ParameterizedTest
    @EnumSource(names = {"WOODLAND", "BLUEBELL", "WILDLIFE"})
    @DisplayName("woodland, bluebell and pure wildlife places cannot be planned")
    void refusedKinds(LocationType type) {
        Long id = location("Example Wood", true, type);

        assertThatThrownBy(() -> add(TOMORROW, TargetType.SUNRISE, id))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("That place cannot be added to a plan.");
    }

    @Test
    @DisplayName("removing works whatever the place or date, repeats quietly, and the last one deletes the plan")
    void removing() {
        Long a = place("Example Castle");
        Long b = place("Example Bay");
        add(TOMORROW, TargetType.SUNRISE, a);
        add(TOMORROW, TargetType.SUNRISE, b);
        jdbc.update("UPDATE locations SET enabled = FALSE WHERE id = ?", a);

        assertThat(service.remove(PAT, TOMORROW, TargetType.SUNRISE, a).plans().getFirst().locationIds())
                .containsExactly(b);
        assertThat(service.remove(PAT, TOMORROW, TargetType.SUNRISE, a).plans()).hasSize(1);
        assertThat(service.remove(PAT, TODAY.minusDays(30), TargetType.SUNSET, a).plans()).hasSize(1);
        assertThat(service.remove(PAT, TOMORROW, TargetType.SUNRISE, b).plans()).isEmpty();
        assertThat(plans()).isZero();
    }

    @Test
    @DisplayName("the list is from yesterday on, sunrise before sunset")
    void listWindowAndOrder() {
        Long a = place("Example Castle");
        add(TOMORROW, TargetType.SUNSET, a);
        add(TOMORROW, TargetType.SUNRISE, a);
        add(TODAY, TargetType.SUNSET, a);
        move(TODAY, TODAY.minusDays(1));
        add(TOMORROW.plusDays(1), TargetType.SUNRISE, a);

        assertThat(service.list(PAT).plans()).extracting(p -> p.date() + " " + p.type()).containsExactly(
                "2026-12-26 SUNSET", "2026-12-28 SUNRISE", "2026-12-28 SUNSET", "2026-12-29 SUNRISE");

        move(TODAY.minusDays(1), TODAY.minusDays(2));
        assertThat(service.list(PAT).plans()).hasSize(3);
    }

    @Test
    @DisplayName("adding deletes the reader's plans more than seven days past, and only theirs")
    void purgeOnAdd() {
        user("sam");
        Long a = place("Example Castle");
        add(TOMORROW, TargetType.SUNRISE, a);
        move(TOMORROW, TODAY.minusDays(8));
        add(TOMORROW, TargetType.SUNSET, a);
        move(TOMORROW, TODAY.minusDays(7));
        service.add("sam", TOMORROW, TargetType.SUNRISE, a);
        move(TOMORROW, TODAY.minusDays(20));
        jdbc.update("UPDATE trip_plan SET event_date = ? WHERE event_date = ? AND user_id = ?",
                TODAY.minusDays(20), TODAY.minusDays(20), userIds.get(1));

        add(TOMORROW, TargetType.SUNRISE, a);

        assertThat(jdbc.queryForList("SELECT event_date FROM trip_plan ORDER BY event_date", java.sql.Date.class))
                .extracting(java.sql.Date::toLocalDate)
                .containsExactly(TODAY.minusDays(20), TODAY.minusDays(7), TOMORROW);
        assertThat(placeRows()).isEqualTo(3);
    }

    @Test
    @DisplayName("opened and outcome-done keep the first instant")
    void firstCallWins() {
        Long a = place("Example Castle");
        add(TOMORROW, TargetType.SUNRISE, a);

        service.opened(PAT, TOMORROW, TargetType.SUNRISE);
        service.outcomeDone(PAT, TOMORROW, TargetType.SUNRISE);
        jdbc.update("UPDATE trip_plan SET opened_at = ?, outcome_done_at = ?",
                java.sql.Timestamp.from(NOW.minusSeconds(60)), java.sql.Timestamp.from(NOW.minusSeconds(60)));
        service.opened(PAT, TOMORROW, TargetType.SUNRISE);
        service.outcomeDone(PAT, TOMORROW, TargetType.SUNRISE);

        assertThat(service.list(PAT).plans().getFirst().openedAt()).isEqualTo(NOW.minusSeconds(60));
        assertThat(service.list(PAT).plans().getFirst().outcomeDoneAt()).isEqualTo(NOW.minusSeconds(60));
    }

    @Test
    @DisplayName("another reader's plan is never visible, changed or removed")
    void anotherReader() {
        user("sam");
        Long a = place("Example Castle");
        add(TOMORROW, TargetType.SUNRISE, a);

        assertThat(service.list("sam").plans()).isEmpty();
        assertThatThrownBy(() -> service.placesOf("sam", TOMORROW, TargetType.SUNRISE))
                .isInstanceOf(NoSuchElementException.class);
        assertThatThrownBy(() -> service.opened("sam", TOMORROW, TargetType.SUNRISE))
                .isInstanceOf(NoSuchElementException.class);
        assertThatThrownBy(() -> service.outcomeDone("sam", TOMORROW, TargetType.SUNRISE))
                .isInstanceOf(NoSuchElementException.class);
        assertThat(service.remove("sam", TOMORROW, TargetType.SUNRISE, a).plans()).isEmpty();
        assertThat(service.placesOf(PAT, TOMORROW, TargetType.SUNRISE)).containsExactly(a);
    }

    @Test
    @DisplayName("a plan left with no place is not served, and adding starts it afresh")
    void emptyPlan() {
        Long a = place("Example Castle");
        add(TOMORROW, TargetType.SUNRISE, a);
        service.opened(PAT, TOMORROW, TargetType.SUNRISE);
        jdbc.update("DELETE FROM trip_plan_place");

        assertThat(service.list(PAT).plans()).isEmpty();
        assertThatThrownBy(() -> service.placesOf(PAT, TOMORROW, TargetType.SUNRISE))
                .isInstanceOf(NoSuchElementException.class);
        assertThat(add(TOMORROW, TargetType.SUNRISE, a).plans().getFirst().openedAt()).isNull();
        assertThat(plans()).isEqualTo(1);
    }

    @Test
    @DisplayName("an unknown user is not found")
    void unknownUser() {
        assertThatThrownBy(() -> service.list("nobody")).isInstanceOf(NoSuchElementException.class);
    }

    private void move(LocalDate from, LocalDate to) {
        jdbc.update("UPDATE trip_plan SET event_date = ? WHERE event_date = ?", to, from);
    }
}
