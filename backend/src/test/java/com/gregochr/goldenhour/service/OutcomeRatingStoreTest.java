package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.entity.OutcomeRatingEntity;
import com.gregochr.goldenhour.entity.SeenTag;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.repository.OutcomeRatingRepository;
import com.gregochr.goldenhour.service.OutcomeRatingStore.RatedRun;
import com.gregochr.goldenhour.service.OutcomeRatingStore.RatingWrite;
import com.gregochr.goldenhour.service.OutcomeRatingStore.Write;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * {@link OutcomeRatingStore} on H2 with the schema generated from the entity: insert, replace in
 * place, the first-rating insert race (12 threads, one row), and the two branches that are not a
 * race. The tests run outside a test transaction ({@code NOT_SUPPORTED}) so each repository call
 * commits as it does in production and the threads genuinely race — the very property the store's
 * "no {@code @Transactional}" rule protects. The production SQL dialect is exercised by V177's
 * Testcontainers test in CI.
 */
@DataJpaTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class OutcomeRatingStoreTest {

    private static final LocalDate DAY = LocalDate.of(2026, 10, 14);
    private static final Instant EVENT = Instant.parse("2026-10-14T06:41:00Z");
    private static final Instant T1 = Instant.parse("2026-10-14T09:00:00Z");
    private static final Instant T2 = Instant.parse("2026-10-14T10:00:00Z");
    private static final Instant RUN_AT = Instant.parse("2026-10-14T01:05:00Z");
    private static final RatedRun RUN = new RatedRun(7L, RUN_AT, 99L, 4);
    private static final String BUILD = "v2.28.0";
    private static final long USER = 11L;
    private static final long LOCATION = 22L;

    @Autowired
    private OutcomeRatingRepository repository;

    private OutcomeRatingStore store() {
        return new OutcomeRatingStore(repository, new AppBuild(BUILD));
    }

    @AfterEach
    void clean() {
        repository.deleteAll();
    }

    @Test
    @DisplayName("a first rating inserts one row carrying every column, created and updated at the same instant")
    void firstRating_insertsEveryColumn() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, null, Write.BOTH, EVENT, RUN, T1));

        List<OutcomeRatingEntity> rows = repository.findAll();
        assertThat(rows).hasSize(1);
        OutcomeRatingEntity row = rows.getFirst();
        assertThat(row.getUserId()).isEqualTo(USER);
        assertThat(row.getLocationId()).isEqualTo(LOCATION);
        assertThat(row.getEventDate()).isEqualTo(DAY);
        assertThat(row.getEventType()).isEqualTo(TargetType.SUNRISE);
        assertThat(row.getRating()).isEqualTo(4);
        assertThat(row.getEventTime()).isEqualTo(EVENT);
        assertThat(row.getPipelineRunId()).isEqualTo(7L);
        assertThat(row.getForecastRunAt()).isEqualTo(RUN_AT);
        assertThat(row.getForecastEvaluationId()).isEqualTo(99L);
        assertThat(row.getForecastRating()).isEqualTo(4);
        assertThat(row.getAppBuild()).as("V182: the release that wrote the rating").isEqualTo(BUILD);
        assertThat(row.getCreatedAt()).isEqualTo(T1);
        assertThat(row.getUpdatedAt()).isEqualTo(T1);
    }

    @Test
    @DisplayName("'didn't see it' and a slot with no forecast behind it store NULLs, not zeros")
    void notSeen_withNoForecast_storesNulls() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNSET, null, null, Write.BOTH, EVENT,
                RatedRun.NONE, T1));

        OutcomeRatingEntity row = repository.findAll().getFirst();
        assertThat(row.getRating()).isNull();
        assertThat(row.getPipelineRunId()).isNull();
        assertThat(row.getForecastRunAt()).isNull();
        assertThat(row.getForecastEvaluationId()).isNull();
        assertThat(row.getForecastRating()).isNull();
        assertThat(row.getEventTime()).isEqualTo(EVENT);
        assertThat(row.getAppBuild()).as("a rating with no forecast still records its own build")
                .isEqualTo(BUILD);
    }

    @Test
    @DisplayName("V187: a first rating stores its seen tag; a rating without one stores NULL")
    void firstRating_storesTheSeenTag() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, SeenTag.MIST, Write.BOTH, EVENT,
                RUN, T1));
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNSET, 3, null, Write.BOTH, EVENT, RUN, T1));

        assertThat(repository.findAll()).extracting(OutcomeRatingEntity::getEventType,
                OutcomeRatingEntity::getSeen).containsExactlyInAnyOrder(
                org.assertj.core.api.Assertions.tuple(TargetType.SUNRISE, SeenTag.MIST),
                org.assertj.core.api.Assertions.tuple(TargetType.SUNSET, null));
    }

    @Test
    @DisplayName("V187: a re-rate writes the tag it is given - replacing one, or clearing it with null")
    void reRate_writesTheGivenTag() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, SeenTag.MIST, Write.BOTH, EVENT,
                RUN, T1));

        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, SeenTag.INVERSION, Write.BOTH,
                EVENT, RUN, T2));
        assertThat(repository.findAll().getFirst().getSeen()).isEqualTo(SeenTag.INVERSION);

        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, null, Write.BOTH, EVENT, RUN, T2));
        assertThat(repository.findAll().getFirst().getSeen()).isNull();
        assertThat(repository.count()).isEqualTo(1);
    }

    @Test
    @DisplayName("V187: 'didn't see it' stores NOT_SEEN with no star")
    void notSeen_storesNotSeen() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, null, SeenTag.NOT_SEEN, Write.BOTH,
                EVENT, RatedRun.NONE, T1));

        OutcomeRatingEntity row = repository.findAll().getFirst();
        assertThat(row.getRating()).isNull();
        assertThat(row.getSeen()).isEqualTo(SeenTag.NOT_SEEN);
    }

    @Test
    @DisplayName("a second rating replaces the first in place: one row, every changeable column new, "
            + "created_at kept")
    void secondRating_replacesInPlace() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, null, Write.BOTH, EVENT, RUN, T1));

        new OutcomeRatingStore(repository, new AppBuild("v2.29.0")).upsert(new RatingWrite(USER, LOCATION, DAY,
                TargetType.SUNRISE, null, null, Write.BOTH, EVENT.plusSeconds(60), RatedRun.NONE, T2));

        assertThat(repository.count()).isEqualTo(1);
        OutcomeRatingEntity row = repository.findAll().getFirst();
        assertThat(row.getRating()).as("'didn't see it' replaced the 4").isNull();
        assertThat(row.getEventTime()).isEqualTo(EVENT.plusSeconds(60));
        assertThat(row.getPipelineRunId()).isNull();
        assertThat(row.getForecastEvaluationId()).isNull();
        assertThat(row.getForecastRating()).isNull();
        assertThat(row.getAppBuild()).as("the rating was made again, so by the build now running")
                .isEqualTo("v2.29.0");
        assertThat(row.getCreatedAt()).isEqualTo(T1);
        assertThat(row.getUpdatedAt()).isEqualTo(T2);
    }

    @Test
    @DisplayName("another user, another location, the other event type and another date are other rows")
    void otherKeys_areOtherRows() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, null, Write.BOTH, EVENT, RUN, T1));
        store().upsert(new RatingWrite(USER + 1, LOCATION, DAY, TargetType.SUNRISE, 2, null, Write.BOTH, EVENT, RUN,
                T1));
        store().upsert(new RatingWrite(USER, LOCATION + 1, DAY, TargetType.SUNRISE, 3, null, Write.BOTH, EVENT, RUN,
                T1));
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNSET, 5, null, Write.BOTH, EVENT, RUN, T1));
        store().upsert(new RatingWrite(USER, LOCATION, DAY.minusDays(1), TargetType.SUNRISE, 1, null, Write.BOTH,
                EVENT, RUN, T1));

        assertThat(repository.findAll()).extracting(OutcomeRatingEntity::getRating)
                .containsExactlyInAnyOrder(4, 2, 3, 5, 1);
    }

    private OutcomeRatingEntity row() {
        return repository.findAll().getFirst();
    }

    @Test
    @DisplayName("TAG write: sets the tag and leaves the stored star, provenance and build alone, even when "
            + "the request carries a different star")
    void tagWrite_neverWritesTheStar() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 5, null, Write.BOTH, EVENT, RUN, T1));

        // The reader's stale screen says 3; the stored star is 5.
        new OutcomeRatingStore(repository, new AppBuild("v2.30.0")).upsert(new RatingWrite(USER, LOCATION, DAY,
                TargetType.SUNRISE, 3, SeenTag.MIST, Write.TAG, EVENT.plusSeconds(99), RatedRun.NONE, T2));

        OutcomeRatingEntity row = row();
        assertThat(row.getSeen()).isEqualTo(SeenTag.MIST);
        assertThat(row.getRating()).as("the star the request carried is ignored").isEqualTo(5);
        assertThat(row.getEventTime()).isEqualTo(EVENT);
        assertThat(row.getPipelineRunId()).isEqualTo(7L);
        assertThat(row.getForecastRating()).isEqualTo(4);
        assertThat(row.getAppBuild()).as("the star was not rewritten, so its build is not restamped")
                .isEqualTo(BUILD);
        assertThat(row.getUpdatedAt()).isEqualTo(T2);
    }

    @Test
    @DisplayName("TAG write: null clears the tag, and still leaves the star alone")
    void tagWrite_nullClears() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, SeenTag.COLOUR, Write.BOTH, EVENT,
                RUN, T1));

        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 1, null, Write.TAG, EVENT, RUN, T2));

        assertThat(row().getSeen()).isNull();
        assertThat(row().getRating()).isEqualTo(4);
    }

    @Test
    @DisplayName("RATING write: sets the star and leaves a compatible tag alone - whatever tag the request "
            + "object carried")
    void ratingWrite_keepsACompatibleTag() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, SeenTag.MIST, Write.BOTH, EVENT,
                RUN, T1));

        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 2, SeenTag.FLAT, Write.RATING, EVENT,
                RUN, T2));

        assertThat(row().getRating()).isEqualTo(2);
        assertThat(row().getSeen()).as("a RATING write never writes the tag it is handed")
                .isEqualTo(SeenTag.MIST);
    }

    @Test
    @DisplayName("RATING write: a sighting tag does not survive 'didn't see it'")
    void ratingWrite_dropsASightingBesideNoStar() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, SeenTag.COLOUR, Write.BOTH, EVENT,
                RUN, T1));

        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, null, null, Write.RATING, EVENT, RUN,
                T2));

        assertThat(row().getRating()).isNull();
        assertThat(row().getSeen()).isNull();
    }

    @Test
    @DisplayName("RATING write: NOT_SEEN does not survive a star")
    void ratingWrite_dropsNotSeenBesideAStar() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, null, SeenTag.NOT_SEEN, Write.BOTH,
                EVENT, RatedRun.NONE, T1));

        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, null, Write.RATING, EVENT, RUN, T2));

        assertThat(row().getRating()).isEqualTo(4);
        assertThat(row().getSeen()).isNull();
    }

    @Test
    @DisplayName("RATING write: NOT_SEEN stays beside a new 'didn't see it', and an untagged row stays untagged")
    void ratingWrite_keepsNotSeenBesideNoStarAndNullStaysNull() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, null, SeenTag.NOT_SEEN, Write.BOTH,
                EVENT, RatedRun.NONE, T1));
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, null, null, Write.RATING, EVENT,
                RatedRun.NONE, T2));
        assertThat(row().getSeen()).isEqualTo(SeenTag.NOT_SEEN);

        repository.deleteAll();
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, null, Write.BOTH, EVENT, RUN, T1));
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 5, null, Write.RATING, EVENT, RUN, T2));
        assertThat(row().getSeen()).isNull();
        assertThat(row().getRating()).isEqualTo(5);
    }

    @Test
    @DisplayName("BOTH write: 'didn't see it' and its tag land in one statement")
    void bothWrite_notSeenAndItsTag() {
        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 4, SeenTag.MIST, Write.BOTH, EVENT,
                RUN, T1));

        store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, null, SeenTag.NOT_SEEN, Write.BOTH,
                EVENT, RatedRun.NONE, T2));

        assertThat(row().getRating()).isNull();
        assertThat(row().getSeen()).isEqualTo(SeenTag.NOT_SEEN);
    }

    @Test
    @DisplayName("TAG write: a pairing CHECK violation (the star changed underneath) is a 409, not a 500")
    void tagWrite_checkViolationIs409() {
        OutcomeRatingRepository mocked = mock(OutcomeRatingRepository.class);
        when(mocked.existsByUserIdAndLocationIdAndEventDateAndEventType(anyLong(), anyLong(), any(), any()))
                .thenReturn(true);
        when(mocked.updateSeen(anyLong(), anyLong(), any(), any(), any(), any()))
                .thenThrow(new DataIntegrityViolationException("ck_outcome_rating_seen_pairs_rating"));

        assertThatThrownBy(() -> new OutcomeRatingStore(mocked, new AppBuild(BUILD)).upsert(new RatingWrite(USER,
                LOCATION, DAY, TargetType.SUNRISE, 3, SeenTag.MIST, Write.TAG, EVENT, RUN, T1)))
                .isInstanceOfSatisfying(org.springframework.web.server.ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode().value()).isEqualTo(409);
                    assertThat(e.getReason()).isEqualTo("The rating changed \u2014 reload and try again");
                });
    }

    @Test
    @DisplayName("RATING and BOTH writes do not turn an integrity failure into a 409 - only the tag-only "
            + "statement can lose to a changed star")
    void otherWritesKeepTheirIntegrityFailures() {
        OutcomeRatingRepository mocked = mock(OutcomeRatingRepository.class);
        when(mocked.existsByUserIdAndLocationIdAndEventDateAndEventType(anyLong(), anyLong(), any(), any()))
                .thenReturn(true);
        DataIntegrityViolationException failure = new DataIntegrityViolationException("boom");
        when(mocked.updateRating(anyLong(), anyLong(), any(), any(), any(), anyBoolean(), any(), any(), any(),
                any(), any(), any(), any())).thenThrow(failure);

        assertThatThrownBy(() -> new OutcomeRatingStore(mocked, new AppBuild(BUILD)).upsert(new RatingWrite(USER,
                LOCATION, DAY, TargetType.SUNRISE, 3, null, Write.RATING, EVENT, RUN, T1)))
                .isSameAs(failure);
    }

    @Test
    @DisplayName("twelve first ratings racing for one slot leave exactly one row, and nobody throws")
    void firstRatingRace_leavesOneRow() throws Exception {
        int threads = 12;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<?>> futures = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            int rating = 1 + (i % 5);
            Instant at = T1.plusSeconds(i);
            futures.add(pool.submit(() -> {
                start.await();
                store().upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, rating, null, Write.BOTH,
                        EVENT, RUN, at));
                return null;
            }));
        }
        start.countDown();
        for (Future<?> future : futures) {
            future.get();
        }
        pool.shutdown();

        assertThat(repository.count()).isEqualTo(1);
        assertThat(repository.findAll().getFirst().getRating()).isBetween(1, 5);
    }

    @Test
    @DisplayName("an insert that fails while the row still does not exist is rethrown, not read as a race")
    void insertFailureWithNoRow_isRethrown() {
        OutcomeRatingRepository mocked = mock(OutcomeRatingRepository.class);
        when(mocked.existsByUserIdAndLocationIdAndEventDateAndEventType(anyLong(), anyLong(), any(), any()))
                .thenReturn(false);
        DataIntegrityViolationException fk = new DataIntegrityViolationException("foreign key");
        when(mocked.insertRow(anyLong(), anyLong(), any(), any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any())).thenThrow(fk);

        assertThatThrownBy(() -> new OutcomeRatingStore(mocked, new AppBuild(BUILD))
                .upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 3, null, Write.BOTH, EVENT, RUN, T1)))
                .isSameAs(fk);
        verify(mocked, never()).updateRow(anyLong(), anyLong(), any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("a lost race (insert fails, row exists now) falls through to the update")
    void lostRace_updatesTheWinnersRow() {
        OutcomeRatingRepository mocked = mock(OutcomeRatingRepository.class);
        when(mocked.existsByUserIdAndLocationIdAndEventDateAndEventType(anyLong(), anyLong(), any(), any()))
                .thenReturn(false, true);
        when(mocked.insertRow(anyLong(), anyLong(), any(), any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any())).thenThrow(new DataIntegrityViolationException("uq_outcome_rating_slot"));
        when(mocked.updateRow(anyLong(), anyLong(), any(), any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any())).thenReturn(1);

        new OutcomeRatingStore(mocked, new AppBuild(BUILD))
                .upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 3, null, Write.BOTH, EVENT, RUN, T1));

        verify(mocked, times(1)).updateRow(USER, LOCATION, DAY, TargetType.SUNRISE, 3, EVENT, 7L, RUN_AT,
                99L, 4, BUILD, T1, null);
    }

    @Test
    @DisplayName("an update that touches no row (the row vanished) is an error, never a silent success")
    void updateTouchingNothing_throws() {
        OutcomeRatingRepository mocked = mock(OutcomeRatingRepository.class);
        when(mocked.existsByUserIdAndLocationIdAndEventDateAndEventType(anyLong(), anyLong(), any(), any()))
                .thenReturn(true);
        when(mocked.updateRow(anyLong(), anyLong(), any(), any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any())).thenReturn(0);

        assertThatThrownBy(() -> new OutcomeRatingStore(mocked, new AppBuild(BUILD))
                .upsert(new RatingWrite(USER, LOCATION, DAY, TargetType.SUNRISE, 3, null, Write.BOTH, EVENT, RUN, T1)))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("rating of location 22");
    }
}
