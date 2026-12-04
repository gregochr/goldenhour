package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.service.OpenMeteoClient.CoolOffReason;
import com.gregochr.goldenhour.service.OpenMeteoClient.CoolOffState;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.web.client.RestClientResponseException;

import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Unit tests for {@link OpenMeteoCoolOff}: when a cool-off starts, extends and ends, what it tells the
 * client, and the WARN lines it writes under the client's logger category.
 */
class OpenMeteoCoolOffTest {

    /** 10:15 UTC, so "next whole hour" and "next midnight" are both distinguishable from "now + 10 min". */
    private static final Instant START = Instant.parse("2026-03-04T10:15:00Z");
    private static final long TEN_MINUTES_MS = Duration.ofMinutes(10).toMillis();

    private final AtomicLong clock = new AtomicLong(START.toEpochMilli());
    private final AtomicInteger clockReads = new AtomicInteger();
    private OpenMeteoCoolOff coolOff;
    private Logger clientLogger;
    private ListAppender<ILoggingEvent> appender;

    @BeforeEach
    void setUp() {
        coolOff = new OpenMeteoCoolOff(() -> {
            clockReads.incrementAndGet();
            return clock.get();
        });
        clientLogger = (Logger) LoggerFactory.getLogger(OpenMeteoClient.class);
        appender = new ListAppender<>();
        appender.start();
        clientLogger.addAppender(appender);
    }

    @AfterEach
    void tearDown() {
        clientLogger.detachAppender(appender);
    }

    private static RestClientResponseException tooManyRequests(String message, String body) {
        return new RestClientResponseException(message, 429, "Too Many Requests", null,
                body.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8);
    }

    private static RestClientResponseException serverError(String body) {
        return new RestClientResponseException("500 " + body, 500, "Server Error", null,
                body.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8);
    }

    private List<String> warnings() {
        return appender.list.stream().filter(e -> e.getLevel() == Level.WARN)
                .map(ILoggingEvent::getFormattedMessage).toList();
    }

    private CoolOffState state() {
        return coolOff.activeCoolOff();
    }

    @Test
    @DisplayName("With no cool-off set nothing is in force and the clock is never read")
    void noCoolOff_inForceFalse_clockUntouched() {
        assertThat(coolOff.coolOffInForce()).isFalse();
        assertThat(coolOff.activeCoolOff()).isNull();
        assertThat(coolOff.summary()).isEmpty();
        assertThat(coolOff.stopForCoolOff("forecast batch", 3)).isFalse();
        assertThat(coolOff.skipSnowFetch(4)).isFalse();
        coolOff.requireNoCoolOff();

        assertThat(clockReads).hasValue(0);
        assertThat(warnings()).isEmpty();
    }

    @Test
    @DisplayName("A concurrent-requests refusal starts a ten minute cool-off")
    void noteRefusal_concurrentRequests_startsTenMinuteCoolOff() {
        coolOff.noteRefusal(tooManyRequests("429 Too Many Requests: Too many concurrent requests", ""));

        assertThat(state().reason()).isEqualTo(CoolOffReason.CONCURRENT);
        assertThat(state().until()).isEqualTo(START.plusMillis(TEN_MINUTES_MS));
        assertThat(coolOff.coolOffInForce()).isTrue();
        assertThat(warnings()).containsExactly(
                "Open-Meteo cool-off until 10:25 UTC: " + CoolOffReason.CONCURRENT.label());
    }

    @Test
    @DisplayName("The refusal body is read too when the message does not carry it")
    void noteRefusal_reasonOnlyInBody_stillStartsCoolOff() {
        coolOff.noteRefusal(tooManyRequests("429", "{\"reason\":\"Too many concurrent requests\"}"));

        assertThat(state().reason()).isEqualTo(CoolOffReason.CONCURRENT);
    }

    @Test
    @DisplayName("A plain exception whose message names 429 and the reason is classified by message")
    void noteRefusal_plainExceptionMessage_startsCoolOff() {
        coolOff.noteRefusal(new RuntimeException("HTTP 429: Too Many Concurrent Requests"));

        assertThat(state().reason()).isEqualTo(CoolOffReason.CONCURRENT);
    }

    @Test
    @DisplayName("The hourly limit lasts to the next whole UTC hour")
    void noteRefusal_hourlyLimit_endsAtNextWholeHour() {
        coolOff.noteRefusal(tooManyRequests("429 Hourly API request limit exceeded", ""));

        assertThat(state().reason()).isEqualTo(CoolOffReason.HOURLY_LIMIT);
        assertThat(state().until()).isEqualTo(Instant.parse("2026-03-04T11:00:00Z"));
        assertThat(coolOff.summary()).contains("until 11:00 UTC (" + CoolOffReason.HOURLY_LIMIT.label() + ")");
    }

