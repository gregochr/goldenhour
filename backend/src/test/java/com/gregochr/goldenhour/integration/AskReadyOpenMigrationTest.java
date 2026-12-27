package com.gregochr.goldenhour.integration;

import com.gregochr.goldenhour.repository.AskReadyOpenRepository;
import com.gregochr.goldenhour.service.ask.AskReadyOpenStore;
import com.gregochr.goldenhour.service.ask.ReadyQuestion;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.AuthorityUtils;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Proves V245 against a real Postgres (Flyway runs every migration in {@link IntegrationTestBase}): the
 * {@code ask_ready_open} columns, the unique {@code (opened_on, question, reader_role)} key, the non-negative check,
 * and that presses arriving together are all counted through the first row's insert race.
 *
 * <p>CI-only: it needs the Postgres Testcontainer. The same store logic is proven locally on H2 by
 * {@code AskReadyOpenStoreTest}.
 */
class AskReadyOpenMigrationTest extends IntegrationTestBase {

    private static final LocalDate DAY = LocalDate.of(2026, 10, 6);

    private static final Authentication PRO = UsernamePasswordAuthenticationToken.authenticated("reader", "n/a",
            AuthorityUtils.createAuthorityList("ROLE_PRO_USER"));

    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private AskReadyOpenRepository opens;
    @Autowired
    private AskReadyOpenStore store;

    @AfterEach
    void clean() {
        jdbc.update("DELETE FROM ask_ready_open");
    }

    @Test
    @DisplayName("ask_ready_open has the expected columns, types and nullability, and no user column")
    void columnsExist() {
        List<Map<String, Object>> columns = jdbc.queryForList(
                "SELECT column_name, data_type, is_nullable FROM information_schema.columns "
                        + "WHERE table_name = 'ask_ready_open' ORDER BY column_name");

        assertThat(columns).extracting(c -> c.get("column_name"), c -> c.get("data_type"),
                        c -> c.get("is_nullable"))
                .containsExactly(
                        org.assertj.core.api.Assertions.tuple("id", "bigint", "NO"),
                        org.assertj.core.api.Assertions.tuple("opened_on", "date", "NO"),
                        org.assertj.core.api.Assertions.tuple("opens", "integer", "NO"),
                        org.assertj.core.api.Assertions.tuple("question", "character varying", "NO"),
                        org.assertj.core.api.Assertions.tuple("reader_role", "character varying", "NO"));
    }

    @Test
    @DisplayName("(opened_on, question, reader_role) is unique and the count can never be negative")
    void constraints() {
        opens.insertFirst(DAY, "BEST_NEXT", "PRO_USER");

        assertThatThrownBy(() -> opens.insertFirst(DAY, "BEST_NEXT", "PRO_USER"))
                .isInstanceOf(DataIntegrityViolationException.class);
        opens.insertFirst(DAY.plusDays(1), "BEST_NEXT", "PRO_USER");
        opens.insertFirst(DAY, "SNOW_TOPS", "PRO_USER");
        opens.insertFirst(DAY, "BEST_NEXT", "ADMIN");
        assertThatThrownBy(() -> jdbc.update("UPDATE ask_ready_open SET opens = -1"))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("presses that arrive together, the first ones racing to create the row, are all counted")
    void concurrentPressesAreAllCounted() throws Exception {
        int threads = 12;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        try {
            CountDownLatch go = new CountDownLatch(1);
            List<Future<?>> futures = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                futures.add(pool.submit(() -> {
                    go.await();
                    store.record(ReadyQuestion.BEST_NEXT, PRO);
                    return null;
                }));
            }
            go.countDown();
            for (Future<?> future : futures) {
                future.get();
            }

            assertThat(jdbc.queryForObject("SELECT count(*) FROM ask_ready_open", Integer.class)).isEqualTo(1);
            assertThat(jdbc.queryForObject("SELECT opens FROM ask_ready_open", Integer.class)).isEqualTo(threads);
        } finally {
            pool.shutdownNow();
        }
    }
}
