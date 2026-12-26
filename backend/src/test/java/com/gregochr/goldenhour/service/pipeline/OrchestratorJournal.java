package com.gregochr.goldenhour.service.pipeline;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.IThrowableProxy;
import ch.qos.logback.core.AppenderBase;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import org.mockito.Mockito;
import org.mockito.invocation.InvocationOnMock;
import org.mockito.stubbing.Answer;
import org.slf4j.LoggerFactory;

import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.stream.Collectors;

import static org.mockito.Mockito.RETURNS_DEFAULTS;

/**
 * One ordered journal of what {@link PipelineOrchestrator} does: every collaborator call with its
 * arguments and every line on its logger (level, text and the chain of throwables).
 */
final class OrchestratorJournal {

    private final List<String> lines = new CopyOnWriteArrayList<>();

    private final Map<String, Answer<Object>> answers = new HashMap<>();

    private Logger logger;

    private Level oldLevel;

    private AppenderBase<ILoggingEvent> appender;

    /** Starts journalling the orchestrator's logger. */
    void captureLog() {
        logger = (Logger) LoggerFactory.getLogger(PipelineOrchestrator.class);
        oldLevel = logger.getLevel();
        logger.setLevel(Level.TRACE);
        appender = new AppenderBase<>() {
            @Override
            protected void append(ILoggingEvent event) {
                StringBuilder thrown = new StringBuilder();
                for (IThrowableProxy t = event.getThrowableProxy(); t != null; t = t.getCause()) {
                    thrown.append(" !").append(t.getClassName()).append(": ").append(t.getMessage());
                }
                lines.add(event.getLevel() + " " + event.getFormattedMessage() + thrown);
            }
        };
        appender.start();
        logger.addAppender(appender);
    }

    void releaseLog() {
        logger.detachAppender(appender);
        logger.setLevel(oldLevel);
    }

    /** Sets what a journalled mock answers to a method, given as {@code Type.method}. */
    void on(String method, Answer<Object> answer) {
        answers.put(method, answer);
    }

    void returns(String method, Object value) {
        on(method, call -> value);
    }

    void fails(String method, String message) {
        on(method, call -> {
            throw new IllegalStateException(message);
        });
    }

    <T> T mock(Class<T> type) {
        return Mockito.mock(type, call -> {
            String method = type.getSimpleName() + "." + call.getMethod().getName();
            lines.add(type.getSimpleName() + "." + describe(call));
            return answers.getOrDefault(method, RETURNS_DEFAULTS).answer(call);
        });
    }

    void add(String line) {
        lines.add(line);
    }

    List<String> lines() {
        return lines;
    }

    private static String describe(InvocationOnMock call) {
        return call.getMethod().getName() + Arrays.stream(call.getArguments())
                .map(OrchestratorJournal::describe)
                .collect(Collectors.joining(", ", "(", ")"));
    }

    private static String describe(Object argument) {
        if (argument instanceof PipelineRunEntity run) {
            return "run " + run.getId();
        }
        // Lambdas print an address: name them all alike
        return argument != null && argument.getClass().getName().contains("$$Lambda")
                ? "task" : String.valueOf(argument);
    }

    @SafeVarargs
    static List<String> joined(List<String>... parts) {
        return Arrays.stream(parts).flatMap(List::stream).toList();
    }
}
