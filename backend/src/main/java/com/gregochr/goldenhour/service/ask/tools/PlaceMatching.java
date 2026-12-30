package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.service.ask.AskAreas;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskTools.NameMatch;
import com.gregochr.goldenhour.service.ask.AskTools.PlaceStatus;
import com.gregochr.goldenhour.service.evaluation.RatingValidator;
import com.gregochr.goldenhour.util.PlaceNames;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

/**
 * The pure place and area matching {@code look_up_place} and the named-area filters share: a query as
 * whole words, a place or an area matched by name or alias, and why a slot is or is not a pick.
 * {@link AskTools} keeps delegating shims, because its tests call them there.
 */
public final class PlaceMatching {

    /** What an unrated place the weather check ruled out says (stood-down-is-poor-plan.md §3 C1). */
    static final String RULED_OUT_REASON = "Poor: ruled out by the weather, so not rated.";

    private PlaceMatching() {
    }

    /**
     * Why PhotoCast does or does not recommend a slot, decided in the {@link PlaceStatus} order. Ends in a
     * check against {@link AskSnapshot#isPickEligible} and throws when the two disagree, so a pick rule added
     * there and missed here fails a test rather than quietly reading as {@code PICK}.
     *
     * @param region the slot's region
     * @param slot   the slot
     * @return the first status the slot earns
     */
    public static PlaceStatus classify(AskSnapshot.Region region, AskSnapshot.Slot slot) {
        if (!RatingValidator.isInRange(slot.rating())) {
            return PlaceStatus.UNRATED;
        }
        if (slot.canopy()) {
            return PlaceStatus.CANOPY;
        }
        if (slot.rating() < AskSnapshot.MIN_PICK_RATING) {
            return PlaceStatus.BELOW_GAME_ON;
        }
        if (slot.neighbourOutlier()) {
            return PlaceStatus.NEIGHBOUR_OUTLIER;
        }
        if (!region.pickEligible()) {
            return PlaceStatus.THIN_SAMPLE;
        }
        if (AskSnapshot.isPickEligible(region, slot)) {
            return PlaceStatus.PICK;
        }
        throw new IllegalStateException("A slot refused by AskSnapshot.isPickEligible has no look_up_place status: "
                + slot);
    }

    static String statusReason(PlaceStatus status, AskSnapshot.Region region) {
        return switch (status) {
            case UNRATED -> region.coverageReason() == null ? "Not rated for this window."
                    : "Not rated for this window. Its region was "
                            + (region.coverageReason() == CoverageReason.STOOD_DOWN
                                    ? "ruled out by the weather." : "not scored.");
            case CANOPY -> "A woodland canopy rating: how good the light under the trees is, not the sky.";
            case NEIGHBOUR_OUTLIER ->
                    "Its rating is out of line with the places beside it, so PhotoCast doubts that rating and is not "
                            + "suggesting it.";
            case THIN_SAMPLE -> "Too few places in this region were rated to recommend one.";
            case BELOW_GAME_ON, PICK -> null;
        };
    }

    /**
     * Adds one row's reason to the reasons given per status. The reasons are keyed by status, so the text that
     * says a place was ruled out by the weather stands only while every unrated row it covers was.
     *
     * @param reasons   the reasons so far, keyed by status name
     * @param status    the row's status
     * @param region    the row's region
     * @param ruledOut  whether the weather check ruled this row's place out
     */
    static void addStatusReason(Map<String, String> reasons, PlaceStatus status, AskSnapshot.Region region,
            boolean ruledOut) {
        boolean weather = status == PlaceStatus.UNRATED && ruledOut;
        String reason = weather ? RULED_OUT_REASON : statusReason(status, region);
        if (reason == null) {
            return;
        }
        String held = reasons.get(status.name());
        if (held == null || (RULED_OUT_REASON.equals(held) && !weather)) {
            reasons.put(status.name(), reason);
        }
    }

    /**
     * Matches a query against a place's name and its other names, each as a contiguous run of whole words
     * ({@link #containsRun}). {@code matchedAlias} is set only when the name did not match: the alias whose words
     * equal the query if there is one, else the matching alias with the fewest characters, ties broken
     * case-insensitively alphabetically ({@link AskAreas#ALIAS_ORDER}), never by the order the aliases arrive in.
     *
     * @param name    the place's name
     * @param aliases the place's other names, in any order
     * @param wanted  the query's words
     * @return the match, or null when neither the name nor an alias matches
     */
    public static NameMatch matchPlace(String name, List<String> aliases, List<String> wanted) {
        List<String> nameWords = placeWords(name);
        boolean nameMatches = containsRun(nameWords, wanted);
        AliasHits hits = aliasHits(aliases, wanted);
        if (!nameMatches && hits.shortest() == null) {
            return null;
        }
        boolean exact = nameWords.equals(wanted) || hits.equal() != null;
        String matched = nameMatches ? null : hits.best();
        return new NameMatch(exact, matched);
    }

