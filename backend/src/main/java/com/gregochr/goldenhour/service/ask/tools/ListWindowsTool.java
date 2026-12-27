package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.service.ask.AskClock;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskToolResult;
import com.gregochr.goldenhour.service.ask.AskTools.LaterWindowInfo;
import com.gregochr.goldenhour.service.ask.AskTools.ListWindowsResult;
import com.gregochr.goldenhour.service.ask.AskTools.PickInfo;
import com.gregochr.goldenhour.service.ask.AskTools.WindowInfo;
import com.gregochr.goldenhour.service.ask.AskWindowKind;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * The {@code list_windows} tool: every window in the window set, with its served figures and the later
 * windows whose tide {@code look_up_place} can give. Stateless over one {@link AskToolContext}, which owns
 * the conversation's accumulators and the one {@code finish}.
 */
public final class ListWindowsTool {

    private final AskToolContext ctx;

    /**
     * Creates the tool over the conversation's shared context.
     *
     * @param ctx the conversation's accumulators and shared finishing logic
     */
    public ListWindowsTool(AskToolContext ctx) {
        this.ctx = ctx;
    }

    /**
     * {@code list_windows}: every window in the window set, with the served verdict, best rating
     * (the served figure with neighbour outliers left out, so it does not advertise a rating only an
     * outlier holds), the window's rating distribution over the question's scope
     * ({@link AskSnapshot.Spread}) and the forecast's BEST BET / ALSO GOOD pick when it is in scope.
     *
     * @return the windows
     */
    public AskToolResult<ListWindowsResult> listWindows() {
        List<WindowInfo> windows = new ArrayList<>(ctx.snapshot.windows().stream().map(this::windowInfo).toList());
        windows.addAll(nightWindowInfos());
        // An aurora row exists only for an asker who may see aurora: an answer built from it is role-bound, so
        // it is never stored (as rank_night_spots'). Astro rows alone are public and leave it cacheable.
        boolean auroraListed = windows.stream()
                .anyMatch(w -> AskWindowKind.AURORA.name().equalsIgnoreCase(w.event()));
        // Typed conversations only: the user-less (Ready) result never mentions a later window.
        List<LaterWindowInfo> later = ctx.user.hasUser() ? ctx.snapshot.laterWindows().stream()
                .map(w -> new LaterWindowInfo(w.id(), ctx.dayWord(w.date()),
                        w.targetType().name().toLowerCase(Locale.ROOT), AskClock.londonHHmm(w.eventTime())))
                .toList() : List.of();
        return ctx.finish("list_windows", new ListWindowsResult(windows, later), () -> {
            if (auroraListed) {
                ctx.uncacheable = true;
            }
            // Only a result the cap accepted was seen by the model, so only its windows are carried.
            windows.stream().filter(w -> w.spread() != null).forEach(w -> ctx.listedWindows.add(w.id()));
        });
    }

    /**
     * The night windows {@code list_windows} appends after the solar ones: tonight's and tomorrow night's
     * astro window when it holds a place in scope, and the aurora window likewise <em>only for an asker
     * who may see aurora figures</em>. An aurora window's existence is derived from the aurora results,
     * whose endpoints are PRO/ADMIN, so a LITE conversation (and the user-less Ready one) lists astro
     * windows alone. A night row carries its id, day word, kind and start time and <em>no figure</em> (no
     * {@code bestRating}, no verdict): the figures come only from {@code rank_night_spots}, which is
     * uncacheable, so prose built from this list cannot carry an aurora star into the shared cache.
     */
    private List<WindowInfo> nightWindowInfos() {
        boolean canSeeAurora = ctx.user.canSeeAurora();
        List<WindowInfo> infos = new ArrayList<>();
        for (AskSnapshot.Night night : ctx.snapshot.nights().nights()) {
            if (night.kind() == AskWindowKind.AURORA && !canSeeAurora) {
                continue;
            }
            boolean hasPlace = night.spots().stream().anyMatch(s -> ctx.scope.contains(s.regionName())
                    && AskSnapshot.nightRating(night.kind(), s) != null);
            if (hasPlace) {
                infos.add(new WindowInfo(night.id(), nightWord(night.date()),
                        night.kind().name().toLowerCase(Locale.ROOT), AskClock.londonHHmm(night.start()), null,
                        null, null, null));
            }
        }
        return infos;
    }

    /** {@code Tonight} for the night in progress or next to begin, else {@code Tomorrow night}. */
    private String nightWord(LocalDate date) {
        return date.equals(ctx.snapshot.nights().tonight()) ? "Tonight" : "Tomorrow night";
    }

    private WindowInfo windowInfo(AskSnapshot.Window w) {
        BriefingWindow.Pick pick = w.pick();
        boolean pickInScope = pick != null && ctx.scope.contains(pick.regionName());
        PickInfo named = pickInScope
                ? new PickInfo(pick.regionName(), pick.locationName(), pick.locationId()) : null;
        boolean best = pickInScope && pick.kind() == BriefingWindow.PickKind.BEST;
        boolean also = pickInScope && pick.kind() == BriefingWindow.PickKind.ALSO;
        return new WindowInfo(w.id(), ctx.dayWord(w.date()), w.targetType().name().toLowerCase(
                Locale.ROOT), clock(w), w.verdict() == null ? null : w.verdict().name(),
                w.bestRating(), best ? named : null, also ? named : null,
                AskSnapshot.Spread.of(w, ctx.scope));
    }

    private static String clock(AskSnapshot.Window w) {
        return AskClock.londonHHmm(w.eventTime());
    }
}
