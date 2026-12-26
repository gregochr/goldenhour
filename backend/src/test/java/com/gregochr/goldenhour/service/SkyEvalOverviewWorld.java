package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.config.ServedBriefingJsonConfig;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview;
import com.gregochr.goldenhour.model.skyeval.SkyRatingEvalFirstSeen;
import com.gregochr.goldenhour.model.skyeval.SkyRatingEvalFixtureAggregate;
import com.gregochr.goldenhour.repository.SchedulerJobConfigRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalResultRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalRunRepository;
import org.mockito.invocation.Invocation;
import org.mockito.invocation.InvocationOnMock;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.jackson.autoconfigure.JacksonAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import tools.jackson.databind.json.JsonMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Stream;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockingDetails;
import static org.mockito.Mockito.withSettings;

/**
 * A described Sky Eval history and the collaborators that serve it. The collaborators are not stubbed call by
 * call: each answers from its own arguments (the exchange rate from the date, a monthly figure from the basis,
 * model and ratios), so a wrong argument changes the output, and every call is recorded in order.
 */
final class SkyEvalOverviewWorld {

    /** What one request did. */
    record Outcome(String result, List<String> calls, List<String> logs) {

        String text() {
            return "RESULT\n" + result + "\nCALLS\n" + String.join("\n", calls)
                    + "\nLOGS\n" + String.join("\n", logs) + "\n";
        }
    }

    /** Builds the service under test from the world's collaborators. */
    @FunctionalInterface
    interface Subject {
        SkyEvalOverview overview(SkyEvalOverviewWorld world);
    }

    private static final JsonMapper MAPPER = apiMapper();

    final List<SkyRatingEvalRunEntity> runs = new ArrayList<>();
    final List<SkyRatingEvalFixtureAggregate> aggregates = new ArrayList<>();
    final List<SkyRatingEvalFirstSeen> firstSeen = new ArrayList<>();
    final Map<RunType, EvaluationModel> lanes = new EnumMap<>(RunType.class);
    final Map<RunType, EvaluationModel> previous = new EnumMap<>(RunType.class);
    final Map<RunType, RunCostProfileService.LaneBasis> bases = new EnumMap<>(RunType.class);
    Instant now = Instant.parse("2031-11-02T12:00:00Z");
    String headSha;
    LocalDateTime headDate;
    String headMessage;
    SchedulerJobConfigEntity job;
    boolean rateRecorded;
    boolean readFailed;
    boolean exchangeFails;

    final SkyRatingEvalRunRepository runRepository = collaborator(SkyRatingEvalRunRepository.class);
    final SkyRatingEvalResultRepository resultRepository = collaborator(SkyRatingEvalResultRepository.class);
    final SkyRatingEvalService evalService = collaborator(SkyRatingEvalService.class);
    final GitInfoService gitInfoService = collaborator(GitInfoService.class);
    final ModelSelectionService modelSelectionService = collaborator(ModelSelectionService.class);
    final ExchangeRateService exchangeRateService = collaborator(ExchangeRateService.class);
    final SchedulerJobConfigRepository jobRepository = collaborator(SchedulerJobConfigRepository.class);
    final RunCostProfileService costService = collaborator(RunCostProfileService.class);

    SkyEvalOverviewWorld() {
        lanes.put(RunType.BATCH_NEAR_TERM, EvaluationModel.SONNET_55);
        lanes.put(RunType.BATCH_FAR_TERM, EvaluationModel.HAIKU);
    }

    SkyRatingEvalOverviewService service() {
        return new SkyRatingEvalOverviewService(runRepository, resultRepository, evalService, gitInfoService,
                modelSelectionService, exchangeRateService, jobRepository, costService,
                Clock.fixed(now, ZoneOffset.UTC));
    }

    Outcome run() {
        return run(world -> world.service().overview());
    }

    Outcome run(Subject subject) {
        Logger root = (Logger) LoggerFactory.getLogger("com.gregochr.goldenhour");
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        root.addAppender(appender);
        AtomicReference<String> result = new AtomicReference<>();
        try {
            result.set(MAPPER.writerWithDefaultPrettyPrinter().writeValueAsString(subject.overview(this)));
        } catch (RuntimeException e) {
            result.set(e.getClass().getName() + ": " + e.getMessage());
        } finally {
            root.detachAppender(appender);
        }
        List<String> logs = appender.list.stream()
                .map(e -> e.getLevel() + " " + e.getLoggerName() + " " + e.getFormattedMessage()).toList();
        return new Outcome(result.get(), calls(), logs);
    }

