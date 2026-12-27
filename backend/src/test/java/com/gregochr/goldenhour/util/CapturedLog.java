package com.gregochr.goldenhour.util;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxy;
import ch.qos.logback.core.read.ListAppender;
import org.slf4j.LoggerFactory;

import java.util.List;

/**
 * Collects what one class logs, with logger name, level, text and the exception attached, until closed.
 */
public final class CapturedLog implements AutoCloseable {

    private final ListAppender<ILoggingEvent> appender = new ListAppender<>();
    private final Logger logger;

    /**
     * Starts collecting.
     *
     * @param type the class whose logger to listen to
     */
    public CapturedLog(Class<?> type) {
        this.logger = (Logger) LoggerFactory.getLogger(type);
        appender.start();
        logger.addAppender(appender);
    }

    /**
     * Each event so far as {@code LOGGER LEVEL message}, followed by {@code | thrown} when there is one.
     *
     * @return the lines, oldest first
     */
    public List<String> lines() {
        return appender.list.stream().map(CapturedLog::render).toList();
    }

    private static String render(ILoggingEvent event) {
        String line = event.getLoggerName() + " " + event.getLevel() + " " + event.getFormattedMessage();
        return event.getThrowableProxy() instanceof ThrowableProxy proxy
                ? line + " | " + proxy.getThrowable() : line;
    }

    @Override
    public void close() {
        logger.detachAppender(appender);
    }
}
