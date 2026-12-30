package com.gregochr.goldenhour.integration;

import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.exception.TripPlanLimitException;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.service.TripPlanService;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The four-place cap under simultaneous adds on Postgres, whose {@code SELECT ... FOR UPDATE} on the reader's
 * row is what production relies on. CI-only.
 */
class TripPlanCapIntegrationTest extends IntegrationTestBase {

    @Autowired
    private TripPlanService service;
    @Autowired
    private AppUserRepository users;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private Clock clock;

    private long location(String name) {
        return jdbc.queryForObject("INSERT INTO locations (name, lat, lon) VALUES (?, 55.0, -1.5) RETURNING id",
                Long.class, name);
    }

    @Test
    @DisplayName("six places added at once: four are held and two are refused")
    void capHoldsUnderConcurrentAdds() throws Exception {
        users.save(AppUserEntity.builder().username("capreader").email("capreader@example.com").password("hash")
                .role(UserRole.PRO_USER).enabled(true).createdAt(LocalDateTime.of(2026, 1, 1, 12, 0)).build());
        LocalDate date = ForecastHorizon.today(clock).plusDays(2);
        List<Long> places = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            places.add(location("Example Cap " + i));
        }
        ExecutorService pool = Executors.newFixedThreadPool(6);
        CountDownLatch go = new CountDownLatch(1);
        int added = 0;
        try {
            List<Future<Boolean>> results = new ArrayList<>();
            for (Long id : places) {
                Callable<Boolean> attempt = () -> {
                    go.await();
                    try {
                        service.add("capreader", date, TargetType.SUNRISE, id);
                        return true;
                    } catch (TripPlanLimitException e) {
                        return false;
                    }
                };
                results.add(pool.submit(attempt));
            }
            go.countDown();
            for (Future<Boolean> result : results) {
                added += result.get() ? 1 : 0;
            }
        } finally {
            pool.shutdownNow();
        }

        assertThat(added).isEqualTo(4);
        assertThat(service.placesOf("capreader", date, TargetType.SUNRISE)).hasSize(4);
    }
}