    private List<String> calls() {
        return Stream.of(runRepository, resultRepository, evalService, gitInfoService, modelSelectionService,
                        exchangeRateService, jobRepository, costService)
                .flatMap(m -> mockingDetails(m).getInvocations().stream())
                .sorted(Comparator.comparingInt(Invocation::getSequenceNumber))
                .map(i -> name(i) + "." + i.getMethod().getName()
                        + List.of(i.getArguments()))
                .toList();
    }

    private static String name(Invocation call) {
        return mockingDetails(call.getMock()).getMockCreationSettings().getMockName().toString();
    }

    private <T> T collaborator(Class<T> type) {
        return mock(type, withSettings().name(type.getSimpleName()).defaultAnswer(this::answer));
    }

    private Object answer(InvocationOnMock call) {
        Object[] args = call.getArguments();
        return switch (call.getMethod().getName()) {
            case "findTop500ByOrderByRunTimestampDesc" -> runs;
            case "aggregateByRunAndFixture" -> aggregates;
            case "firstSeenByFixture" -> firstSeen;
            case "getCommitHash" -> headSha;
            case "getCommitDate" -> headDate;
            case "getCommitMessage" -> headMessage;
            case "getActiveModel" -> lanes.get((RunType) args[0]);
            case "getPreviousModel" -> Optional.ofNullable(previous.get((RunType) args[0]));
            case "getRate" -> rate((LocalDate) args[0]);
            case "findByJobKey" -> Optional.ofNullable(job);
            case "scheduledModels" -> List.of(EvaluationModel.HAIKU, EvaluationModel.SONNET_55);
            case "laneBasis" -> Optional.ofNullable(bases.get((RunType) args[0]));
            case "monthlyGbp" -> monthly(call);
            case "gbpPerUsd" -> rateRecorded ? Optional.of(0.75) : Optional.empty();
            case "readFailed" -> readFailed;
            default -> throw new UnsupportedOperationException(call.getMethod().getName());
        };
    }

    private double rate(LocalDate date) {
        if (exchangeFails) {
            throw new IllegalStateException("no rate for " + date);
        }
        return date.getMonthValue() / 10.0 + date.getDayOfMonth() / 997.0;
    }

    private static double monthly(InvocationOnMock call) {
        RunCostProfileService.LaneBasis basis = call.getArgument(0);
        EvaluationModel model = call.getArgument(1);
        double prompt = call.getArgument(2);
        double output = call.getArgument(3);
        return basis.callsPerDay() * prompt + output / 3 + model.ordinal() * 1000.0;
    }

    // ---- building a history ------------------------------------------------------------------------------

    SkyRatingEvalRunEntity add(EvaluationModel model, SkyRatingEvalTrigger trigger, SkyRatingEvalStatus status,
            LocalDateTime start, String sha) {
        SkyRatingEvalRunEntity run = SkyRatingEvalRunEntity.builder()
                .id(runs.size() + 1L).runTimestamp(start).startedAt(start).model(model).triggerSource(trigger)
                .status(status).gitCommitHash(sha).runsPerFixture(8)
                .fixtureCount(SkyRatingEvalFixtures.ALL.size()).build();
        runs.add(run);
        return run;
    }

    void result(SkyRatingEvalRunEntity run, int fixture, long attempts, long inBand, long below, long above) {
        long rated = inBand + below + above;
        aggregates.add(new SkyRatingEvalFixtureAggregate(run.getId(), SkyRatingEvalFixtures.ALL.get(fixture).name(),
                attempts, inBand, below, above, rated, rated == 0 ? null : rated * 3 + 1, rated == 0 ? null : 2,
                rated == 0 ? null : 5));
    }

    void cron(String cron, SchedulerJobStatus status, String zone) {
        job = SchedulerJobConfigEntity.builder().jobKey("sky_rating_eval").cronExpression(cron).status(status)
                .timeZone(zone).build();
    }

    private static JsonMapper apiMapper() {
        AtomicReference<JsonMapper> mapper = new AtomicReference<>();
        new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(JacksonAutoConfiguration.class))
                .withUserConfiguration(ServedBriefingJsonConfig.class)
                .run(context -> mapper.set(context.getBean(JsonMapper.class)));
        return mapper.get();
    }
}