    @Test
    @DisplayName("The daily limit lasts to the next UTC midnight")
    void noteRefusal_dailyLimit_endsAtNextMidnight() {
        coolOff.noteRefusal(tooManyRequests("429 Daily API request limit exceeded", ""));

        assertThat(state().reason()).isEqualTo(CoolOffReason.DAILY_LIMIT);
        assertThat(state().until()).isEqualTo(Instant.parse("2026-03-05T00:00:00Z"));
        assertThat(coolOff.summary()).contains("until 00:00 UTC (" + CoolOffReason.DAILY_LIMIT.label() + ")");
    }

    @Test
    @DisplayName("The minutely limit and any other 429 start nothing")
    void noteRefusal_otherTooManyRequests_startsNothing() {
        coolOff.noteRefusal(tooManyRequests("429 Minutely API request limit exceeded", ""));

        assertThat(coolOff.coolOffInForce()).isFalse();
        assertThat(warnings()).isEmpty();
    }

    @Test
    @DisplayName("A non-429 failure naming a limit starts nothing")
    void noteRefusal_notA429_startsNothing() {
        coolOff.noteRefusal(serverError("Too many concurrent requests"));
        coolOff.noteRefusal(new RuntimeException("Daily API request limit"));

        assertThat(coolOff.coolOffInForce()).isFalse();
    }

    @Test
    @DisplayName("A failure with no message is ignored")
    void noteRefusal_nullMessage_startsNothing() {
        coolOff.noteRefusal(new IllegalStateException());

        assertThat(coolOff.coolOffInForce()).isFalse();
    }

    @Test
    @DisplayName("A cool-off exception is never treated as a new refusal")
    void noteRefusal_coolOffException_startsNothing() {
        coolOff.noteRefusal(new OpenMeteoCoolOffException("concurrent requests", START));

        assertThat(coolOff.coolOffInForce()).isFalse();
    }

    @Test
    @DisplayName("isConcurrentRefusal is true only for a 429 naming concurrent requests")
    void isConcurrentRefusal_classifiesByStatusAndText() {
        assertThat(coolOff.isConcurrentRefusal(
                tooManyRequests("429 Too many concurrent requests", ""))).isTrue();
        assertThat(coolOff.isConcurrentRefusal(tooManyRequests("429", "Too many concurrent requests"))).isTrue();
        assertThat(coolOff.isConcurrentRefusal(
                tooManyRequests("429 Minutely API request limit exceeded", ""))).isFalse();
        assertThat(coolOff.isConcurrentRefusal(serverError("Too many concurrent requests"))).isFalse();
        assertThat(coolOff.isConcurrentRefusal(new IllegalStateException())).isFalse();
        assertThat(coolOff.isConcurrentRefusal(new RuntimeException("429 too many concurrent requests"))).isTrue();
    }

    @Test
    @DisplayName("A later, shorter cool-off never shortens the one in force")
    void startCoolOff_shorterOrEqual_isIgnored() {
        coolOff.noteRefusal(tooManyRequests("429 Hourly API request limit exceeded", ""));
        coolOff.noteRefusal(tooManyRequests("429 Too many concurrent requests", ""));
        coolOff.startCoolOffUntil(CoolOffReason.HOURLY_LIMIT, Instant.parse("2026-03-04T11:00:00Z").toEpochMilli());

        assertThat(state().reason()).isEqualTo(CoolOffReason.HOURLY_LIMIT);
        assertThat(state().until()).isEqualTo(Instant.parse("2026-03-04T11:00:00Z"));
        assertThat(warnings()).hasSize(1);
    }

    @Test
    @DisplayName("A later, longer cool-off extends the one in force")
    void startCoolOff_longer_extends() {
        coolOff.noteRefusal(tooManyRequests("429 Too many concurrent requests", ""));
        coolOff.noteRefusal(tooManyRequests("429 Daily API request limit exceeded", ""));

        assertThat(state().reason()).isEqualTo(CoolOffReason.DAILY_LIMIT);
        assertThat(state().until()).isEqualTo(Instant.parse("2026-03-05T00:00:00Z"));
        assertThat(warnings()).hasSize(2);
    }

    @Test
    @DisplayName("An expired cool-off is cleared and reads as none")
    void activeCoolOff_expired_isCleared() {
        coolOff.noteRefusal(tooManyRequests("429 Too many concurrent requests", ""));
        clock.addAndGet(TEN_MINUTES_MS);

        assertThat(coolOff.activeCoolOff()).isNull();
        assertThat(coolOff.coolOffInForce()).isFalse();
        assertThat(coolOff.summary()).isEmpty();
        coolOff.requireNoCoolOff();
    }

    @Test
    @DisplayName("A cool-off is still in force one millisecond before it ends")
    void activeCoolOff_justBeforeEnd_staysInForce() {
        coolOff.noteRefusal(tooManyRequests("429 Too many concurrent requests", ""));
        clock.addAndGet(TEN_MINUTES_MS - 1);

        assertThat(coolOff.coolOffInForce()).isTrue();
    }