    /**
     * The best aliases for a query, by {@link AskAreas#ALIAS_ORDER}: {@code equal} among those whose words are
     * the query's, {@code shortest} among all those holding it; each null when there is none.
     */
    private record AliasHits(String equal, String shortest) {

        String best() {
            return equal != null ? equal : shortest;
        }
    }

    private static AliasHits aliasHits(List<String> aliases, List<String> wanted) {
        String equalAlias = null;
        String shortest = null;
        for (String alias : aliases) {
            List<String> words = placeWords(alias);
            if (!containsRun(words, wanted)) {
                continue;
            }
            if (words.equals(wanted) && (equalAlias == null || AskAreas.ALIAS_ORDER.compare(alias, equalAlias) < 0)) {
                equalAlias = alias;
            }
            if (shortest == null || AskAreas.ALIAS_ORDER.compare(alias, shortest) < 0) {
                shortest = alias;
            }
        }
        return new AliasHits(equalAlias, shortest);
    }

    /**
     * The named area a query names: the query's words contain the area's name or one alias as a contiguous run
     * ({@link #containsRun}, the reverse direction from places, so "along hadrians wall" matches). The longest
     * matched run wins, then name order. A query that is only part of a longer name matches nothing.
     *
     * @param areas  the named areas
     * @param wanted the query's words
     * @return the area, or null
     */
    public static AskSnapshot.Area matchArea(List<AskSnapshot.Area> areas, List<String> wanted) {
        List<AskSnapshot.Area> matched = matchingAreas(areas, wanted);
        return matched.isEmpty() ? null : matched.getFirst();
    }

    /** An area and the words of the longest run of its name or aliases that a query contained. */
    private record AreaHit(AskSnapshot.Area area, List<String> run) {
    }

    /**
     * Every named area a query names, best first: the longest matched run, then name order. The first is what
     * {@link #matchArea} returns; the rest are what the "also matched areas" note lists, so a question naming
     * two areas ("Swaledale or Wensleydale") is not answered as the first alone without saying so.
     *
     * <p>An area whose matched words are only a part of the best match's words is not "also" matched: a
     * question for "Hadrian's Wall & Tynedale" also contains the words of the ordinary area "Hadrian's Wall",
     * and listing it would offer a second lookup for the same place.
     *
     * @param areas  the named areas
     * @param wanted the query's words
     * @return the matching areas, best first; empty when none matches
     */
    public static List<AskSnapshot.Area> matchingAreas(List<AskSnapshot.Area> areas, List<String> wanted) {
        List<AreaHit> hits = new ArrayList<>();
        for (AskSnapshot.Area area : areas) {
            List<String> run = List.of();
            List<String> nameWords = placeWords(area.name());
            if (containsRun(wanted, nameWords)) {
                run = nameWords;
            }
            for (String alias : area.aliases()) {
                List<String> words = placeWords(alias);
                if (words.size() > run.size() && containsRun(wanted, words)) {
                    run = words;
                }
            }
            if (!run.isEmpty()) {
                hits.add(new AreaHit(area, run));
            }
        }
        hits.sort(Comparator.<AreaHit>comparingInt(hit -> hit.run().size()).reversed()
                .thenComparing(hit -> hit.area().name(), String.CASE_INSENSITIVE_ORDER));
        List<AskSnapshot.Area> matched = new ArrayList<>();
        for (AreaHit hit : hits) {
            if (matched.isEmpty() || !containsRun(hits.getFirst().run(), hit.run())) {
                matched.add(hit.area());
            }
        }
        return matched;
    }

    /**
     * A place name as words: lower case, apostrophes removed, every other non-letter-or-digit a gap. Not
     * {@link AskQuestionSanitiser}'s normaliser, whose filler-word list would drop the "the" of a place name.
     *
     * @param text a place name or a query
     * @return its words, possibly empty
     */
    public static List<String> placeWords(String text) {
        return PlaceNames.words(text);
    }

    /**
     * Whether {@code words} holds {@code run} as a contiguous run of whole words.
     *
     * @param words the place's words
     * @param run   the query's words
     * @return true when the run appears
     */
    public static boolean containsRun(List<String> words, List<String> run) {
        return PlaceNames.containsRun(words, run);
    }
}
