package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.OutcomeRatingEntity;
import com.gregochr.goldenhour.entity.SeenTag;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.OutcomeRatingDto;
import com.gregochr.goldenhour.model.SeenChoice;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.OutcomeRatingRepository;
import com.gregochr.goldenhour.service.AsOfEventResolver.AsOfEvent;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.web.server.ResponseStatusException;

import java.lang.reflect.AnnotatedElement;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Optional;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Every way {@link OutcomeRatingService#rate} writes a rating, through the REAL
 * {@link OutcomeRatingStore}: the statement chosen, its arguments in order, the order of the reads and
 * writes around it, the answer, the refusal that wins when two apply, and the log lines. The repository
 * is mocked with exact arguments, so a value bound to the wrong column fails.
 */
@ExtendWith(MockitoExtension.class)
class OutcomeRatingWriteModesTest {

    private static final Instant NOW = Instant.parse("2026-10-15T12:00:00Z");
    private static final LocalDate DAY = LocalDate.of(2026, 10, 15);
    private static final LocalDateTime SUNRISE = LocalDateTime.of(2026, 10, 15, 5, 41);
    private static final Instant SUNRISE_INSTANT = SUNRISE.toInstant(ZoneOffset.UTC);
    private static final Instant RUN_AT = Instant.parse("2026-10-15T01:05:00Z");
    private static final Instant STORED_AT = Instant.parse("2026-10-15T12:00:05Z");
    private static final Instant STORED_RUN_AT = Instant.parse("2026-10-14T13:00:00Z");
    private static final String BUILD = "v2.30.0";
    private static final long USER_ID = 5L;
    private static final long LOCATION_ID = 10L;
    /** Resolver's answer: evaluation 99, run at {@code RUN_AT}, pipeline run 7, star 2. */
    private static final AsOfEvent SERVED = new AsOfEvent(null, 99L, RUN_AT, 7L, 2, null);

    @Mock
    private OutcomeRatingRepository repository;
    @Mock
    private AppUserRepository userRepository;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private SolarEventFreshness solarEventFreshness;
    @Mock
    private AsOfEventResolver resolver;

    private final LocationEntity location = LocationEntity.builder().id(LOCATION_ID).name("Hartside")
            .lat(54.7).lon(-2.2).build();
    private final ListAppender<ILoggingEvent> appender = new ListAppender<>();
    private final Logger storeLog = (Logger) LoggerFactory.getLogger(OutcomeRatingStore.class);
    private Level storeLevel;
    private OutcomeRatingService service;

    @BeforeEach
    void setUp() {
        service = new OutcomeRatingService(new OutcomeRatingStore(repository, new AppBuild(BUILD)), repository,
                userRepository, locationRepository, solarEventFreshness, resolver,
                Clock.fixed(NOW, ZoneOffset.UTC));
        storeLevel = storeLog.getLevel();
        storeLog.setLevel(Level.DEBUG);
        appender.start();
        storeLog.addAppender(appender);
    }

    @AfterEach
    void detach() {
        storeLog.detachAppender(appender);
        storeLog.setLevel(storeLevel);
    }

    private void readerAndPlace() {
        AppUserEntity user = new AppUserEntity();
        user.setId(USER_ID);
        user.setUsername("pro");
        when(userRepository.findByUsername("pro")).thenReturn(Optional.of(user));
        when(locationRepository.findById(LOCATION_ID)).thenReturn(Optional.of(location));
    }

    private void sunrise() {
        readerAndPlace();
        when(solarEventFreshness.eventTime(location, DAY, TargetType.SUNRISE)).thenReturn(SUNRISE);
    }

    private void resolves() {
        when(resolver.resolve(location, DAY, TargetType.SUNRISE, SUNRISE_INSTANT)).thenReturn(SERVED);
    }

    private static OutcomeRatingEntity row(Integer rating, SeenTag seen) {
        return OutcomeRatingEntity.builder().userId(USER_ID).locationId(LOCATION_ID).eventDate(DAY)
                .eventType(TargetType.SUNRISE).rating(rating).seen(seen).eventTime(SUNRISE_INSTANT)
                .pipelineRunId(3L).forecastRunAt(STORED_RUN_AT).forecastEvaluationId(88L).forecastRating(1)
                .createdAt(NOW).updatedAt(STORED_AT).build();
    }

    private void found(OutcomeRatingEntity first, OutcomeRatingEntity second) {
        when(repository.findByUserIdAndLocationIdAndEventDateAndEventType(USER_ID, LOCATION_ID, DAY,
                TargetType.SUNRISE)).thenReturn(Optional.ofNullable(first), Optional.ofNullable(second));
    }

    private void rowExists(Boolean first, Boolean... then) {
        when(repository.existsByUserIdAndLocationIdAndEventDateAndEventType(USER_ID, LOCATION_ID, DAY,
                TargetType.SUNRISE)).thenReturn(first, then);
    }

    private OutcomeRatingDto rate(Integer rating, SeenChoice seen) {
        return service.rate("pro", LOCATION_ID, DAY, TargetType.SUNRISE, rating, seen);
    }

    private void verifyFind(InOrder order) {
        order.verify(repository).findByUserIdAndLocationIdAndEventDateAndEventType(USER_ID, LOCATION_ID, DAY,
                TargetType.SUNRISE);
    }

    private void verifyExists(InOrder order) {
        order.verify(repository).existsByUserIdAndLocationIdAndEventDateAndEventType(USER_ID, LOCATION_ID,
                DAY, TargetType.SUNRISE);
    }

    private InOrder order() {
        return inOrder(userRepository, locationRepository, solarEventFreshness, repository, resolver);
    }

    private InOrder verifyLookups() {
        InOrder order = order();
        order.verify(userRepository).findByUsername("pro");
        order.verify(locationRepository).findById(LOCATION_ID);
        order.verify(solarEventFreshness).eventTime(location, DAY, TargetType.SUNRISE);
        verifyFind(order);
        return order;
    }

    private void nothingElse() {
        verifyNoMoreInteractions(userRepository, locationRepository, solarEventFreshness, repository, resolver);
    }

    // ── a new row ───────────────────────────────────────────────────────────────

    private void insertIsWritten(Integer rating, SeenChoice seen, String storedTag, SeenTag answeredTag) {
        sunrise();
        resolves();
        found(null, null);
        rowExists(false);

        OutcomeRatingDto dto = rate(rating, seen);

        InOrder order = verifyLookups();
        order.verify(resolver).resolve(location, DAY, TargetType.SUNRISE, SUNRISE_INSTANT);
        verifyExists(order);
        order.verify(repository).insertRow(USER_ID, LOCATION_ID, DAY, "SUNRISE", rating, SUNRISE_INSTANT, 7L,
                RUN_AT, 99L, 2, BUILD, NOW, storedTag);
        nothingElse();
        assertThat(dto).isEqualTo(new OutcomeRatingDto(LOCATION_ID, "Hartside", DAY, TargetType.SUNRISE,
                rating, NOW, RUN_AT, 7L, 2, answeredTag));
        assertThat(appender.list).isEmpty();
    }

    @Test
    @DisplayName("new, star only: one insert, no tag")
    void newStarOnly() {
        insertIsWritten(4, null, null, null);
    }

    @Test
    @DisplayName("new, star with a tag: one insert carrying the tag")
    void newStarAndTag() {
        insertIsWritten(4, new SeenChoice(SeenTag.MIST), "MIST", SeenTag.MIST);
    }

    @Test
    @DisplayName("new, star with a clear: one insert with no tag")
    void newStarAndClear() {
        insertIsWritten(4, SeenChoice.CLEAR, null, null);
    }

    @Test
    @DisplayName("new, didn't see it, tagged NOT_SEEN")
    void newNotSeen() {
        insertIsWritten(null, new SeenChoice(SeenTag.NOT_SEEN), "NOT_SEEN", SeenTag.NOT_SEEN);
    }

    // ── an existing row: one statement, chosen from the request ─────────────────

    private OutcomeRatingDto storedDto(Integer rating, SeenTag seen) {
        return new OutcomeRatingDto(LOCATION_ID, "Hartside", DAY, TargetType.SUNRISE, rating, STORED_AT,
                STORED_RUN_AT, 3L, 1, seen);
    }

    private void existing(Integer storedRating, SeenTag storedSeen) {
        sunrise();
        found(row(2, SeenTag.FLAT), row(storedRating, storedSeen));
        rowExists(true);
    }

    @Test
    @DisplayName("changed star, no seen sent: the rating statement, the first provenance, the stored answer")
    void changedRating() {
        existing(4, SeenTag.FLAT);
        when(repository.updateRating(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, 4, true, SUNRISE_INSTANT, 3L,
                STORED_RUN_AT, 88L, 1, BUILD, NOW)).thenReturn(1);

        OutcomeRatingDto dto = rate(4, null);

        InOrder order = verifyLookups();
        verifyExists(order);
        order.verify(repository).updateRating(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, 4, true,
                SUNRISE_INSTANT, 3L, STORED_RUN_AT, 88L, 1, BUILD, NOW);
        verifyFind(order);
        nothingElse();
        verifyNoInteractions(resolver);
        assertThat(dto).isEqualTo(storedDto(4, SeenTag.FLAT));
    }

    @Test
    @DisplayName("unchanged star sent again is still one rating statement, restamped with now and the build")
    void unchangedRating() {
        existing(2, SeenTag.FLAT);
        when(repository.updateRating(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, 2, true, SUNRISE_INSTANT, 3L,
                STORED_RUN_AT, 88L, 1, BUILD, NOW)).thenReturn(1);

        assertThat(rate(2, null)).isEqualTo(storedDto(2, SeenTag.FLAT));
    }

    @Test
    @DisplayName("didn't see it with no seen sent: the rating statement with hasRating false")
    void ratingCleared() {
        existing(null, null);
        when(repository.updateRating(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, null, false, SUNRISE_INSTANT,
                3L, STORED_RUN_AT, 88L, 1, BUILD, NOW)).thenReturn(1);

        assertThat(rate(null, null)).isEqualTo(storedDto(null, null));
    }

    @Test
    @DisplayName("seen only: the tag statement, which never carries the star")
    void seenOnly() {
        existing(5, SeenTag.MIST);
        when(repository.updateSeen(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, SeenTag.MIST, NOW))
                .thenReturn(1);

        OutcomeRatingDto dto = rate(3, new SeenChoice(SeenTag.MIST));

        InOrder order = verifyLookups();
        verifyExists(order);
        order.verify(repository).updateSeen(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, SeenTag.MIST, NOW);
        verifyFind(order);
        nothingElse();
        assertThat(dto).isEqualTo(storedDto(5, SeenTag.MIST));
    }

    @Test
    @DisplayName("tag cleared beside a star: the tag statement with null")
    void seenCleared() {
        existing(3, null);
        when(repository.updateSeen(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, null, NOW)).thenReturn(1);

        assertThat(rate(3, SeenChoice.CLEAR)).isEqualTo(storedDto(3, null));
    }

    private void bothWrites(SeenChoice seen, SeenTag tag) {
        existing(null, tag);
        when(repository.updateRow(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, null, SUNRISE_INSTANT, 3L,
                STORED_RUN_AT, 88L, 1, BUILD, NOW, tag)).thenReturn(1);

        assertThat(rate(null, seen)).isEqualTo(storedDto(null, tag));
    }

    @Test
    @DisplayName("didn't see it naming NOT_SEEN: the one statement for both")
    void bothNotSeen() {
        bothWrites(new SeenChoice(SeenTag.NOT_SEEN), SeenTag.NOT_SEEN);
    }

    @Test
    @DisplayName("didn't see it with the tag cleared: the one statement for both")
    void bothCleared() {
        bothWrites(SeenChoice.CLEAR, null);
    }

    @Test
    @DisplayName("an earlier row with no forecast is resolved afresh and the new provenance is written")
    void provenanceFreeRow() {
        sunrise();
        resolves();
        found(OutcomeRatingEntity.builder().userId(USER_ID).locationId(LOCATION_ID).eventDate(DAY)
                .eventType(TargetType.SUNRISE).rating(3).eventTime(SUNRISE_INSTANT).createdAt(NOW)
                .updatedAt(NOW).build(), row(4, null));
        rowExists(true);
        when(repository.updateRating(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, 4, true, SUNRISE_INSTANT, 7L,
                RUN_AT, 99L, 2, BUILD, NOW)).thenReturn(1);

        assertThat(rate(4, null)).isEqualTo(storedDto(4, null));
    }

    @Test
    @DisplayName("an earlier forecast with no pipeline run (a first rating made after a restart) is kept, "
            + "not resolved again")
    void provenanceWithoutAPipelineRunIsKept() {
        sunrise();
        found(OutcomeRatingEntity.builder().userId(USER_ID).locationId(LOCATION_ID).eventDate(DAY)
                .eventType(TargetType.SUNRISE).rating(3).eventTime(SUNRISE_INSTANT).forecastRunAt(STORED_RUN_AT)
                .forecastEvaluationId(88L).forecastRating(1).createdAt(NOW).updatedAt(NOW).build(), row(4, null));
        rowExists(true);
        when(repository.updateRating(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, 4, true, SUNRISE_INSTANT, null,
                STORED_RUN_AT, 88L, 1, BUILD, NOW)).thenReturn(1);

        assertThat(rate(4, null)).isEqualTo(storedDto(4, null));
        verifyNoInteractions(resolver);
    }

    // ── no surrounding transaction ──────────────────────────────────────────────

    @Test
    @DisplayName("neither the service nor the store is transactional: the store's INSERT must be its own "
            + "transaction for a lost race to be caught")
    void noTransactionAroundAWrite() {
        for (Class<?> type : List.of(OutcomeRatingService.class, OutcomeRatingStore.class)) {
            Stream.concat(Stream.of((AnnotatedElement) type), Stream.of(type.getDeclaredMethods()))
                    .forEach(element -> assertThat(element.getAnnotations())
                            .extracting(a -> a.annotationType().getSimpleName())
                            .as("annotations on %s", element)
                            .doesNotContain("Transactional"));
        }
    }

    // ── two writes for one key ──────────────────────────────────────────────────

    /** The insert is refused as the slot's unique key would refuse it: the other first rating won. */
    private void insertLoses(Integer rating, String tag) {
        when(repository.insertRow(USER_ID, LOCATION_ID, DAY, "SUNRISE", rating, SUNRISE_INSTANT, 7L, RUN_AT, 99L, 2,
                BUILD, NOW, tag)).thenThrow(new DataIntegrityViolationException("uq_outcome_rating_slot"));
    }

    @Test
    @DisplayName("lost insert race: the same request updates the winner's row, logs one DEBUG line, and "
            + "answers from the row, so the winner's tag it kept is in the answer")
    void lostRace() {
        sunrise();
        resolves();
        found(null, row(4, SeenTag.MIST));
        rowExists(false, true);
        insertLoses(4, null);
        when(repository.updateRating(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, 4, true, SUNRISE_INSTANT, 7L,
                RUN_AT, 99L, 2, BUILD, NOW)).thenReturn(1);

        OutcomeRatingDto dto = rate(4, null);

        InOrder order = verifyLookups();
        order.verify(resolver).resolve(location, DAY, TargetType.SUNRISE, SUNRISE_INSTANT);
        verifyExists(order);
        order.verify(repository).insertRow(USER_ID, LOCATION_ID, DAY, "SUNRISE", 4, SUNRISE_INSTANT, 7L, RUN_AT,
                99L, 2, BUILD, NOW, null);
        verifyExists(order);
        order.verify(repository).updateRating(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, 4, true,
                SUNRISE_INSTANT, 7L, RUN_AT, 99L, 2, BUILD, NOW);
        verifyFind(order);
        nothingElse();
        assertThat(dto).isEqualTo(storedDto(4, SeenTag.MIST));
        assertThat(appender.list).extracting(ILoggingEvent::getLevel, ILoggingEvent::getFormattedMessage)
                .containsExactly(org.assertj.core.api.Assertions.tuple(Level.DEBUG,
                        "Lost the race to create user 5's rating of location 10 2026-10-15 SUNRISE; "
                                + "updating theirs"));
    }

    private void lostRaceWritesStarAndTag(SeenChoice seen, SeenTag tag, String insertedTag) {
        sunrise();
        resolves();
        found(null, row(3, tag));
        rowExists(false, true);
        insertLoses(3, insertedTag);
        when(repository.updateRow(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, 3, SUNRISE_INSTANT, 7L, RUN_AT,
                99L, 2, BUILD, NOW, tag)).thenReturn(1);

        assertThat(rate(3, seen)).isEqualTo(storedDto(3, tag));
    }

    @Test
    @DisplayName("lost insert race with a star and a tag: both are written, as the reader sent them")
    void lostRaceStarAndTag() {
        lostRaceWritesStarAndTag(new SeenChoice(SeenTag.MIST), SeenTag.MIST, "MIST");
    }

    @Test
    @DisplayName("lost insert race with a star and a cleared tag: the star is written and the tag cleared")
    void lostRaceStarAndClear() {
        lostRaceWritesStarAndTag(SeenChoice.CLEAR, null, null);
    }

    @Test
    @DisplayName("the other first rating lands between this one's read and the store's check: the star and "
            + "the tag are both written and the answer is the row")
    void rowAppearedBeforeTheInsert() {
        sunrise();
        resolves();
        found(null, row(3, SeenTag.MIST));
        rowExists(true);
        when(repository.updateRow(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, 3, SUNRISE_INSTANT, 7L, RUN_AT,
                99L, 2, BUILD, NOW, SeenTag.MIST)).thenReturn(1);

        assertThat(rate(3, new SeenChoice(SeenTag.MIST))).isEqualTo(storedDto(3, SeenTag.MIST));
    }

    @Test
    @DisplayName("a tag the star no longer fits is a 409 with one DEBUG line and no second read")
    void staleTag() {
        sunrise();
        found(row(2, null), null);
        rowExists(true);
        when(repository.updateSeen(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, SeenTag.MIST, NOW))
                .thenThrow(new DataIntegrityViolationException("ck"));

        assertThatThrownBy(() -> rate(3, new SeenChoice(SeenTag.MIST)))
                .isInstanceOfSatisfying(ResponseStatusException.class, e -> {
                    assertThat(e.getStatusCode().value()).isEqualTo(409);
                    assertThat(e.getReason()).isEqualTo(OutcomeRatingStore.STALE_RATING_MESSAGE);
                });
        InOrder order = verifyLookups();
        verifyExists(order);
        order.verify(repository).updateSeen(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, SeenTag.MIST, NOW);
        nothingElse();
        assertThat(appender.list).extracting(ILoggingEvent::getLevel, ILoggingEvent::getFormattedMessage)
                .containsExactly(org.assertj.core.api.Assertions.tuple(Level.DEBUG,
                        "Tag MIST refused for user 5's rating of location 10 2026-10-15 SUNRISE: "
                                + "the star changed"));
    }

    @Test
    @DisplayName("a row that vanishes before the update is an error naming the slot")
    void updateTouchedNothing() {
        sunrise();
        found(row(2, null), null);
        rowExists(true);
        when(repository.updateRating(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, 4, true, SUNRISE_INSTANT, 3L,
                STORED_RUN_AT, 88L, 1, BUILD, NOW)).thenReturn(0);

        assertThatThrownBy(() -> rate(4, null)).isExactlyInstanceOf(IllegalStateException.class)
                .hasMessage("Could not store user 5's rating of location 10 2026-10-15 SUNRISE");
    }

    @Test
    @DisplayName("a row that vanishes after the update is an error, not an answer from the request")
    void vanishedAfterStore() {
        sunrise();
        found(row(2, null), null);
        rowExists(true);
        when(repository.updateRating(USER_ID, LOCATION_ID, DAY, TargetType.SUNRISE, 4, true, SUNRISE_INSTANT, 3L,
                STORED_RUN_AT, 88L, 1, BUILD, NOW)).thenReturn(1);

        assertThatThrownBy(() -> rate(4, null)).isExactlyInstanceOf(IllegalStateException.class)
                .hasMessage("Rating vanished after it was stored");
    }

    // ── which refusal wins ──────────────────────────────────────────────────────

    private void refused(Long locationId, LocalDate date, TargetType type, Integer rating, SeenTag tag,
            String message) {
        assertThatThrownBy(() -> service.rate("pro", locationId, date, type, rating, new SeenChoice(tag)))
                .isExactlyInstanceOf(IllegalArgumentException.class)
                .hasMessage(message);
    }

    @Test
    @DisplayName("slot before rating before seen, and all three before any lookup")
    void requestRefusalOrder() {
        refused(null, DAY, TargetType.HOURLY, 9, SeenTag.NOT_SEEN, "locationId and eventDate are required");
        refused(LOCATION_ID, DAY, TargetType.HOURLY, 9, SeenTag.NOT_SEEN, "eventType must be SUNRISE or SUNSET");
        refused(LOCATION_ID, DAY, TargetType.SUNRISE, 9, SeenTag.NOT_SEEN, "rating must be between 1 and 5");
        refused(LOCATION_ID, DAY, TargetType.SUNRISE, 0, null, "rating must be between 1 and 5");
        refused(LOCATION_ID, DAY, TargetType.SUNRISE, 3, SeenTag.NOT_SEEN,
                "seen NOT_SEEN goes with \"didn't see it\", not a star rating");
        verifyNoInteractions(userRepository, locationRepository, solarEventFreshness, repository, resolver);
    }

    @Test
    @DisplayName("an unknown user is reported before an unknown location")
    void userBeforeLocation() {
        assertThatThrownBy(() -> rate(3, null)).isExactlyInstanceOf(NoSuchElementException.class)
                .hasMessage("User not found");
        verifyNoInteractions(locationRepository, repository);
    }

    @Test
    @DisplayName("an old window that has not happened says 'not happened', not 'too old', and reads no rating")
    void notPassedBeforeTooOld() {
        readerAndPlace();
        LocalDate old = DAY.minusDays(40);
        when(solarEventFreshness.eventTime(location, old, TargetType.SUNSET))
                .thenReturn(LocalDateTime.of(2027, 1, 1, 16, 0));

        refused(LOCATION_ID, old, TargetType.SUNSET, 3, null, "That sunset has not happened yet");
        verifyNoInteractions(repository, resolver);
    }

    @Test
    @DisplayName("too old reads no rating and resolves nothing")
    void tooOld() {
        readerAndPlace();
        LocalDate old = DAY.minusDays(25);
        when(solarEventFreshness.eventTime(location, old, TargetType.SUNSET)).thenReturn(old.atTime(16, 0));

        refused(LOCATION_ID, old, TargetType.SUNSET, 3, null, "That sunset is too old to rate");
        verifyNoInteractions(repository, resolver);
    }
}
