package com.gregochr.goldenhour.service.evaluation;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.SlotAtmosphereEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.repository.SlotAtmosphereRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** Unit tests for {@link WeakScoresCap}: the threshold, the exemptions and the switch. */
@ExtendWith(MockitoExtension.class)
class WeakScoresCapTest {

    private static final LocalDate DATE = LocalDate.of(2027, 1, 1);
    private static final long LOCATION_ID = 7L;

    @Mock
    private SlotAtmosphereRepository repository;

    private final WeakScoresCapProperties properties = new WeakScoresCapProperties();
    private WeakScoresCap cap;

    @BeforeEach
    void setUp() {
        cap = new WeakScoresCap(properties, repository);
    }

    private static LocationEntity location(boolean mistProne) {
        LocationEntity location = new LocationEntity();
        location.setId(LOCATION_ID);
        location.setName("Little Langdale Tarn");
        location.setMistProne(mistProne);
        return location;
    }

    private static SunsetEvaluation eval(Integer rating, Integer fiery, Integer golden) {
        return new SunsetEvaluation(rating, fiery, golden, "summary", 9, "STRONG", "Headline", "LIKELY");
    }

    private void row(TargetType event, Double inversion, String mist) {
        SlotAtmosphereEntity row = new SlotAtmosphereEntity();
        row.setInversionScore(inversion);
        row.setMistPotential(mist);
        when(repository.findByLocationIdAndEvaluationDateAndEventType(LOCATION_ID, DATE, event))
                .thenReturn(Optional.of(row));
    }

    private Integer ratingFor(boolean mistProne, TargetType event) {
        return cap.apply(location(mistProne), DATE, event, eval(4, 45, 50)).rating();
    }

    @ParameterizedTest(name = "rating {0}, red sky {1}, golden hour {2} -> {3}")
    @CsvSource(nullValues = "null", value = {
        "4, 54, 54, 3",
        "5, 54, 54, 3",
        "4, 0, 0, 3",
        "4, 55, 54, 4",
        "4, 54, 55, 4",
        "5, 55, 55, 5",
        "4, null, 54, 4",
        "4, 54, null, 4",
        "3, 10, 10, 3",
        "2, 10, 10, 2",
        "1, 10, 10, 1",
        "6, 10, 10, 6",
        "7, 10, 10, 7",
        "null, 10, 10, null",
    })
    @DisplayName("threshold: only a 4 or 5 star sky with both scores present and under 55 is cut to 3")
    void threshold(Integer rating, Integer fiery, Integer golden, Integer expected) {
        assertThat(cap.apply(location(false), DATE, TargetType.SUNRISE, eval(rating, fiery, golden)).rating())
                .isEqualTo(expected);
    }

    @Test
    @DisplayName("a capped result loses its headline and keeps everything else")
    void cappedResultDropsHeadlineOnly() {
        SunsetEvaluation capped = cap.apply(location(false), DATE, TargetType.SUNSET, eval(5, 45, 50));

        assertThat(capped).isEqualTo(
                new SunsetEvaluation(3, 45, 50, "summary", 9, "STRONG", null, "LIKELY"));
    }

    @Test
    @DisplayName("an uncapped result is the very same instance, and no readings are read")
    void uncappedIsSameInstanceAndNotQueried() {
        SunsetEvaluation sound = eval(4, 70, 65);

        assertThat(cap.apply(location(true), DATE, TargetType.SUNRISE, sound)).isSameAs(sound);
        verifyNoInteractions(repository);
    }

    @Test
    @DisplayName("switched off: nothing changes and no readings are read")
    void switchedOff() {
        properties.setEnabled(false);
        SunsetEvaluation weak = eval(4, 45, 50);

        assertThat(cap.apply(location(false), DATE, TargetType.SUNRISE, weak)).isSameAs(weak);
        verifyNoInteractions(repository);
    }

    @Test
    @DisplayName("the switch is on by default")
    void onByDefault() {
        assertThat(new WeakScoresCapProperties().isEnabled()).isTrue();
    }

    @Test
    @DisplayName("no readings row means no exemption, and Claude's own echo does not exempt")
    void noRowCaps() {
        // eval() echoes inversion 9 and mist LIKELY at a mist-prone sunrise; only the calculators count.
        assertThat(ratingFor(true, TargetType.SUNRISE)).isEqualTo(3);
    }

    @ParameterizedTest(name = "inversion {0} -> {1}")
    @CsvSource({"6.9, 3", "7.0, 4", "10.0, 4"})
    @DisplayName("an inversion score of 7 or more exempts")
    void inversionExemption(double score, int expected) {
        row(TargetType.SUNSET, score, null);

        assertThat(ratingFor(false, TargetType.SUNSET)).isEqualTo(expected);
    }

    @ParameterizedTest(name = "mist prone {0}, {1}, {2} -> {3}")
    @CsvSource(nullValues = "null", value = {
        "true, SUNRISE, LIKELY, 4",
        "true, SUNSET, LIKELY, 3",
        "false, SUNRISE, LIKELY, 3",
        "true, SUNRISE, POSSIBLE, 3",
        "true, SUNRISE, FOGBOUND, 3",
        "true, SUNRISE, NONE, 3",
        "true, SUNRISE, null, 3",
    })
    @DisplayName("mist exempts only a sunrise, at a mist_prone place, when LIKELY")
    void mistExemption(boolean mistProne, TargetType event, String mist, int expected) {
        row(event, null, mist);

        assertThat(ratingFor(mistProne, event)).isEqualTo(expected);
    }

    @Test
    @DisplayName("a failed readings read logs a warning and leaves the result as Claude rated it")
    void readFailureDoesNotCap() {
        when(repository.findByLocationIdAndEvaluationDateAndEventType(LOCATION_ID, DATE, TargetType.SUNRISE))
                .thenThrow(new RuntimeException("DB down"));
        SunsetEvaluation weak = eval(4, 45, 50);

        List<ILoggingEvent> logs = logged(() ->
                assertThat(cap.apply(location(false), DATE, TargetType.SUNRISE, weak)).isSameAs(weak));

        assertThat(logs).singleElement().satisfies(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.WARN);
            assertThat(event.getFormattedMessage()).contains("Little Langdale Tarn", "DB down");
        });
    }

    @Test
    @DisplayName("a capped result is logged once at INFO with the place, date, event, star and scores")
    void cappedResultIsLogged() {
        List<ILoggingEvent> logs = logged(() ->
                cap.apply(location(false), DATE, TargetType.SUNRISE, eval(5, 45, 50)));

        assertThat(logs).singleElement().satisfies(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.INFO);
            assertThat(event.getFormattedMessage()).isEqualTo("[WEAK SCORES CAP] Little Langdale Tarn "
                    + "2027-01-01 SUNRISE: sky 5 -> 3 (red sky 45, golden hour 50)");
        });
    }

    private static List<ILoggingEvent> logged(Runnable action) {
        ch.qos.logback.classic.Logger logger =
                (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(WeakScoresCap.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            action.run();
            return appender.list;
        } finally {
            logger.detachAppender(appender);
        }
    }
}
