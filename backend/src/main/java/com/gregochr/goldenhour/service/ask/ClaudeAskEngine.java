package com.gregochr.goldenhour.service.ask;

import com.anthropic.core.JsonValue;
import com.anthropic.core.RequestOptions;
import com.anthropic.models.messages.CacheControlEphemeral;
import com.anthropic.models.messages.ContentBlock;
import com.anthropic.models.messages.ContentBlockParam;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.StopReason;
import com.anthropic.models.messages.TextBlockParam;
import com.anthropic.models.messages.Tool;
import com.anthropic.models.messages.ToolChoiceAny;
import com.anthropic.models.messages.ToolChoiceTool;
import com.anthropic.models.messages.ToolResultBlockParam;
import com.anthropic.models.messages.ToolUseBlock;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.exception.ClaudeRefusalException;
import com.gregochr.goldenhour.exception.ClaudeReplyUnreadableException;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.EvaluationFailure;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.ask.AskAnswerParser.Parsed;
import com.gregochr.goldenhour.service.ask.AskToolArguments.BadArguments;
import com.gregochr.goldenhour.service.evaluation.AnthropicApiClient;
import com.gregochr.goldenhour.service.evaluation.ModelRequestSupport;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Conditional;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * The Claude tool loop (plan §2.3, D-1): at most {@code max-turns} model turns, {@code tool_choice}
 * {@code any} (every turn must be a tool call, so a prose reply cannot happen) except the last, which
 * forces {@code submit_answer}, and the reply is the input of the model's {@code submit_answer} call.
 *
 * <p><b>Nothing safety- or cost-relevant depends on the model behaving.</b>
 * <ul>
 *   <li>Anything the model sends is untrusted: its tool arguments are read defensively
 *       ({@link AskToolArguments}, a bad one is an error {@code tool_result} fed back, never an
 *       exception), its reply is read by {@link AskAnswerParser} and then held to what the tools
 *       returned by {@link AskAnswerValidator}, and every card fact is joined by the server.</li>
 *   <li>A turn that ends in a refusal, {@code max_tokens}, a context-window stop, no tool call, or a
 *       last turn without {@code submit_answer} (reachable only if the forced call is malformed or
 *       cut short) is a FAILED outcome. The stop-reason test is
 *       {@link ModelRequestSupport#checkStopReason}, the one every other Claude path uses.</li>
 *   <li>The conversation has a {@code deadline-seconds} deadline. It is checked before every turn,
 *       the time left is that call's timeout, <em>and</em> the engine stops waiting at the deadline
 *       whatever the call is doing: the {@code ask} retry would otherwise hand a second attempt a
 *       fresh timeout of the same size, and the bulkhead can wait two seconds before a call even
 *       starts. The SDK's own retries are off for this door (see {@code AnthropicApiClient}).</li>
 *   <li>Cost fails closed: the job run the spend is booked to is found or created <em>before</em> the
 *       first model turn, so a database that cannot record the money stops the call that would have
 *       spent it. Every turn is logged afterwards, including failed ones. If a write fails the whole
 *       feature latches closed (see {@link AskJobRunService}); the latch is checked in
 *       {@code run()} and before each turn (cheap early refusals) and, binding, by the
 *       {@code CallGate} inside {@code AnthropicApiClient.createAskMessage}: after the bulkhead
 *       permit, before every attempt (a retry's second attempt included), as the last step before the
 *       HTTP request. <b>The window that cannot be closed:</b> a request already issued when another
 *       conversation latches cannot be recalled, so at most the calls in flight at that moment (the
 *       bulkhead's four) can still be paid for unrecorded.</li>
 *   <li>Each typed turn is logged against the daily run resolved <em>for that turn</em>, so a
 *       conversation that crosses UK midnight books its later turns to the new day, which is the day
 *       the spend figure counts them in. The question itself is counted on the day it started.</li>
 * </ul>
 *
 * <p><b>The frame.</b> What is not this loop's own (the options check, the blank-question refusal, the
 * tools, and validating and closing the submitted answer) is {@link AskConversation}, shared with the
 * stub engine. This class is the SDK loop and the cost guards around it.
 *
 * <p><b>Scope.</b> The question carries its region scope, resolved once ({@link AskScope}); that one
 * value is given to {@link AskTools} and to {@link AskAnswerValidator#validate}, so the tools, the
 * validator and the {@code BEST_*} anchor cannot disagree. An id that does not resolve fails the
 * request before the engine runs: scope is a safety boundary, and an empty set would silently widen
 * it to every region.
 *
 * <p>The question reaches Claude only as the user message. It is not in the system prompt, in any
 * tool result, or in {@code api_call_log} (the request body is not stored).
 */
@Service
@Conditional(AskEngineSelection.ClaudeSelected.class)
public class ClaudeAskEngine implements AskEngine {

    private static final Logger LOG = LoggerFactory.getLogger(ClaudeAskEngine.class);

    private static final int HTTP_OK = 200;

    /**
     * Appended to the tool-result message of the last permitted turn, where {@code tool_choice} also
     * forces {@code submit_answer}. Kept out of the system prompt so the fresh and thread prompts
     * are untouched.
     */
    /** A window is a stay-home one when fewer than this percent of its rated places are game-on (B9). */
    static final int STAY_HOME_GAME_ON_PCT = 5;

    static final String LAST_TURN_LINE = "This is your last turn: call submit_answer now with what you have, "
            + "or with answerable:false and what is missing.";

    private final AnthropicApiClient client;
    private final AskProperties properties;
    private final ModelSelectionService modelSelection;
    private final AskJobRunService jobRuns;
    private final AskConversation.Deps frame;
    private final AskPromptBuilder promptBuilder;
    private final Clock clock;

    /** Runs each model call so the engine can stop waiting at its deadline. One virtual thread a call. */
    private final ExecutorService callExecutor = Executors.newVirtualThreadPerTaskExecutor();

    /**
     * Creates the engine.
     *
     * @param client           the resilient Anthropic client ({@code createAskMessage})
     * @param properties       the Ask settings
     * @param modelSelection   the {@code ASK} and {@code ASK_READY} model rows
     * @param jobRuns          the per-day run, the turn log and the unrecorded-cost latch
     * @param driveTimes       the asker's own drive times, for {@code maxDriveMinutes}
     * @param validator        holds an answer to what the tools returned
     * @param promptBuilder    builds the system prompt
     * @param mapper           serialises tool results for the model
     * @param clock            the application clock: the deadline and the durations
     * @param locationNames    the names of enabled locations, for a thread's earlier pick that has left
     *                         the forecast
     */
    public ClaudeAskEngine(AnthropicApiClient client, AskProperties properties,
            ModelSelectionService modelSelection, AskJobRunService jobRuns, DriveTimeResolver driveTimes,
            AskAnswerValidator validator,
            AskPromptBuilder promptBuilder, ObjectMapper mapper, Clock clock,
            AskLocationNames locationNames) {
        this.client = client;
        this.properties = properties;
        this.modelSelection = modelSelection;
        this.jobRuns = jobRuns;
        this.frame = new AskConversation.Deps(validator, driveTimes, mapper, locationNames);
        this.promptBuilder = promptBuilder;
        this.clock = clock;
    }

    /** Stops the call threads at shutdown. */
    @PreDestroy
    void shutdown() {
        callExecutor.shutdownNow();
    }

    /**
     * {@inheritDoc}
     *
     * @throws IllegalArgumentException when the options do not match the conversation: a user-less
     *         (Ready) conversation needs a Ready job run, and a typed one must not carry one. That is
     *         a caller bug, so it is loud rather than a quiet FAILED
     */
    @Override
    public AskRun run(AskQuestion question, AskSnapshot snapshot, AskUserContext user,
            AskRunOptions options) {
        return switch (AskConversation.open(question, snapshot, user, options, frame)) {
            case AskConversation.Opening.Refused refused -> refused.run();
            case AskConversation.Opening.Open open -> run(open.conversation(), question, snapshot, user);
        };
    }

    /** The cost guards around one opened conversation: the latch, then the run the spend is booked to. */
    private AskRun run(AskConversation conversation, AskQuestion question, AskSnapshot snapshot,
            AskUserContext user) {
        boolean ready = !user.hasUser();
        if (!accountingOpen()) {
            return conversation.fail(AskRun.ACCOUNTING_UNAVAILABLE, 0, List.of());
        }
        long runId;
        try {
            runId = ready ? conversation.options().readyJobRunId() : jobRuns.dailyRunId();
        } catch (RuntimeException e) {
            // Fail closed: if the spend cannot be booked, nothing is spent.
            LOG.error("[ASK] Could not open the job run; no model call was made: {}", e.getMessage());
            return conversation.fail("the job run could not be opened: " + describe(e), 0, List.of());
        }

        // Read once for the whole conversation, never per turn: a switch on Run Config takes effect on the
        // next typed question, and a Ready run's model was fixed when its precompute started.
        AskRun run;
        try {
            run = converse(conversation, question, snapshot, user, runId, ready,
                    resolveModel(conversation, ready));
        } catch (RuntimeException e) {
            LOG.warn("[ASK] Conversation failed unexpectedly: {}", e.toString());
            run = AskRun.failed("unexpected error: " + describe(e), 0, false, List.of());
        }
        if (!ready) {
            jobRuns.recordQuestion(runId, run.outcome().status() != AskOutcome.Status.FAILED);
        }
        return run;
    }

    // -- the loop ---------------------------------------------------------------------------

    /** The windows a Ready conversation's question covers, which its prompt names; none for a typed one. */
    private static List<String> coveredWindows(AskConversation conversation) {
        AskAnswerValidator.ReadyBasis basis = conversation.options().readyBasis();
        // A night question's window is a night, which has no spread to read: it names no covered windows.
        return basis == null || basis.question().nightBound() ? List.of() : basis.offer().coveredWindowIds();
    }

    /**
     * The covered dates of a Ready conversation's question with no place rated 4★ or better in scope, and
     * mostly scored, which its prompt names so the answer says there is nothing that day (ask regression
     * triage, B2). The BEST BET's date is left out, and a typed question or a night one has none.
     */
    private static List<LocalDate> emptyCoveredDates(AskConversation conversation, AskSnapshot snapshot) {
        AskAnswerValidator.ReadyBasis basis = conversation.options().readyBasis();
        if (basis == null || basis.question().nightBound()) {
            return List.of();
        }
        return emptyCoveredDates(basis.offer().coveredWindowIds(), snapshot, conversation.scope());
    }

    /**
     * The dates of the covered windows that have no place rated 4★ or better in scope, in date order,
     * leaving out the date of the window that carries the BEST BET. A date is empty only when every covered
     * window on it has a spread over {@code scope} with no game-on place and mostly scored regions: the
     * thin and not-scored regions are fewer than half of the in-scope regions (a region the weather stood
     * down counts as scored and poor). A covered window with no spread makes its date not empty. The
     * offer's candidate ids are not read: a question's candidates are filtered further than "worth going
     * to" (a coastal-high one keeps only high-water windows, a best one drops thin regions), so absence
     * from them says nothing about the day.
     *
     * @param coveredWindowIds the windows the question is about
     * @param snapshot         the snapshot the windows are read from
     * @param scope            the regions the conversation is about
     * @return the dates, earliest first
     */
    static List<LocalDate> emptyCoveredDates(List<String> coveredWindowIds, AskSnapshot snapshot,
            AskScope scope) {
        Set<LocalDate> notEmpty = new HashSet<>();
        Set<LocalDate> seen = new HashSet<>();
        for (String id : coveredWindowIds) {
            Optional<AskSnapshot.Window> window = snapshot.window(id);
            if (window.isEmpty()) {
                continue;
            }
            LocalDate date = window.get().date();
            seen.add(date);
            boolean bestBet = window.get().pick() != null
                    && window.get().pick().kind() == BriefingWindow.PickKind.BEST;
            if (bestBet || !isEmptySpread(snapshot.spread(id, scope))) {
                notEmpty.add(date);
            }
        }
        return seen.stream().filter(d -> !notEmpty.contains(d)).sorted().toList();
    }

    /** Whether a window's spread holds no game-on place and is mostly scored; a missing spread is not empty. */
    private static boolean isEmptySpread(Optional<AskSnapshot.Spread> spread) {
        return spread.isPresent() && spread.get().gameOn() == 0 && isMostlyScored(spread.get());
    }

    /**
     * Whether a spread is mostly scored: the thin and not-scored regions are fewer than half of the in-scope
     * regions (a region the weather stood down counts as scored). The unlooked-at rule B2 and B9 share.
     */
    private static boolean isMostlyScored(AskSnapshot.Spread spread) {
        AskSnapshot.Spread.Regions regions = spread.regions();
        int unlooked = orZero(regions.thin()) + orZero(regions.notScored());
        int total = regions.counted() + orZero(regions.stoodDown()) + unlooked;
        return total > 0 && unlooked * 2 < total;
    }

    /**
     * Whether a spread is a stay-home one: it rates places, is mostly scored, and fewer than
     * {@link #STAY_HOME_GAME_ON_PCT} percent of the rated places are game-on.
     */
    private static boolean isStayHomeSpread(AskSnapshot.Spread spread) {
        return spread.rated() > 0 && spread.gameOn() * 100 < STAY_HOME_GAME_ON_PCT * spread.rated()
                && isMostlyScored(spread);
    }

    /**
     * Which stay-home line an anchored Ready question is told (ask regression triage, B9). Every covered window
     * must be a stay-home one ({@link #isStayHomeSpread} over the conversation's scope). Then, when some covered
     * window carries the BEST BET and at least one has a game-on place,
     * {@link AskPromptBuilder.StayHome#WITH_PICK}; when none carries it and a pickable game-on place exists
     * ({@link ReadyRelevance#mayHaveNoPick} is false), {@link AskPromptBuilder.StayHome#WITHOUT_PICK}. Otherwise
     * none: with no game-on place at all, B2's empty-day lines apply instead. A window with no spread makes it
     * none, and so does a typed, night-bound, coastal-high or AM-or-PM question.
     */
    private static AskPromptBuilder.StayHome stayHome(AskConversation conversation, AskSnapshot snapshot) {
        AskAnswerValidator.ReadyBasis basis = conversation.options().readyBasis();
        if (basis == null || !basis.question().anchored() || basis.offer().coveredWindowIds().isEmpty()) {
            return AskPromptBuilder.StayHome.NONE;
        }
        boolean best = false;
        boolean anyGameOn = false;
        for (String id : basis.offer().coveredWindowIds()) {
            Optional<AskSnapshot.Window> window = snapshot.window(id);
            Optional<AskSnapshot.Spread> spread = snapshot.spread(id, conversation.scope());
            if (window.isEmpty() || spread.isEmpty() || !isStayHomeSpread(spread.get())) {
                return AskPromptBuilder.StayHome.NONE;
            }
            best |= window.get().pick() != null && window.get().pick().kind() == BriefingWindow.PickKind.BEST;
            anyGameOn |= spread.get().gameOn() > 0;
        }
        if (best) {
            return anyGameOn ? AskPromptBuilder.StayHome.WITH_PICK : AskPromptBuilder.StayHome.NONE;
        }
        return ReadyRelevance.mayHaveNoPick(basis.question(), basis.offer(), snapshot, conversation.scope())
                ? AskPromptBuilder.StayHome.NONE : AskPromptBuilder.StayHome.WITHOUT_PICK;
    }

    /**
     * Whether a "Sunrise or sunset?" Ready question must carry picks: its basis is {@link ReadyQuestion#AM_OR_PM}
     * and a no-pick answer would be discarded ({@link ReadyRelevance#mayHaveNoPick} is the very predicate the
     * store-time check uses, so the line is said exactly when a prose-only answer would be thrown away).
     */
    private static boolean comparisonPicks(AskConversation conversation, AskSnapshot snapshot) {
        AskAnswerValidator.ReadyBasis basis = conversation.options().readyBasis();
        return basis != null && basis.question() == ReadyQuestion.AM_OR_PM
                && !ReadyRelevance.mayHaveNoPick(basis.question(), basis.offer(), snapshot, conversation.scope());
    }

    private static int orZero(Integer n) {
        return n == null ? 0 : n;
    }

    /** The model for one conversation: the Ready run's pinned model, else the run type's row. */
    private EvaluationModel resolveModel(AskConversation conversation, boolean ready) {
        if (ready) {
            EvaluationModel pinned = conversation.options().model();
            return pinned != null ? pinned : modelSelection.getActiveModel(RunType.ASK_READY);
        }
        return modelSelection.getActiveModel(RunType.ASK);
    }

    private AskRun converse(AskConversation conversation, AskQuestion question, AskSnapshot snapshot,
            AskUserContext user, long startRunId, boolean ready, EvaluationModel model) {
        Loop loop = openLoop(conversation, question, snapshot, user, startRunId, ready, model);
        for (int turn = 1; turn <= properties.getMaxTurns(); turn++) {
            AskRun ended = playTurn(loop, turn);
            if (ended != null) {
                return ended;
            }
        }
        return conversation.fail("no submit_answer within " + properties.getMaxTurns() + " turns", loop.turns,
                loop.trace);
    }

    /** The request parts every turn of one conversation repeats: the rules, the question and the tools. */
    private record Prompt(AskPromptBuilder.SystemPrompt system, String userMessage, List<Tool> tools) {
    }

    /** What the turns of one conversation share, and the little that changes from turn to turn. */
    private static final class Loop {

        private final AskConversation conversation;
        private final EvaluationModel model;
        private final boolean ready;
        private final long startRunId;
        private final Prompt prompt;
        private final Instant deadline;
        private final List<AskTools.ToolCall> trace = new ArrayList<>();
        private final List<Message> assistantTurns = new ArrayList<>();
        private final List<List<ContentBlockParam>> toolResults = new ArrayList<>();
        private int turns;
        private long runId;
        private Duration remaining;
        private Duration callTimeout;
        private Instant started;

        Loop(AskConversation conversation, EvaluationModel model, boolean ready, long startRunId, Prompt prompt,
                Instant deadline) {
            this.conversation = conversation;
            this.model = model;
            this.ready = ready;
            this.startRunId = startRunId;
            this.prompt = prompt;
            this.deadline = deadline;
        }
    }

    /** Builds what every turn repeats, once: the system prompt, the question message and the tool list. */
    private Loop openLoop(AskConversation conversation, AskQuestion question, AskSnapshot snapshot,
            AskUserContext user, long startRunId, boolean ready, EvaluationModel model) {
        AskThreadContext thread = conversation.thread();
        AskPromptBuilder.SystemPrompt system = systemPrompt(conversation, question, snapshot, user);
        // Built once: re-joining the thread reads the asker's drive times and, for a place that has left
        // the forecast, one query for names, neither of which should repeat each turn.
        String userMessage = promptBuilder.userMessage(question.sanitised(), thread);
        List<Tool> toolDefinitions = AskToolSchemas.tools(user.hasUser(), !thread.isEmpty(), !ready);
        Instant deadline = clock.instant().plusSeconds(properties.getDeadlineSeconds());
        return new Loop(conversation, model, ready, startRunId,
                new Prompt(system, userMessage, toolDefinitions), deadline);
    }

    /** The system prompt for one conversation: its date, scope, context and the facts its tools can serve. */
    private AskPromptBuilder.SystemPrompt systemPrompt(AskConversation conversation, AskQuestion question,
            AskSnapshot snapshot, AskUserContext user) {
        AskSnapshot.Window contextWindow = question.windowId() == null
                ? null : snapshot.window(question.windowId()).orElse(null);
        AskThreadContext thread = conversation.thread();
        AskSnapshot.Night contextNight = contextNight(question, snapshot, user);
        return promptBuilder.systemPromptBlocks(
                AskPromptBuilder.SystemPromptRequest.of(snapshot.today(), conversation.scope(), user.hasUser())
                        .withContextWindow(contextWindow)
                        .withContextNight(contextNight, snapshot.nights().tonight())
                        .withThread(!thread.isEmpty())
                        .covering(coveredWindows(conversation))
                        .withWarningsInForce(conversation.tools().hasWarningFacts())
                        .withEmptyDates(emptyCoveredDates(conversation, snapshot))
                        .withStayHome(stayHome(conversation, snapshot))
                        .withComparisonPicks(comparisonPicks(conversation, snapshot)));
    }

    /**
     * A night the Map is on (its Ask-local id): only a night the snapshot holds, and an aurora one only for
     * an asker who may see aurora; anything else is no context, as an unresolved solar id is.
     *
     * @param question the question, whose window id may name a night
     * @param snapshot the snapshot the night is read from
     * @param user     the asker, who decides whether an aurora night is visible
     * @return the night, or null when there is none to name
     */
    static AskSnapshot.Night contextNight(AskQuestion question, AskSnapshot snapshot, AskUserContext user) {
        return question.windowId() == null ? null
                : snapshot.nights().night(question.windowId())
                        .filter(n -> n.kind() != AskWindowKind.AURORA || user.canSeeAurora()).orElse(null);
    }

    /** One model turn: the guards, the call, then the reply. Null when the loop goes on to another turn. */
    private AskRun playTurn(Loop loop, int turn) {
        AskRun stopped = beginTurn(loop, turn);
        if (stopped != null) {
            return stopped;
        }
        MessageCreateParams params = buildParams(loop.model, loop.prompt.system(), loop.prompt.tools(),
                loop.prompt.userMessage(), loop.assistantTurns, loop.toolResults,
                turn == properties.getMaxTurns());
        loop.turns = turn;

        loop.started = clock.instant();
        Message response;
        try {
            response = callModel(params, loop.callTimeout, loop.remaining);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            logTurn(loop, null, false, "interrupted", null, null);
            return loop.conversation.fail("interrupted", loop.turns, loop.trace);
        } catch (AnthropicApiClient.CallRefusedException e) {
            // The gate refused the attempt, so no request was made for this turn (a retry's
            // refused second attempt follows a first that returned no usage): nothing to log,
            // and this turn did not happen.
            return loop.conversation.fail(AskRun.ACCOUNTING_UNAVAILABLE, turn - 1, loop.trace);
        } catch (Exception e) {
            logFailedTurn(loop, e);
            return loop.conversation.fail("the model call failed: " + describe(e), loop.turns, loop.trace);
        }
        return handleReply(loop, response);
    }

    /**
     * The guards before a turn's call: the accounting latch, the run the turn is billed to and the deadline.
     * Sets the turn's run, the time left and the call's timeout; returns the failed run when one guard stops
     * the conversation, else null.
     */
    private AskRun beginTurn(Loop loop, int turn) {
        // A turn paid for earlier in this very conversation may not have reached the database. Each
        // further turn would be more spend that cannot be recorded, so stop here (the answer a
        // previous turn carried, if any, has already been returned).
        if (turn > 1 && !accountingOpen()) {
            return loop.conversation.fail(AskRun.ACCOUNTING_UNAVAILABLE, loop.turns, loop.trace);
        }
        // The run this turn is billed to: for a typed turn, the daily run as of NOW, so a
        // conversation that crosses UK midnight books its later turns to the new day (the day the
        // spend figure counts them in). Cached, so cheap; if it cannot be resolved nothing is spent.
        try {
            loop.runId = loop.ready ? loop.startRunId : jobRuns.dailyRunId();
        } catch (RuntimeException e) {
            LOG.error("[ASK] Could not resolve the job run before turn {}: {}", turn, e.getMessage());
            return loop.conversation.fail("the job run could not be opened: " + describe(e), loop.turns,
                    loop.trace);
        }
        loop.remaining = Duration.between(clock.instant(), loop.deadline);
        if (loop.remaining.isZero() || loop.remaining.isNegative()) {
            return loop.conversation.fail("the deadline passed before turn " + turn, loop.turns, loop.trace);
        }
        loop.callTimeout = min(Duration.ofSeconds(properties.getCallTimeoutSeconds()), loop.remaining);
        return null;
    }

    /** Logs and reads a turn's reply: a stop or a missing tool call ends the conversation, else its tools run. */
    private AskRun handleReply(Loop loop, Message response) {
        TokenUsage usage = response.usage() == null ? null : TokenUsage.from(response.usage());
        String stopProblem = stopProblem(response);
        if (stopProblem != null) {
            logTurn(loop, HTTP_OK, false, stopProblem, usage, response);
            return loop.conversation.fail(stopProblem, loop.turns, loop.trace);
        }
        List<ToolUseBlock> toolUses = response.content().stream()
                .filter(ContentBlock::isToolUse).map(ContentBlock::asToolUse).toList();
        if (toolUses.isEmpty()) {
            String reason = "the turn asked for a tool but carried no tool call";
            logTurn(loop, HTTP_OK, false, reason, usage, response);
            return loop.conversation.fail(reason, loop.turns, loop.trace);
        }
        logTurn(loop, HTTP_OK, true, null, usage, response);
        return runTools(loop, response, toolUses);
    }

    /** Runs a turn's tool calls; the {@code submit_answer} call ends the conversation, else null. */
    private AskRun runTools(Loop loop, Message response, List<ToolUseBlock> toolUses) {
        List<ContentBlockParam> results = new ArrayList<>();
        for (ToolUseBlock block : toolUses) {
            if (AskToolSchemas.SUBMIT_ANSWER.equals(block.name())) {
                return submit(block, loop.conversation, loop.turns, loop.trace);
            }
            AskToolResult<?> result = dispatch(block, loop.conversation.tools(), loop.trace);
            results.add(ContentBlockParam.ofToolResult(ToolResultBlockParam.builder()
                    .toolUseId(block.id()).content(result.content()).isError(result.error())
                    .build()));
        }
        loop.assistantTurns.add(response);
        loop.toolResults.add(results);
        return null;
    }

    /**
     * The params of one turn: the rules, the tools, the question, then every earlier turn. Every turn
     * but the last is {@code tool_choice any}. The last permitted turn forces {@code submit_answer}
     * ({@code tool_choice} {@code tool}) and its tool-result message gains {@link #LAST_TURN_LINE}, so
     * a model that spent every earlier turn exploring still ends the conversation with an answer
     * (production, 2026-10-11: four tool turns and no {@code submit_answer} was a 502). With a single
     * permitted turn the first turn is the last: no tool result exists to carry the line, and the
     * forced call alone is the whole request.
     */
    private MessageCreateParams buildParams(EvaluationModel model, AskPromptBuilder.SystemPrompt system,
            List<Tool> tools, String userMessage, List<Message> assistantTurns,
            List<List<ContentBlockParam>> results, boolean lastTurn) {
        MessageCreateParams.Builder builder = MessageCreateParams.builder()
                .model(model.getModelId())
                .maxTokens(ModelRequestSupport.maxTokens(model, properties.getMaxTokens()))
                .systemOfTextBlockParams(List.of(
                        // Tools render before the system prompt, so this breakpoint caches both. The tail
                        // after it changes per question and carries none.
                        TextBlockParam.builder().text(system.staticPart())
                                .cacheControl(CacheControlEphemeral.builder().build()).build(),
                        TextBlockParam.builder().text(system.dynamicPart()).build()))
                .addUserMessage(userMessage);
        if (lastTurn) {
            builder.toolChoice(ToolChoiceTool.builder().name(AskToolSchemas.SUBMIT_ANSWER).build());
        } else {
            builder.toolChoice(ToolChoiceAny.builder().build());
        }
        tools.forEach(builder::addTool);
        ModelRequestSupport.tune(builder, model);
        // The two lists are appended together, one entry per completed turn; the bound is the shorter
        // of them so a mismatch could never read past either.
        int completedTurns = Math.min(assistantTurns.size(), results.size());
        for (int i = 0; i < completedTurns; i++) {
            builder.addMessage(assistantTurns.get(i));
            List<ContentBlockParam> blocks = results.get(i);
            if (lastTurn && i == completedTurns - 1) {
                // After the tool results (a tool_result block must lead its message), in the same turn.
                blocks = new ArrayList<>(blocks);
                blocks.add(ContentBlockParam.ofText(TextBlockParam.builder().text(LAST_TURN_LINE).build()));
            }
            if (i == completedTurns - 1) {
                // The rolling breakpoint: only the latest tool-result message carries one (every request is
                // rebuilt from scratch, so an earlier turn's mark is never carried forward), which with the
                // static system block makes two breakpoints, under the limit of four.
                blocks = withBreakpointOnLast(blocks);
            }
            builder.addUserMessageOfContentBlockParams(blocks);
        }
        return builder.build();
    }

    /** The blocks with a cache breakpoint on the last one (a tool result or the last-turn text line). */
    private static List<ContentBlockParam> withBreakpointOnLast(List<ContentBlockParam> blocks) {
        List<ContentBlockParam> marked = new ArrayList<>(blocks);
        int last = marked.size() - 1;
        ContentBlockParam block = marked.get(last);
        CacheControlEphemeral control = CacheControlEphemeral.builder().build();
        if (block.isToolResult()) {
            marked.set(last, ContentBlockParam.ofToolResult(
                    block.asToolResult().toBuilder().cacheControl(control).build()));
        } else if (block.isText()) {
            marked.set(last, ContentBlockParam.ofText(block.asText().toBuilder().cacheControl(control).build()));
        }
        return marked;
    }

    /**
     * Makes one model call and stops waiting at the deadline. The SDK call carries its own timeout
     * (the shorter of the per-call timeout and the time left); this guard is for everything the SDK
     * timeout does not cover: the retry's second attempt, the retry's backoff and the bulkhead's
     * wait. A call abandoned here is interrupted, and finishes on its own thread within the SDK
     * timeout; its usage, if it ever arrives, is not logged (the turn is logged as failed, with no
     * usage, which is the cost recorded for any call that never returned).
     */
    private Message callModel(MessageCreateParams params, Duration callTimeout, Duration remaining)
            throws Exception {
        RequestOptions requestOptions = RequestOptions.builder().timeout(callTimeout).build();
        // The gate is the binding accounting check: made inside the call, after the bulkhead permit and
        // before each attempt (see AnthropicApiClient#createAskMessage).
        Future<Message> call = callExecutor.submit(
                () -> client.createAskMessage(params, requestOptions, jobRuns::accountingAvailable));
        try {
            return call.get(Math.max(1L, remaining.toMillis()), TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            call.cancel(true);
            throw new DeadlineExceededException("the conversation deadline passed during the call");
        } catch (ExecutionException e) {
            Throwable cause = e.getCause();
            if (cause instanceof RuntimeException runtime) {
                throw runtime;
            }
            if (cause instanceof Error error) {
                throw error;
            }
            throw e;
        } catch (InterruptedException e) {
            call.cancel(true);
            throw e;
        }
    }

    /** The engine gave up waiting at its deadline. */
    private static final class DeadlineExceededException extends RuntimeException {

        private static final long serialVersionUID = 1L;

        DeadlineExceededException(String message) {
            super(message, null, false, false);
        }
    }

    /**
     * Why a response cannot be used, or null when it is a tool-use turn. Refusal, {@code max_tokens}
     * and the context-window stop are the shared {@link ModelRequestSupport#checkStopReason} test;
     * anything else that is not {@code tool_use} (an {@code end_turn} with no tool call, a pause)
     * is a turn that did not call a tool. With {@code tool_choice} {@code any} a text-only turn is
     * not reachable except through those stops; the test stays as the defence behind the request
     * (2026-10-10: under {@code auto}, Haiku once answered a drive question with a question of its
     * own and the whole conversation failed).
     */
    private static String stopProblem(Message response) {
        try {
            ModelRequestSupport.checkStopReason(response);
        } catch (ClaudeRefusalException | ClaudeReplyUnreadableException e) {
            return e.getMessage();
        }
        StopReason stop = response.stopReason().orElse(null);
        if (!StopReason.TOOL_USE.equals(stop)) {
            return "the turn ended without a tool call (stop_reason=" + (stop == null ? "none" : stop.asString())
                    + ")";
        }
        return null;
    }

    // -- tools ------------------------------------------------------------------------------

    /** Runs one non-terminal tool call; an unknown tool or unreadable arguments is an error result. */
    private AskToolResult<?> dispatch(ToolUseBlock block, AskTools tools, List<AskTools.ToolCall> trace) {
        String name = block.name();
        int before = tools.trace().size();
        AskToolResult<?> result;
        try {
            JsonNode input = toNode(block._input());
            result = switch (name) {
                case AskToolSchemas.LIST_WINDOWS -> tools.listWindows();
                case AskToolSchemas.RANK_SPOTS -> tools.rankSpots(AskToolArguments.rankSpots(input));
                case AskToolSchemas.LOOK_UP_PLACE -> tools.lookUpPlace(AskToolArguments.lookUpPlace(input));
                case AskToolSchemas.RANK_NIGHT_SPOTS ->
                        tools.rankNightSpots(AskToolArguments.rankNightSpots(input));
                case AskToolSchemas.GET_HOT_TOPICS -> tools.getHotTopics(AskToolArguments.hotTopics(input));
                case AskToolSchemas.GET_COMING_UP -> tools.getComingUp(AskToolArguments.comingUp(input));
                default -> AskToolResult.error("Unknown tool '" + clip(name) + "'. The tools are "
                        + AskToolSchemas.LIST_WINDOWS + ", " + AskToolSchemas.RANK_SPOTS + ", "
                        + AskToolSchemas.LOOK_UP_PLACE + ", " + AskToolSchemas.RANK_NIGHT_SPOTS + ", "
                        + AskToolSchemas.GET_HOT_TOPICS + ", "
                        + AskToolSchemas.GET_COMING_UP + " and " + AskToolSchemas.SUBMIT_ANSWER + ".");
            };
        } catch (BadArguments e) {
            result = AskToolResult.error(e.getMessage());
        } catch (RuntimeException e) {
            LOG.warn("[ASK] Tool {} threw: {}", clip(name), e.toString());
            result = AskToolResult.error("The tool could not be run.");
        }
        List<AskTools.ToolCall> recorded = tools.trace();
        if (recorded.size() > before) {
            trace.addAll(recorded.subList(before, recorded.size()));
        } else {
            trace.add(new AskTools.ToolCall(clip(name), true, 0));
        }
        return result;
    }

    /** Reads, parses and validates the model's {@code submit_answer}; ends the conversation. */
    private AskRun submit(ToolUseBlock block, AskConversation conversation, int turns,
            List<AskTools.ToolCall> trace) {
        Parsed parsed = AskAnswerParser.parse(toNode(block._input()));
        if (!parsed.ok()) {
            return conversation.rejectSubmission(parsed.error(), turns, trace);
        }
        return conversation.submit(parsed.raw(), turns, trace);
    }

    /** A tool input as a JSON tree; null when it cannot be read as JSON, which no tool accepts. */
    private JsonNode toNode(JsonValue input) {
        if (input == null) {
            return null;
        }
        try {
            return input.convert(JsonNode.class);
        } catch (RuntimeException e) {
            return null;
        }
    }

    // -- scope and cost ---------------------------------------------------------------------

    /**
     * Hands one model turn, failed or not, to {@link AskJobRunService#recordTurn}, which never throws:
     * if the row cannot be written it holds the turn and latches the whole Ask feature closed (see
     * {@link #accountingOpen}). The request and response bodies are not stored: the request is the
     * reader's question.
     */
    private void logTurn(Loop loop, Integer status, boolean succeeded, String error, TokenUsage usage,
            Message response) {
        jobRuns.recordTurn(new AskJobRunService.Turn(loop.runId, loop.ready, loop.model, elapsedMs(loop.started),
                status, succeeded, error, usage, CacheDiagnostics.from(response), null, null));
    }

    /**
     * Hands a model call that threw to {@link AskJobRunService#recordTurn}: the status Anthropic answered
     * with (none for an I/O failure) and the failure's classification, which carries Anthropic's error
     * code when the API named one.
     */
    private void logFailedTurn(Loop loop, Exception e) {
        jobRuns.recordTurn(new AskJobRunService.Turn(loop.runId, loop.ready, loop.model, elapsedMs(loop.started),
                EvaluationFailure.httpStatusOf(e), false, describe(e), null, null,
                EvaluationFailure.errorTypeOf(e), EvaluationFailure.requestIdOf(e)));
    }

    private long elapsedMs(Instant started) {
        return Math.max(0L, Duration.between(started, clock.instant()).toMillis());
    }

    /**
     * Whether every paid model call is on record. Asked before each model turn: while one is not, the
     * engine makes no call at all, for any conversation (see {@link AskJobRunService}).
     */
    private boolean accountingOpen() {
        return jobRuns.accountingAvailable();
    }

    private static Duration min(Duration a, Duration b) {
        return a.compareTo(b) <= 0 ? a : b;
    }

    private static String describe(Throwable e) {
        String message = e.getMessage();
        return e.getClass().getSimpleName() + (message == null ? "" : ": " + message);
    }

    /** A model-supplied name, bounded so it cannot flood a log line or an error result. */
    private static String clip(String text) {
        if (text == null) {
            return "";
        }
        if (text.length() <= 40) {
            return text;
        }
        // Never end on half of a surrogate pair.
        int end = Character.isHighSurrogate(text.charAt(39)) ? 39 : 40;
        return text.substring(0, end) + "…";
    }
}
