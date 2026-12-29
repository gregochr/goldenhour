package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.service.ask.AskAnswerValidator.RawPick;
import com.gregochr.goldenhour.service.ask.AskTools.NightSpotInfo;
import com.gregochr.goldenhour.service.ask.AskTools.RankNightSpotsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.RankNightSpotsResult;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** The stub's night-sky script: {@code rank_night_spots} answered with templated text. */
final class StubNightScript {

    /** The picks the night script chose and the names of their places, in order. */
    private record Chosen(List<RawPick> picks, List<String> names) {
    }

    private StubNightScript() {
    }

    /**
     * A night-sky question: {@code rank_night_spots} for tonight (tomorrow night when the question says
     * tomorrow), the top places whose figure is pick-eligible, at distinct locations. The kind is aurora
     * when the question names the northern lights and any otherwise; the tool withholds aurora from an
     * asker without access, and the summary then says so.
     *
     * @param text  the lower-cased question
     * @param tools the tools the question is answered from
     * @return the raw answer
     * @throws StubFailure when the tool returns an error
     */
    static AskAnswerValidator.Raw nightAnswer(String text, AskTools tools) throws StubFailure {
        String kind = StubQuestionWords.isAurora(text) ? "aurora" : "any";
        String night = StubQuestionWords.isTomorrow(text) ? "tomorrow" : "tonight";
        AskToolResult<RankNightSpotsResult> result = tools.rankNightSpots(new RankNightSpotsArgs(night, kind,
                null, null, null, null, null, AskTools.MAX_NIGHT_SPOTS));
        if (result.error()) {
            throw new StubFailure("rank_night_spots returned an error: " + result.content());
        }
        RankNightSpotsResult found = result.payload();
        Chosen chosen = choose(found, kind);
        String when = found.when() == null ? night : found.when();
        return new AskAnswerValidator.Raw(true, nightSummary(chosen, when, found, kind), chosen.picks(),
                List.of(), null);
    }

    /** The top pick-eligible places at distinct locations, with their names. */
    private static Chosen choose(RankNightSpotsResult found, String kind) {
        List<RawPick> picks = new ArrayList<>();
        List<String> names = new ArrayList<>();
        Set<Long> seen = new HashSet<>();
        for (NightSpotInfo spot : found.spots()) {
            String windowId = pickWindow(spot, kind);
            if (picks.size() < StubQuestionWords.PICKS && windowId != null && seen.add(spot.locationId())) {
                picks.add(new RawPick(spot.locationId(), windowId, nightWhy(spot, windowId)));
                names.add(spot.name());
            }
        }
        return new Chosen(picks, names);
    }

    /** The summary: the best place and the ones after it, or an honest nothing. */
    private static String nightSummary(Chosen chosen, String when, RankNightSpotsResult found, String kind) {
        List<String> names = chosen.names();
        String summary;
        if (chosen.picks().isEmpty()) {
            summary = "Nothing is rated well enough for the night sky " + when + " in the forecast."
                    + (Boolean.FALSE.equals(found.auroraAvailable()) && "aurora".equals(kind)
                            ? " Aurora ratings are a Pro feature." : "");
        } else {
            summary = names.getFirst() + " looks best for the night sky " + when
                    + (names.size() > 1 ? ", followed by " + String.join(" and ", names.subList(1, names.size()))
                            : "") + ".";
        }
        return summary;
    }

    /**
     * The window a night spot may be picked at: the astro window when its sky figure reaches the pick bar,
     * else the aurora window when that does ({@code kind} aurora looks at the aurora one alone); null when
     * neither figure is pickable, so the stub never offers what the validator would drop.
     */
    private static String pickWindow(NightSpotInfo spot, String kind) {
        boolean astro = !"aurora".equals(kind) && spot.astroWindowId() != null && spot.astroStars() != null
                && spot.astroStars() >= AskSnapshot.MIN_ASTRO_PICK_RATING;
        if (astro) {
            return spot.astroWindowId();
        }
        boolean aurora = spot.auroraWindowId() != null && spot.auroraStars() != null
                && spot.auroraStars() >= AskSnapshot.MIN_AURORA_PICK_RATING;
        return aurora ? spot.auroraWindowId() : null;
    }

    private static String nightWhy(NightSpotInfo spot, String windowId) {
        boolean astro = windowId.equals(spot.astroWindowId());
        String rating = astro ? AskVerdictWords.phrase(spot.astroStars(), AskWindowKind.ASTRO)
                : AskVerdictWords.phrase(spot.auroraStars(), AskWindowKind.AURORA);
        StringBuilder why = new StringBuilder("Rated ").append(rating)
                .append(" for ").append(astro ? "stargazing" : "the northern lights");
        if (astro && spot.clearSky() != null) {
            why.append(": ").append(spot.clearSky());
        }
        return why.append(". Bortle ").append(spot.bortle()).append('.').toString();
    }
}
