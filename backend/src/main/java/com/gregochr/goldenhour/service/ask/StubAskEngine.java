package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.ask.AskAnswerValidator.RawPick;
import com.gregochr.goldenhour.service.ask.AskTools.SpotInfo;
import org.springframework.context.annotation.Conditional;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/**
 * The engine that makes <b>no Anthropic call</b>, selected by {@code photocast.ask.stub=true}
 * ({@link AskEngineSelection}). It exists so the whole Ask surface can be built, run and looked at
 * locally without spending anything (plan §2.3, §9).
 *
 * <p>It answers from the same {@link AskTools} the Claude engine's model calls, with templated text
 * and a small deterministic keyword switch:
 * <ul>
 *   <li>a question about events, rare things, aurora, snow, an eclipse or a meteor shower is
 *       answered from {@code get_hot_topics} and {@code get_coming_up};</li>
 *   <li>a question about the night sky (stars, stargazing, the Milky Way, dark skies, clear skies, the
 *       northern lights) is answered from {@code rank_night_spots}: the top three different places whose
 *       figure is pick-eligible, for tonight or, when the question says tomorrow, tomorrow night;</li>
 *   <li>anything else is a where-or-when question: the top three <em>different</em> spots from
 *       {@code rank_spots}, narrowed to coastal spots or to one tide state when the question names
 *       the coast or the tide, and to the context window when there is one;</li>
 *   <li>nothing eligible is an honest answer with no picks, never a made-up one.</li>
 * </ul>
 *
 * <p><b>Its answer is held to the same rules as a real one.</b> The submitted answer goes through
 * {@link AskAnswerValidator#validate} exactly as the Claude engine's does: the stub only ever names
 * a pair or an event a tool returned, but it is not <em>trusted</em> to, so a stub bug that named
 * something else would be discarded and shown as a FAILED run rather than passed through. It
 * honours the question's scope (the tools and the validator share the one {@link AskScope}) and a
 * Ready {@code BEST_*} anchor: pick 1 is on the anchored window, taken from the shared
 * {@link AskAnswerValidator#anchoredWindow}, never a second definition of it.
 *
 * <p>It writes nothing: no job run, no {@code api_call_log} row, no cost, no question count (the
 * daily {@code ASK} run's counters are display-only and Operations should show Claude's spend, not
 * local rehearsals). It does enforce the same options contract as the Claude engine
 * ({@link AskRunOptions#requireConsistentWith}) so a caller that would misbill a real run fails the
 * same way against the stub. It has no pre-filter: that is a separate, earlier step ({@link PhraseAskPreFilter}).
 */
@Service
@Conditional(AskEngineSelection.StubSelected.class)
public class StubAskEngine implements AskEngine {

    private final AskConversation.Deps frame;

    /**
     * Creates the stub engine.
     *
     * @param validator        holds the answer to what the tools returned
     * @param driveTimes       the asker's drive times, for the tools' (unused here) drive filter
     * @param mapper           serialises tool results
     */
    public StubAskEngine(AskAnswerValidator validator, DriveTimeResolver driveTimes,
            ObjectMapper mapper) {
        this.frame = new AskConversation.Deps(validator, driveTimes, mapper);
    }

    /**
     * {@inheritDoc}
     *
     * @throws IllegalArgumentException when the options do not match the conversation, as the
     *         Claude engine does
     */
    @Override
    public AskRun run(AskQuestion question, AskSnapshot snapshot, AskUserContext user,
            AskRunOptions options) {
        return switch (AskConversation.open(question, snapshot, user, options, frame)) {
            case AskConversation.Opening.Refused refused -> refused.run();
            case AskConversation.Opening.Open open -> script(open.conversation(), question, snapshot, user);
        };
    }

    /** The stub's one turn: pick the script by keyword, then submit what it found. */
    private AskRun script(AskConversation conversation, AskQuestion question, AskSnapshot snapshot,
            AskUserContext user) {
        AskTools tools = conversation.tools();
        String text = question.sanitised().toLowerCase(Locale.ROOT);

        AskAnswerValidator.Raw raw;
        if (!StubQuestionWords.isEvents(text)
                && StubQuestionWords.asksAboutEarlierPicks(text, question, snapshot)) {
            // A question about the earlier picks themselves (rank, compare, "those") ranks them with no
            // tool call. Anything that asks for new places (a day, the coast, a tide, a window) falls
            // through to the ordinary script, with the thread still in evidence for the validator.
            Optional<AskAnswerValidator.Raw> earlier = threadAnswer(conversation, snapshot, user);
            if (earlier.isPresent()) {
                return conversation.submit(earlier.get(), 1, tools.trace());
            }
        }
        try {
            if (StubQuestionWords.isNight(text)) {
                raw = StubNightScript.nightAnswer(text, tools);
            } else {
                raw = StubQuestionWords.isEvents(text)
                        ? StubEventsScript.eventsAnswer(text, tools)
                        : StubSpotsScript.spotsAnswer(text, question, snapshot, conversation);
            }
        } catch (StubFailure e) {
            return conversation.fail(e.getMessage(), 0, tools.trace());
        }
        return conversation.submit(raw, 1, tools.trace());
    }

    // -- the thread ---------------------------------------------------------------------------

    /**
     * The thread's picks that are still in scope and pick-eligible, ranked the way {@code rank_spots}
     * ranks (rating, the forecast's own pick, tide met, name), best three at distinct places. Empty
     * when the conversation has no earlier pick left, which sends the question to the ordinary script.
     */
    private static Optional<AskAnswerValidator.Raw> threadAnswer(AskConversation conversation,
            AskSnapshot snapshot, AskUserContext user) {
        List<AskSnapshot.Candidate> earlier = conversation.thread().fact().picks().stream()
                .flatMap(pair -> snapshot.candidate(pair.windowId(), pair.locationId()).stream())
                .sorted(AskTools.rank(user))
                .toList();
        List<SpotInfo> chosen = new ArrayList<>();
        Set<Long> seen = new HashSet<>();
        for (AskSnapshot.Candidate c : earlier) {
            if (chosen.size() < StubQuestionWords.PICKS && seen.add(c.slot().locationId())) {
                chosen.add(conversation.tools().spotInfo(c, null));
            }
        }
        if (chosen.isEmpty()) {
            return Optional.empty();
        }
        List<RawPick> picks = chosen.stream()
                .map(s -> new RawPick(s.locationId(), s.windowId(), StubSpotsScript.why(s, snapshot.today())))
                .toList();
        StringBuilder summary = new StringBuilder("Of your earlier options, ")
                .append(chosen.getFirst().name()).append(" at ")
                .append(StubSpotsScript.windowWords(chosen.getFirst().windowId(), snapshot.today()))
                .append(" ranks first, rated ")
                .append(AskVerdictWords.phrase(chosen.getFirst().rating()));
        for (int i = 1; i < chosen.size(); i++) {
            summary.append(i == 1 ? ", then " : i == chosen.size() - 1 ? " and " : ", ")
                    .append(chosen.get(i).name());
        }
        return Optional.of(new AskAnswerValidator.Raw(true, summary.append('.').toString(), picks,
                List.of(), null));
    }
}