    @Test
    @DisplayName("An expiry that races a fresh, longer cool-off leaves the fresh one in place")
    void activeCoolOff_replacedWhileExpiring_keepsTheReplacement() {
        coolOff.noteRefusal(tooManyRequests("429 Too many concurrent requests", ""));
        clock.addAndGet(TEN_MINUTES_MS);
        long untilMs = clock.get() + TEN_MINUTES_MS;
        AtomicInteger reads = new AtomicInteger();
        OpenMeteoCoolOff[] holder = new OpenMeteoCoolOff[1];
        holder[0] = new OpenMeteoCoolOff(() -> {
            if (reads.getAndIncrement() == 1) {
                holder[0].startCoolOffUntil(CoolOffReason.HOURLY_LIMIT, untilMs);
            }
            return clock.get();
        });
        holder[0].startCoolOff(CoolOffReason.CONCURRENT, 0);

        // The tracker is set already-expired (until == now): the check reads the clock, a "second
        // thread" replaces the cool-off in that window, and the expiry must not clear the replacement.
        assertThat(holder[0].activeCoolOff()).isNull();
        clock.set(untilMs - 1);
        assertThat(holder[0].activeCoolOff()).isNotNull();
        assertThat(holder[0].activeCoolOff().reason()).isEqualTo(CoolOffReason.HOURLY_LIMIT);
    }

    @Test
    @DisplayName("requireNoCoolOff throws the cool-off exception, with the fixed label, while one is in force")
    void requireNoCoolOff_inForce_throws() {
        coolOff.noteRefusal(tooManyRequests("429 Too many concurrent requests", ""));

        assertThatThrownBy(coolOff::requireNoCoolOff)
                .isInstanceOf(OpenMeteoCoolOffException.class)
                .hasMessage("Open-Meteo cool-off until 10:25 UTC: " + CoolOffReason.CONCURRENT.label());
    }

    @Test
    @DisplayName("A summary names the end time and the reason")
    void summary_inForce_isFixedFormat() {
        coolOff.noteRefusal(tooManyRequests("429 Too many concurrent requests", ""));

        assertThat(coolOff.summary()).contains("until 10:25 UTC (" + CoolOffReason.CONCURRENT.label() + ")");
    }

    @Test
    @DisplayName("An exhausted chunk that last failed on a timeout starts a ten minute cool-off")
    void noteExhaustedTimeout_timeout_startsCoolOff() {
        coolOff.noteExhaustedTimeout(new RuntimeException("wrapped", new SocketTimeoutException("slow")));

        assertThat(state().reason()).isEqualTo(CoolOffReason.TIMEOUTS);
        assertThat(state().until()).isEqualTo(START.plusMillis(TEN_MINUTES_MS));
    }

    @Test
    @DisplayName("An exhausted chunk that failed on anything else starts nothing")
    void noteExhaustedTimeout_otherFailure_startsNothing() {
        coolOff.noteExhaustedTimeout(new RuntimeException("boom"));

        assertThat(coolOff.coolOffInForce()).isFalse();
    }

    @Test
    @DisplayName("countTimeouts resets the streak on a non-timeout and starts nothing")
    void countTimeouts_nonTimeout_resetsStreak() {
        assertThat(coolOff.countTimeouts(new RuntimeException("boom"), 1)).isZero();

        assertThat(coolOff.coolOffInForce()).isFalse();
    }

    @Test
    @DisplayName("The first timeout in a row counts but starts no cool-off")
    void countTimeouts_firstTimeout_countsOnly() {
        assertThat(coolOff.countTimeouts(new SocketTimeoutException("slow"), 0)).isEqualTo(1);

        assertThat(coolOff.coolOffInForce()).isFalse();
    }

    @Test
    @DisplayName("The second timeout in a row starts a ten minute cool-off")
    void countTimeouts_secondTimeout_startsCoolOff() {
        int streak = coolOff.countTimeouts(new SocketTimeoutException("slow"), 1);

        assertThat(streak).isEqualTo(2);
        assertThat(state().reason()).isEqualTo(CoolOffReason.TIMEOUTS);
        assertThat(state().until()).isEqualTo(START.plusMillis(TEN_MINUTES_MS));
    }

    @Test
    @DisplayName("stopForCoolOff logs one WARN and returns true while a cool-off is in force")
    void stopForCoolOff_inForce_logsAndStops() {
        coolOff.noteRefusal(tooManyRequests("429 Too many concurrent requests", ""));
        appender.list.clear();

        assertThat(coolOff.stopForCoolOff("forecast batch", 3)).isTrue();

        assertThat(warnings()).containsExactly("Open-Meteo forecast batch stopping early: cooling off until "
                + "10:25 UTC (" + CoolOffReason.CONCURRENT.label() + "), 3 chunk(s) left unfetched");
    }

    @Test
    @DisplayName("skipSnowFetch logs one WARN and returns true while a cool-off is in force")
    void skipSnowFetch_inForce_logsAndSkips() {
        coolOff.noteRefusal(tooManyRequests("429 Too many concurrent requests", ""));
        appender.list.clear();

        assertThat(coolOff.skipSnowFetch(7)).isTrue();

        assertThat(warnings()).containsExactly("Snow state fetch skipped: Open-Meteo cooling off until "
                + "10:25 UTC (" + CoolOffReason.CONCURRENT.label() + "), 7 points not fetched");
    }
}
