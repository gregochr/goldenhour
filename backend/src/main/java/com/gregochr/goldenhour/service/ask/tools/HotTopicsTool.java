package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.service.ask.AskEventType;
import com.gregochr.goldenhour.service.ask.AskEvidence;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskToolResult;
import com.gregochr.goldenhour.service.ask.AskTools.HotTopicsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.HotTopicsResult;
import com.gregochr.goldenhour.service.ask.AskTools.TopicInfo;

import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static com.gregochr.goldenhour.service.ask.AskTools.DEFAULT_LIMIT;
import static com.gregochr.goldenhour.service.ask.AskTools.DETAIL_CAP;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_EVENTS;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.cap;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.clamp;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.iso;

/**
 * The {@code get_hot_topics} tool: the served hot topics. Stateless over one {@link AskToolContext}, which
 * owns the conversation's accumulators and the one {@code finish}.
 */
public final class HotTopicsTool {

    private final AskToolContext ctx;

    /**
     * Creates the tool over the conversation's shared context.
     *
     * @param ctx the conversation's accumulators and shared finishing logic
     */
    public HotTopicsTool(AskToolContext ctx) {
        this.ctx = ctx;
    }

    /**
     * {@code get_hot_topics}: the served hot topics, optionally of given types, limited to the
     * question's scope when a topic names regions.
     *
     * @param args the optional filters
     * @return the topics
     */
    public AskToolResult<HotTopicsResult> getHotTopics(HotTopicsArgs args) {
        HotTopicsArgs a = args == null ? new HotTopicsArgs(null, null) : args;
        int limit = clamp(a.limit(), DEFAULT_LIMIT, MAX_EVENTS);
        Set<String> types = typeKeys(a.types());
        // A per-day kind (snow) must not fill every slot: each kind's first day comes first.
        List<AskSnapshot.Topic> kept = AskSnapshot.roundRobinLimit(
                AskSnapshot.onePerKindAndDay(ctx.snapshot.hotTopics().stream()
                        .filter(t -> types.isEmpty() || types.contains(AskEventType.key(t.type())))
                        .filter(t -> t.inScope(ctx.scope))
                        .toList()),
                t -> AskEventType.key(t.type()), limit);
        List<TopicInfo> infos = kept.stream()
                .map(t -> new TopicInfo(t.type(), t.label(), cap(t.detail(), DETAIL_CAP),
                        iso(t.date()), t.regions(), t.safetyNote()))
                .toList();
        return ctx.finish("get_hot_topics", new HotTopicsResult(infos), () -> {
            for (AskSnapshot.Topic t : kept) {
                ctx.events.add(new AskEvidence.EventFact(AskEventType.served(t.type()), t.label(), t.date(),
                        t.safetyNote()));
            }
        });
    }

    private static Set<String> typeKeys(List<String> values) {
        Set<String> out = new HashSet<>();
        if (values != null) {
            values.stream().filter(v -> v != null && !v.isBlank())
                    .forEach(v -> out.add(AskEventType.key(v)));
        }
        return out;
    }
}
