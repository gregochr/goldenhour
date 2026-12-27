package com.gregochr.goldenhour.util;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import org.slf4j.LoggerFactory;

import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Collects what one class logs, by that class's logger name, until closed.
 */
public final class CapturedWarnings implements AutoCloseable {

    private final ListAppender<ILoggingEvent> appender = new ListAppender<>();
    private final Logger logger;

    /**
     * Starts collecting.
     *
     * @param type the class whose logger to listen to
     */
    public CapturedWarnings(Class<?> type) {
        this.logger = (Logger) LoggerFactory.getLogger(type);
        appender.start();
        logger.addAppender(appender);
    }

    /**
     * Each event so far as {@code LEVEL message}.
     *
     * @return the lines, oldest first
     */
    public List<String> lines() {
        return appender.list.stream().map(e -> e.getLevel() + " " + e.getFormattedMessage()).toList();
    }

    /**
     * Asserts that exactly these messages have been logged, each as a warning, in this order.
     *
     * @param messages the formatted messages
     */
    public void assertWarned(String... messages) {
        assertThat(lines()).containsExactly(Arrays.stream(messages).map("WARN "::concat).toArray(String[]::new));
    }

    @Override
    public void close() {
        logger.detachAppender(appender);
    }
}
