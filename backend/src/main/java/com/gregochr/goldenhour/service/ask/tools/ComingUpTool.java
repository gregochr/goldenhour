package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.service.ask.AskEventType;
import com.gregochr.goldenhour.service.ask.AskEvidence;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskToolResult;
import com.gregochr.goldenhour.service.ask.AskTools.ComingUpArgs;
import com.gregochr.goldenhour.service.ask.AskTools.ComingUpInfo;
import com.gregochr.goldenhour.service.ask.AskTools.ComingUpResult;

import java.util.List;

import static com.gregochr.goldenhour.service.ask.AskTools.DEFAULT_LIMIT;
import static com.gregochr.goldenhour.service.ask.AskTools.DETAIL_CAP;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_EVENTS;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.cap;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.clamp;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.iso;

/**
 * The {@code get_coming_up} tool: the almanac entries and live hot topics on the next days' timeline.
 * Stateless over one {@link AskToolContext}, which owns the conversation's accumulators and the one
 * {@code finish}.
 */
public final class ComingUpTool {

    private final AskToolContext ctx;

    /**
     * Creates the tool over the conversation's shared context.
     *
     * @param ctx the conversation's accumulators and shared finishing logic
     */
    public ComingUpTool(AskToolContext ctx) {
        this.ctx = ctx;
    }

    /**
     * {@code get_coming_up}: every event on the next {@code days} days' timeline — the almanac
     * entries that overlap them <em>and</em> the live hot topics dated within them, so the one tool
     * answers "what is coming up" whole. The almanac is the long-range feed and holds nothing the
     * forecast is flagging this week (a solar eclipse that is a live hot topic can be absent from
     * it), so a conversation that consulted only this tool used to be told "nothing" while the
     * forecast was flagging an eclipse. A hot topic that the almanac already lists (the same type,
     * or the type of a topic the entry merged in, on a date inside the entry's span) is not
     * repeated. A merged entry is offered as its host's event only.
     *
     * @param args the optional window and limit
     * @return the entries, soonest first
     */
    public AskToolResult<ComingUpResult> getComingUp(ComingUpArgs args) {
        ComingUpArgs a = args == null ? new ComingUpArgs(null, null) : args;
        int days = clamp(a.days(), AskSnapshot.MAX_COMING_UP_DAYS, AskSnapshot.MAX_COMING_UP_DAYS);
        int limit = clamp(a.limit(), DEFAULT_LIMIT, MAX_EVENTS);
        List<AskSnapshot.ComingUp> kept = AskSnapshot.roundRobinLimit(ctx.snapshot.timeline(ctx.scope, days),
                e -> AskEventType.key(e.type()), limit);
        List<ComingUpInfo> infos = kept.stream()
                .map(e -> new ComingUpInfo(e.type(), e.title(), iso(e.startDate()),
                        iso(e.endDate()), cap(e.detail(), DETAIL_CAP), e.safetyNote()))
                .toList();
        return ctx.finish("get_coming_up", new ComingUpResult(infos), () -> {
            for (AskSnapshot.ComingUp e : kept) {
                ctx.events.add(new AskEvidence.EventFact(AskEventType.served(e.type()), e.title(), e.startDate(),
                        e.safetyNote()));
            }
        });
    }
}
