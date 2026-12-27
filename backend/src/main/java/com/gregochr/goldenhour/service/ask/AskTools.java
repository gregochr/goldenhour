package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.ask.tools.AskPickOrder;
import com.gregochr.goldenhour.service.ask.tools.AskToolContext;
import com.gregochr.goldenhour.service.ask.tools.ComingUpTool;
import com.gregochr.goldenhour.service.ask.tools.HotTopicsTool;
import com.gregochr.goldenhour.service.ask.tools.ListWindowsTool;
import com.gregochr.goldenhour.service.ask.tools.LookUpPlaceTool;
import com.gregochr.goldenhour.service.ask.tools.PlaceMatching;
import com.gregochr.goldenhour.service.ask.tools.RankNightSpotsTool;
import com.gregochr.goldenhour.service.ask.tools.RankSpotsTool;

import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * The read-only tools Claude may call to answer a question (plan §2.2), over one
 * {@link AskSnapshot}. One instance is one conversation: it counts the characters it has returned,
 * remembers exactly which (location, window) pairs and events it handed out so the validator can
 * hold an answer to them, and notes whether the asker's own drive times were used.
 *
 * <p>Every method returns an {@link AskToolResult}; a bad argument is an error result, never an
 * exception. There is no Claude call and no SDK type in this class — the engine (B2a) maps the
 * model's tool-use input onto the argument records and the result's {@code content} onto a
 * {@code tool_result} block.
 *
 * <p><b>What a tool may return.</b> Every recommending tool returns only pick-eligible slots
 * ({@link AskSnapshot#isPickEligible}): never a wood, never a slot under 3★, never a region the Plan tab
 * would refuse a verdict. The one exception is {@code look_up_place}, which explains one named place's
 * served rating whatever its eligibility and adds nothing to the evidence, so it can never make a pick. The
 * served tide state and the location's tide preference are separate fields and are never merged.
 * Nothing about home reaches a user-less conversation.
 *
 * <p>The tool bodies live in {@code service.ask.tools}: one class per tool over a shared
 * {@link AskToolContext}, which owns the accumulators and the one {@code finish}. This class is the
 * façade the engines call and keeps the public records, constants and test-visible statics.
 *
 * <p>Not thread-safe; a conversation is single-threaded.
 */
public class AskTools {

    /** Total characters of successful tool output one conversation may receive. */
    public static final int RESULT_CHAR_CAP = 9_000;

    /** The most spots {@code rank_spots} returns. */
    public static final int MAX_SPOTS = 8;

    /** The most topics {@code get_hot_topics} and entries {@code get_coming_up} return. */
    public static final int MAX_EVENTS = 10;

    /** The default for any {@code limit} the model leaves out. */
    public static final int DEFAULT_LIMIT = 5;

    /** The longest headline returned for a spot. */
    public static final int HEADLINE_CAP = 120;

    /**
     * The longest forecast summary that stands in for a missing headline, where the result fits the conversation's
     * {@link #RESULT_CHAR_CAP}. Lower than {@link #SUMMARY_CAP}.
     */
    public static final int SUMMARY_HEADLINE_CAP = 160;

    /**
     * The cap a result's summary headlines are rebuilt with when it does not fit at {@link #SUMMARY_HEADLINE_CAP}
     * (eight windows of busy-day {@code list_windows} plus a full {@code rank_spots} does not). Below this they are
     * left out.
     */
    public static final int SHORT_SUMMARY_HEADLINE_CAP = 80;

    /** The longest detail returned for a topic or an entry. */
    public static final int DETAIL_CAP = 200;

    /** The note {@code rank_spots} gives when nothing is pick-eligible. */
    public static final String NOTHING_ELIGIBLE_NOTE = "Nothing rated 3★ or better in scope.";

    /** The note {@code rank_spots} gives when the filters leave nothing. */
    public static final String NOTHING_MATCHES_NOTE =
            "Nothing pick-eligible matches those filters. Try fewer filters.";

    /** The note {@code rank_spots} gives when a drive limit cannot be applied. */
    public static final String NO_DRIVE_TIMES_NOTE =
            "No drive times are stored for this account, so a drive limit cannot be applied.";

    /** The note {@code rank_spots} gives when {@code nearHome} is asked of an account with no saved home. */
    public static final String NO_HOME_NOTE = "nearHome is not available: no home postcode is saved.";

    /** The note {@code rank_spots} gives when {@code favourites} is asked of a reader who has starred nothing. */
    public static final String NO_FAVOURITES_NOTE = "favourites is not available: no places or areas are bookmarked.";

    /** The most spots {@code rank_night_spots} returns. */
    public static final int MAX_NIGHT_SPOTS = 10;

    /** The {@code minStars} {@code rank_night_spots} applies when the model leaves it out. */
    public static final int DEFAULT_MIN_NIGHT_STARS = 3;

    /** The top of the star scale, the bound of {@code minStars}. */
    public static final int MAX_NIGHT_STARS = 5;

    /** The dimmest sky on the Bortle scale, the bound of {@code maxBortle}. */
    public static final int MAX_BORTLE = 9;

    /** The longest summary returned for a night spot. */
    public static final int NIGHT_SUMMARY_CAP = 120;

    /** The longest cloud explanation ("clear skies") returned for a night spot. */
    public static final int CLEAR_SKY_CAP = 100;

    /** What {@code rank_night_spots} notes, and the model repeats, for an asker with no aurora access. */
    public static final String AURORA_PRO_NOTE = "aurora ratings are a Pro feature";

    /** The note {@code rank_night_spots} gives when the filters leave no night spot. */
    public static final String NOTHING_NIGHT_MATCHES_NOTE =
            "Nothing matches those filters. Try fewer filters or a lower minStars.";

    /** What the aurora state reads for a later night with no result rows: the state cache is tonight's only. */
    public static final String AURORA_NOT_FORECAST_YET = "not forecast yet";

    /** The most distinct places {@code look_up_place} returns for one name. */
    public static final int MAX_PLACE_MATCHES = 4;

    /**
     * The most (place, window) rows {@code look_up_place} returns. The conversation's character cap is shared with
     * {@code list_windows}, which comes first, so one lookup is held to under half of it
     * ({@code AskToolsLookUpPlaceTest} measures the worst case).
     */
    public static final int MAX_PLACE_ROWS = 6;

    /**
     * The row cap when any row carries {@link PlaceDetail} or a {@link PlaceInfo#nearestTide}: a detail row costs
     * about 300 characters, so six would not fit the 4,500-character bound.
     */
    public static final int MAX_PLACE_ROWS_WITH_DETAIL = 4;

    /**
     * The longest {@link PlaceInfo#nearestTide} phrase a row carries. Real phrases ("HW 06:42 · 40m after sunrise")
     * are 30 characters or fewer.
     */
    public static final int NEAREST_TIDE_CAP = 60;

    /** The most later-window tides one {@code look_up_place} result carries (ask-place-tide plan T2-9). */
    public static final int MAX_LATER_TIDE_ROWS = 2;

    /** The most rows of the one place a {@code look_up_place} answer is about that carry {@link PlaceDetail}. */
    public static final int MAX_DETAIL_ROWS = 4;

    /** The longest forecast summary a {@link PlaceDetail} carries. */
    public static final int SUMMARY_CAP = 200;

    /** The most windows a named-area {@code look_up_place} lists. */
    public static final int MAX_AREA_WINDOWS = 4;

    /** The most places a named-area {@code look_up_place} lists for one window. */
    public static final int MAX_AREA_PLACES = 6;

    /** The most place names the "also matched" note gives. */
    public static final int MAX_ALSO_MATCHED = 3;

    /** What a named-area lookup notes when every member with a forecast is outside the question's regions. */
    public static final String AREA_OUT_OF_SCOPE_NOTE =
            "That named area is outside the regions this question is about.";

    /** What a named-area lookup notes when no member has a slot in the windows. */
    public static final String AREA_NO_PLACES_NOTE = "None of the named area's places is in these windows.";

    /** What a named-area lookup notes when some window listed only its best places. */
    public static final String AREA_PLACES_CUT_NOTE =
            "Some windows list only their best " + MAX_AREA_PLACES + " places; ask about a place by name.";

    /** What every named-area lookup ends with. */
    public static final String AREA_SUGGEST_NOTE = "To suggest places here, call rank_spots with areaName.";

    /**
     * The longest list of known named areas an unknown {@code areaName} error gives. Sized so every name fits
     * with the 24 sub-regions beside the ordinary areas (the 25 names are about 650 characters); a longer list
     * is cut, not refused.
     */
    public static final int KNOWN_AREAS_CAP = 1_200;

    /** The most other area names the "also matched areas" note gives. */
    public static final int MAX_ALSO_AREAS = 5;

    /** What {@code look_up_place} notes when no place in the windows carries the name. */
    public static final String NO_SUCH_PLACE_NOTE = "No place by that name is in these windows.";

    /** What {@code look_up_place} notes when the name matches only places outside the question's regions. */
    public static final String PLACE_OUT_OF_SCOPE_NOTE = "That place is outside the regions this question is about.";

    /** The most place names {@code look_up_place} suggests when a misspelling is as near to several names. */
    public static final int MAX_SPELLING_SUGGESTIONS = 3;

    /** The longest reader spelling {@code closestTo} echoes back. */
    public static final int CLOSEST_TO_CAP = 60;

    /** What {@code look_up_place} notes when a misspelling is as near to several names as to one. */
    public static final String SPELLING_TIE_NOTE = "No place has that spelling; closest names are in suggestions.";

    /** Who a warning is from, said once in the facts block. */
    public static final String WARNING_SOURCE = "Met Office Weather Warnings";

    /** The stale instruction: an empty or partial list must never read as an all-clear. */
    public static final String WARNING_STALE_NOTE =
            "The warnings feed may be out of date: say these warnings may be out of date.";

    /** The most warnings listed in the facts block. */
    public static final int MAX_WARNINGS = 3;

    /** The most "what to expect" lines one warning carries. */
    public static final int MAX_WARNING_EXPECT_LINES = 2;

    /** The most places one warning names. */
    public static final int MAX_WARNING_PLACES = 5;

    /** The characters of a headline or a line before the cut. */
    public static final int MAX_WARNING_TEXT = 160;

    private final AskToolContext ctx;
    private final ListWindowsTool listWindowsTool;
    private final RankSpotsTool rankSpotsTool;
    private final LookUpPlaceTool lookUpPlaceTool;
    private final RankNightSpotsTool rankNightSpotsTool;
    private final HotTopicsTool hotTopicsTool;
    private final ComingUpTool comingUpTool;

    /**
     * Creates the tools for one conversation.
     *
     * @param snapshot   the served snapshot every tool reads
     * @param user       who is asking; a user-less context refuses {@code maxDriveMinutes}
     * @param scope      the regions the question is about
     * @param driveTimes the source of the asker's own drive times
     * @param mapper     serialises results for the model
     */
    public AskTools(AskSnapshot snapshot, AskUserContext user, AskScope scope,
            DriveTimeResolver driveTimes, ObjectMapper mapper) {
        this(snapshot, user, scope, driveTimes, mapper, AskLocationNames.NONE);
    }

    /**
     * Creates the tools for one conversation, with the coordinates {@code nearHome} measures from.
     *
     * @param snapshot   the served snapshot every tool reads
     * @param user       who is asking; a user-less context refuses {@code maxDriveMinutes} and
     *                   {@code nearHome}
     * @param scope      the regions the question is about
     * @param driveTimes the source of the asker's own drive times
     * @param mapper     serialises results for the model
     * @param places     the enabled locations' coordinates, read lazily and only for {@code nearHome};
     *                   a conversation passes one memoised lookup so it costs one query
     */
    AskTools(AskSnapshot snapshot, AskUserContext user, AskScope scope,
            DriveTimeResolver driveTimes, ObjectMapper mapper, AskLocationNames places) {
        this(snapshot, user, scope, driveTimes, mapper, places, null);
    }

    /**
     * Creates the tools for one conversation, with the windows {@code rank_spots} may rank within.
     *
     * @param snapshot    the served snapshot every tool reads
     * @param user        who is asking
     * @param scope       the regions the question is about
     * @param driveTimes  the source of the asker's own drive times
     * @param mapper      serialises results for the model
     * @param places      the enabled locations' coordinates, read lazily and only for {@code nearHome}
     * @param windowBound the window ids {@code rank_spots} is confined to (a Ready pick question's own
     *                    offer windows), or null for every window
     */
    AskTools(AskSnapshot snapshot, AskUserContext user, AskScope scope,
            DriveTimeResolver driveTimes, ObjectMapper mapper, AskLocationNames places,
            List<String> windowBound) {
        this.ctx = new AskToolContext(snapshot, user, scope, driveTimes, mapper, places, windowBound);
        this.listWindowsTool = new ListWindowsTool(ctx);
        this.rankSpotsTool = new RankSpotsTool(ctx);
        this.lookUpPlaceTool = new LookUpPlaceTool(ctx);
        this.rankNightSpotsTool = new RankNightSpotsTool(ctx);
        this.hotTopicsTool = new HotTopicsTool(ctx);
        this.comingUpTool = new ComingUpTool(ctx);
    }

    // -- argument records -------------------------------------------------------------------

    /**
     * Arguments of {@code rank_spots}; every field is optional.
     *
     * @param windowIds       windows to rank within; null or empty means every window
     * @param regionNames     regions to rank within; null or empty means every region in scope
     * @param coastalOnly     true to keep only coastal spots
     * @param tideState       HIGH, MID or LOW: keep only spots whose served tide state matches
     * @param maxDriveMinutes keep only spots within this many minutes' drive of the asker's home
     * @param nearHome        true to keep only spots within the asker's saved local radius of home, as
     *                        the crow flies (the server resolves the radius; no drive time is needed)
     * @param limit           how many spots, at most {@value AskTools#MAX_SPOTS}
     * @param areaName        only places in this named area, by its name or another name for it; typed
     *                        conversations only
     * @param favourites      true to rank only the reader's own favourites (starred places and members of
     *                        starred areas) and to show which are starred; typed conversations only
     */
    public record RankSpotsArgs(List<String> windowIds, List<String> regionNames,
            Boolean coastalOnly, String tideState, Integer maxDriveMinutes, Boolean nearHome,
            Integer limit, String areaName, Boolean favourites) {

        /**
         * Arguments with no {@code favourites}.
         *
         * @param windowIds       windows to rank within
         * @param regionNames     regions to rank within
         * @param coastalOnly     true to keep only coastal spots
         * @param tideState       HIGH, MID or LOW
         * @param maxDriveMinutes a drive limit in minutes
         * @param nearHome        true to keep only spots near home
         * @param limit           how many spots
         * @param areaName        a named area
         */
        public RankSpotsArgs(List<String> windowIds, List<String> regionNames, Boolean coastalOnly,
                String tideState, Integer maxDriveMinutes, Boolean nearHome, Integer limit, String areaName) {
            this(windowIds, regionNames, coastalOnly, tideState, maxDriveMinutes, nearHome, limit, areaName, null);
        }

        /**
         * Arguments with no {@code areaName}.
         *
         * @param windowIds       windows to rank within
         * @param regionNames     regions to rank within
         * @param coastalOnly     true to keep only coastal spots
         * @param tideState       HIGH, MID or LOW
         * @param maxDriveMinutes a drive limit in minutes
         * @param nearHome        true to keep only spots near home
         * @param limit           how many spots
         */
        public RankSpotsArgs(List<String> windowIds, List<String> regionNames, Boolean coastalOnly,
                String tideState, Integer maxDriveMinutes, Boolean nearHome, Integer limit) {
            this(windowIds, regionNames, coastalOnly, tideState, maxDriveMinutes, nearHome, limit, null, null);
        }

        /**
         * Arguments with no {@code nearHome}.
         *
         * @param windowIds       windows to rank within
         * @param regionNames     regions to rank within
         * @param coastalOnly     true to keep only coastal spots
         * @param tideState       HIGH, MID or LOW
         * @param maxDriveMinutes a drive limit in minutes
         * @param limit           how many spots
         */
        public RankSpotsArgs(List<String> windowIds, List<String> regionNames, Boolean coastalOnly,
                String tideState, Integer maxDriveMinutes, Integer limit) {
            this(windowIds, regionNames, coastalOnly, tideState, maxDriveMinutes, null, limit, null, null);
        }
    }

    /**
     * Arguments of {@code get_hot_topics}; every field is optional.
     *
     * @param types topic types to keep; null or empty means all
     * @param limit how many topics, at most {@value AskTools#MAX_EVENTS}
     */
    public record HotTopicsArgs(List<String> types, Integer limit) {
    }

    /**
     * Arguments of {@code get_coming_up}; every field is optional.
     *
     * @param days  how many days ahead, at most {@value AskSnapshot#MAX_COMING_UP_DAYS}
     * @param limit how many entries, at most {@value AskTools#MAX_EVENTS}
     */
    public record ComingUpArgs(Integer days, Integer limit) {
    }

    /**
     * Arguments of {@code rank_night_spots}; every field is optional.
     *
     * @param night           {@code tonight} (the default), {@code tomorrow}, or the ISO date of one of the
     *                        two nights {@code list_windows} names
     * @param kind            {@code astro}, {@code aurora} or {@code any} (the default: the union of
     *                        whichever kinds have results)
     * @param regionNames     regions to rank within; null or empty means every region in scope
     * @param minStars        the least rating a spot's figure may carry, 1-5; defaults to 3
     * @param maxBortle       keep only spots at or under this Bortle class, 1-9
     * @param maxDriveMinutes keep only spots within this many minutes' drive of the asker's home
     * @param nearHome        true to keep only spots within the asker's saved local radius of home, as the
     *                        crow flies (exactly as {@code rank_spots})
     * @param limit           how many spots, at most {@value AskTools#MAX_NIGHT_SPOTS}
     * @param areaName        only places in this named area, by its name or another name for it; typed
     *                        conversations only
     */
    public record RankNightSpotsArgs(String night, String kind, List<String> regionNames, Integer minStars,
            Integer maxBortle, Integer maxDriveMinutes, Boolean nearHome, Integer limit, String areaName) {

        /**
         * Arguments with no {@code areaName}.
         *
         * @param night           the night
         * @param kind            astro, aurora or any
         * @param regionNames     regions to rank within
         * @param minStars        the least rating
         * @param maxBortle       the highest Bortle class
         * @param maxDriveMinutes a drive limit in minutes
         * @param nearHome        true to keep only spots near home
         * @param limit           how many spots
         */
        public RankNightSpotsArgs(String night, String kind, List<String> regionNames, Integer minStars,
                Integer maxBortle, Integer maxDriveMinutes, Boolean nearHome, Integer limit) {
            this(night, kind, regionNames, minStars, maxBortle, maxDriveMinutes, nearHome, limit, null);
        }
    }

    // -- result records ---------------------------------------------------------------------

    /**
     * A forecast-wide pick as {@code list_windows} names it.
     *
     * @param region     the pick's region
     * @param location   the pick's location, or null
     * @param locationId the pick's location id, or null
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record PickInfo(String region, String location, Long locationId) {
    }

    /**
     * One window as {@code list_windows} returns it.
     *
     * @param id         the window id
     * @param day        Today, Tomorrow or the weekday
     * @param event      sunrise or sunset
     * @param time       HH:mm in the UK, or null. For a sunrise or sunset it is the EARLIEST event time across all
     *                   places, never any one place's own (that is {@link SpotInfo#time} or {@link PlaceInfo#time});
     *                   for a night row, the night's start
     * @param verdict    the window's served verdict
     * @param bestRating the window's served best rating with any neighbour outlier left out, or null
     * @param bestBet    the BEST BET pick when it is in scope, or null
     * @param alsoGood   the ALSO GOOD pick when it is in scope, or null
     * @param spread     the window's rating distribution over the question's scope
     *                   ({@link AskSnapshot.Spread}); null for a night row, which carries no figure
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record WindowInfo(String id, String day, String event, String time, String verdict,
            Integer bestRating, PickInfo bestBet, PickInfo alsoGood, AskSnapshot.Spread spread) {

        /**
         * A window with no spread: a night row.
         *
         * @param id         the window id
         * @param day        Today, Tomorrow or the weekday
         * @param event      sunrise, sunset, astro or aurora
         * @param time       the event time, or null
         * @param verdict    the window's served verdict, or null
         * @param bestRating the window's served best rating, or null
         * @param bestBet    the BEST BET pick, or null
         * @param alsoGood   the ALSO GOOD pick, or null
         */
        public WindowInfo(String id, String day, String event, String time, String verdict,
                Integer bestRating, PickInfo bestBet, PickInfo alsoGood) {
            this(id, day, event, time, verdict, bestRating, bestBet, alsoGood, null);
        }
    }

    /**
     * A later window as {@code list_windows} lists it: a sunrise or sunset that is not rated, whose tide
     * {@code look_up_place} can give (ask-place-tide plan T2-4).
     *
     * @param id    the window id, for {@code look_up_place} only
     * @param day   Today, Tomorrow or the weekday
     * @param event sunrise or sunset
     * @param time  the earliest UK clock time of the event across all places, never any one place's own
     */
    public record LaterWindowInfo(String id, String day, String event, String time) {
    }

    /**
     * The {@code list_windows} result.
     *
     * @param windows      the windows, chronological
     * @param laterWindows later sunrises and sunsets that are not rated, for tide questions; typed
     *                     conversations only, and omitted when empty so a user-less result keeps its bytes
     */
    public record ListWindowsResult(List<WindowInfo> windows,
            @JsonInclude(JsonInclude.Include.NON_EMPTY) List<LaterWindowInfo> laterWindows) {
    }

    /**
     * One spot as {@code rank_spots} returns it.
     *
     * @param locationId    the location id
     * @param name          the location name
     * @param region        the region name
     * @param windowId      the window id
     * @param rating        the served rating
     * @param verdict       the slot's served verdict
     * @param tideState     the served tide state at the event; null for an inland place
     * @param tideAligned   whether the water suits here ({@code tideGood}); null
     *                      for an inland place. Separate from {@code tideState}, never merged
     * @param tideFitPhrase the served tide-fit sentence, or null
     * @param headline      the served headline, at most {@value AskTools#HEADLINE_CAP} characters; where none is
     *                      served, the slot's cleaned summary at most {@value AskTools#SUMMARY_HEADLINE_CAP}
     *                      (never for an unrated or neighbour-outlier slot, never the "not forecast" placeholder);
     *                      or null
     * @param pick          BEST or ALSO when this is the window's forecast-wide pick, else null
     * @param driveMinutes  minutes from the asker's home; present only when a drive limit was given
     * @param fierySky      the slot's served Red Sky potential out of 100; present only in a typed
     *                      conversation (never the Ready precompute) and only when the slot has one
     * @param goldenHour    the slot's served Golden Hour potential out of 100; same presence rule as
     *                      {@code fierySky}
     * @param favourite     true when this is one of the reader's favourites; present only when the result shows
     *                      favourites ({@code favourites: true}, or the favourite tie-break changed the list)
     * @param favouriteArea the name of the reader's starred area this place belongs to; same presence rule as
     *                      {@code favourite}
     * @param time          this place's own sunrise or sunset, HH:mm in the UK; omitted when the slot has none
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record SpotInfo(long locationId, String name, String region, String windowId,
            int rating, String verdict, String tideState, Boolean tideAligned,
            String tideFitPhrase, String headline, String pick, Integer driveMinutes,
            Integer fierySky, Integer goldenHour, Boolean favourite, String favouriteArea, String time) {

        /**
         * A spot with no time of its own.
         *
         * @param locationId    the location id
         * @param name          the location name
         * @param region        the region name
         * @param windowId      the window id
         * @param rating        the served rating
         * @param verdict       the slot's served verdict
         * @param tideState     the served tide state
         * @param tideAligned   whether the water suits here ({@code tideGood})
         * @param tideFitPhrase the served tide-fit sentence
         * @param headline      the served headline
         * @param pick          BEST or ALSO, else null
         * @param driveMinutes  minutes from home, or null
         * @param fierySky      Red Sky out of 100, or null
         * @param goldenHour    Golden Hour out of 100, or null
         * @param favourite     true when a favourite, or null
         * @param favouriteArea the starred area's name, or null
         */
        public SpotInfo(long locationId, String name, String region, String windowId,
                int rating, String verdict, String tideState, Boolean tideAligned,
                String tideFitPhrase, String headline, String pick, Integer driveMinutes,
                Integer fierySky, Integer goldenHour, Boolean favourite, String favouriteArea) {
            this(locationId, name, region, windowId, rating, verdict, tideState, tideAligned, tideFitPhrase,
                    headline, pick, driveMinutes, fierySky, goldenHour, favourite, favouriteArea, null);
        }

        /**
         * A spot that shows no favourite marks.
         *
         * @param locationId    the location id
         * @param name          the location name
         * @param region        the region name
         * @param windowId      the window id
         * @param rating        the served rating
         * @param verdict       the slot's served verdict
         * @param tideState     the served tide state
         * @param tideAligned   whether the water suits here ({@code tideGood})
         * @param tideFitPhrase the served tide-fit sentence
         * @param headline      the served headline
         * @param pick          BEST or ALSO, else null
         * @param driveMinutes  minutes from home, or null
         * @param fierySky      Red Sky out of 100, or null
         * @param goldenHour    Golden Hour out of 100, or null
         */
        public SpotInfo(long locationId, String name, String region, String windowId,
                int rating, String verdict, String tideState, Boolean tideAligned,
                String tideFitPhrase, String headline, String pick, Integer driveMinutes,
                Integer fierySky, Integer goldenHour) {
            this(locationId, name, region, windowId, rating, verdict, tideState, tideAligned, tideFitPhrase,
                    headline, pick, driveMinutes, fierySky, goldenHour, null, null);
        }
    }

    /** Why a {@link RankSpotsResult#companion} sits beside the {@link RankSpotsResult#lead}. */
    public enum CompanionKind {
        /** The favourite-blind winner scores the same as the favourite lead. */
        TIED,
        /** The reader's best favourite ranks lower than the lead. */
        YOUR_FAVOURITE,
        /** Asked about the reader's own places: the favourite lead is rated lower than a place elsewhere. */
        HIGHER_ELSEWHERE
    }

    /**
     * The {@code rank_spots} result.
     *
     * @param spots            the spots, best first
     * @param note             why the list is empty, or how many places the neighbour guard withheld (never
     *                         which), or null
     * @param withinMilesOfHome the radius {@code nearHome} was resolved to, in miles, so the model can
     *                         say "within N miles of home"; null when {@code nearHome} was not used
     * @param lead             the answer to a "best" question, present only when the result shows favourites
     *                         (find-and-favourites-plan D4b); null otherwise, which keeps a shared result's bytes
     * @param companion        the one other place to name beside the lead, or null
     * @param companionKind    why the companion is named ({@link CompanionKind}); present with the companion
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record RankSpotsResult(List<SpotInfo> spots, String note, Integer withinMilesOfHome, SpotInfo lead,
            SpotInfo companion, CompanionKind companionKind) {

        /**
         * A result that did not use {@code nearHome}.
         *
         * @param spots the spots, best first
         * @param note  why the list is empty, or null
         */
        public RankSpotsResult(List<SpotInfo> spots, String note) {
            this(spots, note, null, null, null, null);
        }
    }

    /**
     * One place's night as {@code rank_night_spots} returns it. A figure is present only when that kind has
     * a result for the place and night, and the aurora ones only for an asker who may see them. A pick must
     * be on the window of the figure it cites: {@code astroWindowId} for the sky, {@code auroraWindowId} for
     * the northern lights.
     *
     * @param locationId    the location id
     * @param name          the location name
     * @param region        the region name
     * @param astroWindowId the astro window id, present with the astro figures
     * @param auroraWindowId the aurora window id, present with the aurora figures
     * @param nightStart    the night's nautical dusk, {@code HH:mm} UK local, or null
     * @param nightEnd      the night's nautical dawn, {@code HH:mm} UK local, or null
     * @param bortle        the Bortle class (1 darkest)
     * @param astroStars    the astro conditions rating, 1-5, or null
     * @param clearSky      the served cloud explanation, which is what "clear skies tonight" asks about
     * @param astroSummary  the served astro summary, capped at {@value AskTools#NIGHT_SUMMARY_CAP} characters
     * @param moon          the moon's phase and illumination at the night's midpoint, or null
     * @param auroraStars   the aurora rating, 1-5, or null (never for an asker without aurora access)
     * @param auroraSummary the served aurora summary, capped, or null
     * @param alertLevel    the alert level that drove the aurora scoring, or null
     * @param maxKp         the highest Kp forecast for the night, or null
     * @param driveMinutes  minutes from the asker's home; present only when a drive limit was given
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record NightSpotInfo(long locationId, String name, String region, String astroWindowId,
            String auroraWindowId, String nightStart, String nightEnd, int bortle, Integer astroStars,
            String clearSky, String astroSummary, String moon, Integer auroraStars, String auroraSummary,
            String alertLevel, Double maxKp, Integer driveMinutes) {
    }

    /**
     * The {@code rank_night_spots} result.
     *
     * @param night             the night asked about, ISO date
     * @param when              {@code tonight} or {@code tomorrow night}
     * @param spots             the spots, best first
     * @param note              why the list is empty, or what is missing beside a non-empty one, or null
     * @param auroraAvailable   false when the asker may not see aurora ratings; null otherwise
     * @param auroraNote        the clause to say when {@code auroraAvailable} is false, or null
     * @param auroraState       the aurora alert state for tonight, or {@value AskTools#AURORA_NOT_FORECAST_YET}
     *                          for a later night with no results; null for an asker without aurora access, and
     *                          whenever nothing may be reported (an admin simulation is active)
     * @param withinMilesOfHome the radius {@code nearHome} was resolved to, in miles; null otherwise
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record RankNightSpotsResult(String night, String when, List<NightSpotInfo> spots, String note,
            Boolean auroraAvailable, String auroraNote, String auroraState, Integer withinMilesOfHome) {
    }

    /**
     * One hot topic as {@code get_hot_topics} returns it.
     *
     * @param type    the topic type
     * @param label   the topic label
     * @param detail  the detail, at most {@value AskTools#DETAIL_CAP} characters, or null
     * @param date    the topic's date (ISO)
     * @param regions the regions it names
     * @param safetyNote the topic's served warning, returned whole (never cut), or null; the
     *                   model may mention it
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record TopicInfo(String type, String label, String detail, String date,
            List<String> regions, String safetyNote) {
    }

    /**
     * The {@code get_hot_topics} result.
     *
     * @param topics the topics
     */
    public record HotTopicsResult(List<TopicInfo> topics) {
    }

    /**
     * One almanac entry as {@code get_coming_up} returns it.
     *
     * @param type   the entry type
     * @param title  the entry title
     * @param start  the first date (ISO)
     * @param end    the last date (ISO)
     * @param detail the detail, at most {@value AskTools#DETAIL_CAP} characters, or null
     * @param safetyNote the warning that goes with this entry (a solar eclipse's lens-filter note),
     *                   returned whole, or null; the model may mention it
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ComingUpInfo(String type, String title, String start, String end,
            String detail, String safetyNote) {
    }

    /**
     * The {@code get_coming_up} result.
     *
     * @param entries the entries, soonest first
     */
    public record ComingUpResult(List<ComingUpInfo> entries) {
    }

    /**
     * Arguments of {@code look_up_place}.
     *
     * @param name      the place's name, or part of it; required
     * @param windowIds windows to look in; null or empty means every solar window
     */
    public record LookUpPlaceArgs(String name, List<String> windowIds) {
    }

    /**
     * Why a looked-up place is, or is not, one PhotoCast recommends. The order here is the order the status is
     * decided in ({@link #classify}), so a slot that fails several tests reads as the first it fails. The rating
     * tests come before the region and guard ones: a 2-star place is below the floor whatever its region, and
     * "too few places were rated to recommend one" would wrongly imply it might otherwise be recommended.
     */
    public enum PlaceStatus {
        /** No rating on Claude's scale. */
        UNRATED,
        /** A wood: its rating is about the light under the trees. */
        CANOPY,
        /** Rated below the game-on floor. */
        BELOW_GAME_ON,
        /** Out of line with the places beside it; never suggested. */
        NEIGHBOUR_OUTLIER,
        /** Its region has too few rated places to recommend one. */
        THIN_SAMPLE,
        /** Pick-eligible: the same test {@code rank_spots} applies. */
        PICK
    }

    /**
     * One place at one window as {@code look_up_place} returns it. The rating, verdict, headline and tide are the
     * served figures; {@code status} says whether PhotoCast recommends the place.
     *
     * @param locationId    the location id
     * @param name          the location name
     * @param region        the region name
     * @param windowId      the window id
     * @param day           Today, Tomorrow or the weekday
     * @param event         sunrise or sunset
     * @param rating        the served rating, or null when it is absent or off the 1-5 scale
     * @param verdict       the slot's served verdict, or null
     * @param headline      the served headline, at most {@value AskTools#HEADLINE_CAP} characters; where none is
     *                      served and the row carries no {@code detail.summary}, the slot's cleaned summary at most
     *                      {@value AskTools#SUMMARY_HEADLINE_CAP} (never for an unrated or neighbour-outlier row,
     *                      never the "not forecast" placeholder); or null
     * @param tideState     the served tide state at the event; null for an inland place
     * @param tideAligned   whether the water suits here ({@code tideGood}); null inland
     * @param tideFitPhrase the served tide-fit sentence, or null
     * @param status        a {@link PlaceStatus} name; its words are in the result's {@code reasons}
     * @param matchedAlias  the other name the reader's words matched when the place's own name did not, or null
     * @param detail        the forecast's own reason, only on the rows of the one place the answer is about; null
     *                      otherwise
     * @param nearestTide   the nearest high or low water and its offset from the light (for example
     *                      {@code HW 06:42 · 40m after sunrise}), only on a tide-miss row of the one place the
     *                      answer is about, at most {@value AskTools#NEAREST_TIDE_CAP} characters; of either kind,
     *                      so it never says when the tide would suit; null otherwise
     * @param time          this place's own sunrise or sunset, HH:mm in the UK; omitted when the slot has none
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record PlaceInfo(long locationId, String name, String region, String windowId, String day,
            String event, Integer rating, String verdict, String headline, String tideState,
            Boolean tideAligned, String tideFitPhrase, String status, String matchedAlias,
            PlaceDetail detail, String nearestTide, String time) {

        /**
         * A place row with no time of its own.
         *
         * @param locationId    the location id
         * @param name          the location name
         * @param region        the region name
         * @param windowId      the window id
         * @param day           Today, Tomorrow or the weekday
         * @param event         sunrise or sunset
         * @param rating        the served rating, or null
         * @param verdict       the served verdict, or null
         * @param headline      the served headline, or null
         * @param tideState     the served tide state, or null
         * @param tideAligned   whether the water suits here ({@code tideGood}), or null
         * @param tideFitPhrase the served tide-fit sentence, or null
         * @param status        a {@link PlaceStatus} name
         * @param matchedAlias  the other name the reader's words matched, or null
         * @param detail        the forecast's own reason, or null
         * @param nearestTide   the nearest water phrase, or null
         */
        public PlaceInfo(long locationId, String name, String region, String windowId, String day,
                String event, Integer rating, String verdict, String headline, String tideState,
                Boolean tideAligned, String tideFitPhrase, String status, String matchedAlias,
                PlaceDetail detail, String nearestTide) {
            this(locationId, name, region, windowId, day, event, rating, verdict, headline, tideState,
                    tideAligned, tideFitPhrase, status, matchedAlias, detail, nearestTide, null);
        }

        /**
         * A place row with no nearest-tide phrase.
         *
         * @param locationId    the location id
         * @param name          the location name
         * @param region        the region name
         * @param windowId      the window id
         * @param day           Today, Tomorrow or the weekday
         * @param event         sunrise or sunset
         * @param rating        the served rating, or null
         * @param verdict       the served verdict, or null
         * @param headline      the served headline, or null
         * @param tideState     the served tide state, or null
         * @param tideAligned   whether the water suits here ({@code tideGood}), or null
         * @param tideFitPhrase the served tide-fit sentence, or null
         * @param status        a {@link PlaceStatus} name
         * @param matchedAlias  the other name the reader's words matched, or null
         * @param detail        the forecast's own reason, or null
         */
        public PlaceInfo(long locationId, String name, String region, String windowId, String day,
                String event, Integer rating, String verdict, String headline, String tideState,
                Boolean tideAligned, String tideFitPhrase, String status, String matchedAlias,
                PlaceDetail detail) {
            this(locationId, name, region, windowId, day, event, rating, verdict, headline, tideState,
                    tideAligned, tideFitPhrase, status, matchedAlias, detail, null);
        }

        /**
         * A place row with no detail.
         *
         * @param locationId    the location id
         * @param name          the location name
         * @param region        the region name
         * @param windowId      the window id
         * @param day           Today, Tomorrow or the weekday
         * @param event         sunrise or sunset
         * @param rating        the served rating, or null
         * @param verdict       the served verdict, or null
         * @param headline      the served headline, or null
         * @param tideState     the served tide state, or null
         * @param tideAligned   whether the water suits here ({@code tideGood}), or null
         * @param tideFitPhrase the served tide-fit sentence, or null
         * @param status        a {@link PlaceStatus} name
         * @param matchedAlias  the other name the reader's words matched, or null
         */
        public PlaceInfo(long locationId, String name, String region, String windowId, String day,
                String event, Integer rating, String verdict, String headline, String tideState,
                Boolean tideAligned, String tideFitPhrase, String status, String matchedAlias) {
            this(locationId, name, region, windowId, day, event, rating, verdict, headline, tideState,
                    tideAligned, tideFitPhrase, status, matchedAlias, null);
        }

        /**
         * A place matched by its own name.
         *
         * @param locationId    the location id
         * @param name          the location name
         * @param region        the region name
         * @param windowId      the window id
         * @param day           Today, Tomorrow or the weekday
         * @param event         sunrise or sunset
         * @param rating        the served rating, or null
         * @param verdict       the served verdict, or null
         * @param headline      the served headline, or null
         * @param tideState     the served tide state, or null
         * @param tideAligned   whether the water suits here ({@code tideGood}), or null
         * @param tideFitPhrase the served tide-fit sentence, or null
         * @param status        a {@link PlaceStatus} name
         */
        public PlaceInfo(long locationId, String name, String region, String windowId, String day,
                String event, Integer rating, String verdict, String headline, String tideState,
                Boolean tideAligned, String tideFitPhrase, String status) {
            this(locationId, name, region, windowId, day, event, rating, verdict, headline, tideState,
                    tideAligned, tideFitPhrase, status, null);
        }
    }

    /**
     * The forecast's own reason for a looked-up rating (ask-place-explain plan E1): served evaluation fields only,
     * never raw weather figures.
     *
     * @param summary    the sky prose, quote-safe and at most {@value AskTools#SUMMARY_CAP} characters, or null
     * @param skyRating  the sky's own score before the tide is combined in, or null
     * @param fierySky   the Red Sky potential out of 100, or null
     * @param goldenHour the Golden Hour potential out of 100, or null
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record PlaceDetail(String summary, Integer skyRating, Integer fierySky, Integer goldenHour) {
    }

    /**
     * The {@code look_up_place} result.
     *
     * @param places  the matching places, one entry per (place, window), at most {@value AskTools#MAX_PLACE_ROWS}
     * @param reasons our fixed words for each status present in {@code places} that has any (not BELOW_GAME_ON or
     *                PICK), said once here rather than on every row; null when none
     * @param note    why the list is empty, or what was left out, or null
     * @param area    the named area the name matched, listing its places for each window; null unless a named
     *                area won (an exact place match always beats one)
     * @param closestTo   the reader's own spelling when the result is for the closest name to it (E2); null
     *                    otherwise
     * @param suggestions up to {@value AskTools#MAX_SPELLING_SUGGESTIONS} in-scope place names the reader's
     *                    spelling might mean, when no one name is clearly closest; null otherwise
     * @param laterTides  the first place's tide at each requested later window (not rated), at most
     *                    {@value AskTools#MAX_LATER_TIDE_ROWS}, chronological; null when none
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record LookUpPlaceResult(List<PlaceInfo> places, Map<String, String> reasons, String note,
            AreaInfo area, String closestTo, List<String> suggestions, List<LaterTideInfo> laterTides) {

        /**
         * A result with no later tides.
         *
         * @param places      the places
         * @param reasons     our words for each status present, or null
         * @param note        the note, or null
         * @param area        the named area, or null
         * @param closestTo   the reader's own spelling when this is a correction, or null
         * @param suggestions the names the spelling might mean, or null
         */
        public LookUpPlaceResult(List<PlaceInfo> places, Map<String, String> reasons, String note, AreaInfo area,
                String closestTo, List<String> suggestions) {
            this(places, reasons, note, area, closestTo, suggestions, null);
        }

        /**
         * A result that is not a spelling correction.
         *
         * @param places  the places
         * @param reasons our words for each status present, or null
         * @param note    the note, or null
         * @param area    the named area, or null
         */
        public LookUpPlaceResult(List<PlaceInfo> places, Map<String, String> reasons, String note, AreaInfo area) {
            this(places, reasons, note, area, null, null);
        }

        /**
         * A result with no named area.
         *
         * @param places  the places
         * @param reasons our words for each status present, or null
         * @param note    the note, or null
         */
        public LookUpPlaceResult(List<PlaceInfo> places, Map<String, String> reasons, String note) {
            this(places, reasons, note, null, null, null);
        }

        /**
         * A result with no reasons.
         *
         * @param places the places
         * @param note   the note, or null
         */
        public LookUpPlaceResult(List<PlaceInfo> places, String note) {
            this(places, null, note, null, null, null);
        }
    }

    /**
     * One place's tide at a later window as {@code look_up_place} returns it: the tide only, never a rating.
     *
     * @param windowId      the later window's id
     * @param day           Today, Tomorrow or the weekday
     * @param event         sunrise or sunset
     * @param tideState     the served tide state at the event
     * @param tideAligned   whether the water suits here ({@code tideGood})
     * @param tideFitPhrase the served tide-fit sentence, or null
     * @param nearestTide   the nearest high or low water and its offset from the light, only on a miss, or null
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record LaterTideInfo(String windowId, String day, String event, String tideState, boolean tideAligned,
            String tideFitPhrase, String nearestTide) {
    }

    /**
     * A named area as {@code look_up_place} returns it: how its places rate in each window.
     *
     * @param name    the named area's name
     * @param places  how many of its places are in the question's regions and have a forecast in the windows
     * @param windows the windows, at most {@value AskTools#MAX_AREA_WINDOWS}
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record AreaInfo(String name, int places, List<AreaWindow> windows) {
    }

    /**
     * One window of a named area.
     *
     * @param windowId         the window id
     * @param day              Today, Tomorrow or the weekday
     * @param event            sunrise or sunset
     * @param rated            how many of the named area's places in scope carry a rating (a wood's excluded)
     * @param fourStarOrBetter how many of those are rated {@value AskSnapshot.Spread#GAME_ON_FROM} or more
     * @param places           the best of them, at most {@value AskTools#MAX_AREA_PLACES}
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record AreaWindow(String windowId, String day, String event, int rated, int fourStarOrBetter,
            List<AreaPlace> places) {
    }

    /**
     * One place of a named area at one window.
     *
     * @param locationId the location id
     * @param name       the location name
     * @param rating     the served rating, or null when it is absent or off the 1-5 scale
     * @param status     a {@link PlaceStatus} name; its words are in the result's {@code reasons}
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record AreaPlace(long locationId, String name, Integer rating, String status) {
    }

    /**
     * One entry of a conversation's tool trace.
     *
     * @param tool  the tool name
     * @param error whether the call returned an error result
     * @param chars the characters returned (zero for an error)
     */
    public record ToolCall(String tool, boolean error, int chars) {
    }

    // -- weather warnings (weather-warnings-plan.md section 14, W6) ------------------------------

    /**
     * The Met Office warnings block that rides the first tool result of a typed conversation while a warning
     * covers a place the question is about. Every field is the Met Office's own words or a fixed server phrase.
     *
     * @param source   who the warnings are from, to be named when one is mentioned
     * @param stale    true when the feed may be out of date
     * @param note     the stale instruction, only when {@code stale}
     * @param inForce  the warnings in force, most severe first
     * @param moreWarnings how many further warnings are in force and not listed, or null
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record WarningsInfo(String source, boolean stale, String note, List<WarningInfo> inForce,
            Integer moreWarnings) {
    }

    /**
     * One warning in force, as the Met Office wrote it.
     *
     * @param id          the warning id (the only handle the server accepts for a warning)
     * @param phrase      the level and weather types, "Amber warning of snow"
     * @param updated     true when this is an update to an earlier warning, else omitted
     * @param validFrom   start, UK local time with the day
     * @param validTo     end, UK local time with the day
     * @param headline    the Met Office headline
     * @param whatToExpect the first "what to expect" lines
     * @param places      places in the question's scope the warning covers, at most five
     * @param placeCount  how many such places there are when more than are listed, else omitted
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record WarningInfo(String id, String phrase, Boolean updated, String validFrom, String validTo,
            String headline, List<String> whatToExpect, List<String> places, Integer placeCount) {
    }


    // -- tools ------------------------------------------------------------------------------

    /**
     * {@code list_windows}: every window in the window set, with the served verdict, best rating
     * (the served figure with neighbour outliers left out, so it does not advertise a rating only an
     * outlier holds), the window's rating distribution over the question's scope
     * ({@link AskSnapshot.Spread}) and the forecast's BEST BET / ALSO GOOD pick when it is in scope.
     *
     * @return the windows
     */
    public AskToolResult<ListWindowsResult> listWindows() {
        return listWindowsTool.listWindows();
    }

    /**
     * The lead, the companion and why it is named, as the latest {@code rank_spots} result returned them.
     *
     * @param lead          the lead the answer to a "best" question is built on
     * @param companion     the other place named beside the lead
     * @param companionKind why the companion is named
     */
    public record CompanionPairing(SpotInfo lead, SpotInfo companion, CompanionKind companionKind) {
    }

    /**
     * The pairing of the latest {@code rank_spots} result, read-only. Every {@code rank_spots} call replaces it,
     * and a result with no companion, an early exit (no favourites, an empty pool, a cap refusal) or a failure
     * clears it, so it is only ever the last call's own pairing.
     *
     * @return the pairing, or empty when the last call had no companion (or none was made)
     */
    public Optional<CompanionPairing> lastCompanionPairing() {
        return ctx.lastCompanionPairing();
    }

    /**
     * {@code rank_spots}: pick-eligible slots, best first (rating, then the forecast's own pick,
     * then tide preference met, then name).
     *
     * @param args the optional filters
     * @return the spots, or an error result for a bad argument
     */
    public AskToolResult<RankSpotsResult> rankSpots(RankSpotsArgs args) {
        return rankSpotsTool.rankSpots(args);
    }

    /**
     * {@code look_up_place}: one named place's served rating at each requested window, whether or not PhotoCast
     * would recommend it (look-up plan §4.1). An explanation, never a pick: it adds <em>nothing</em> to the
     * conversation's evidence pairs, so the validator drops any pick made from it, and a place the model wants
     * to recommend must come from {@code rank_spots}. It answers only for places in the question's scope.
     *
     * @param args the place's name and the optional windows
     * @return the places, or an error result for a missing name or an unknown window id
     */
    public AskToolResult<LookUpPlaceResult> lookUpPlace(LookUpPlaceArgs args) {
        return lookUpPlaceTool.lookUpPlace(args);
    }

    /**
     * {@code rank_night_spots}: tonight's or tomorrow night's places by the astro conditions forecast (cloud,
     * visibility, moon, with the location's Bortle class) and, for an asker who may see them, the aurora
     * forecast, best first (ask-night plan §2.2). Every figure is a served one: no score is derived here.
     *
     * <p><b>The conversation is marked {@linkplain #uncacheable() uncacheable} the moment this is called,
     * whichever branch runs</b>, beside {@code personal}: a night answer depends on the asker's role (the
     * aurora figures) and on facts that move under the typed cache's TTL (the aurora alert state, the astro
     * refresh), so it is never stored. The aurora figures and the aurora alert state reach only an asker
     * whose role may see them ({@link AskUserContext#canSeeAurora}); the alert state is read for the night
     * that is {@code currentNightDate()} only, because the state cache holds no date-keyed state.
     *
     * @param args the optional filters
     * @return the spots, or an error result for a bad argument
     */
    public AskToolResult<RankNightSpotsResult> rankNightSpots(RankNightSpotsArgs args) {
        return rankNightSpotsTool.rankNightSpots(args);
    }

    /**
     * {@code get_hot_topics}: the served hot topics, optionally of given types, limited to the
     * question's scope when a topic names regions.
     *
     * @param args the optional filters
     * @return the topics
     */
    public AskToolResult<HotTopicsResult> getHotTopics(HotTopicsArgs args) {
        return hotTopicsTool.getHotTopics(args);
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
        return comingUpTool.getComingUp(args);
    }

    // -- conversation state -----------------------------------------------------------------

    /**
     * What this conversation's tools returned, for the validator.
     *
     * @return the evidence so far
     */
    public AskEvidence evidence() {
        return ctx.evidence();
    }

    /**
     * Whether the asker's own drive times or home were used, which makes the answer personal.
     *
     * @return true once {@code maxDriveMinutes} or {@code nearHome} has been used by a user
     */
    public boolean personal() {
        return ctx.personal();
    }

    /**
     * Whether the conversation called {@code rank_night_spots} (whichever branch ran), which makes the
     * answer unfit for the typed cache: it depends on the asker's role and on facts that move under the
     * cache's TTL.
     *
     * @return true once {@code rank_night_spots} has been called
     */
    public boolean uncacheable() {
        return ctx.uncacheable();
    }

    /**
     * The dates of the nights {@code rank_night_spots} answered about, which version a night answer.
     *
     * @return the dates, earliest first; empty when no night was consulted
     */
    public Set<LocalDate> nightsConsulted() {
        return ctx.nightsConsulted();
    }

    /**
     * Every tool call so far, in order, for the admin dry-run.
     *
     * @return the trace
     */
    public List<ToolCall> trace() {
        return ctx.trace();
    }

    /**
     * The characters of successful output returned so far.
     *
     * @return the running total against {@value #RESULT_CHAR_CAP}
     */
    public int charsUsed() {
        return ctx.charsUsed();
    }

    /**
     * Whether this conversation will show the model a Met Office warning: typed, the feature on, and a warning
     * covering a place the question is about. The engine adds the warning rules to the prompt only when this is
     * true, so a question the warnings do not touch pays nothing for them.
     *
     * @return true when the first successful result will carry warning facts
     */
    public boolean hasWarningFacts() {
        return ctx.hasWarningFacts();
    }

    // -- internals --------------------------------------------------------------------------

    /**
     * How a query matched one place: whether it is exact, and the other name that matched when the place's own
     * name did not.
     *
     * @param exact        whether the query's words equal the name's words or an alias's words
     * @param matchedAlias the alias that matched when the name did not, else null
     */
    public record NameMatch(boolean exact, String matchedAlias) {
    }

    static PlaceStatus classify(AskSnapshot.Region region, AskSnapshot.Slot slot) {
        return PlaceMatching.classify(region, slot);
    }

    static NameMatch matchPlace(String name, List<String> aliases, List<String> wanted) {
        return PlaceMatching.matchPlace(name, aliases, wanted);
    }

    static AskSnapshot.Area matchArea(List<AskSnapshot.Area> areas, List<String> wanted) {
        return PlaceMatching.matchArea(areas, wanted);
    }

    static List<AskSnapshot.Area> matchingAreas(List<AskSnapshot.Area> areas, List<String> wanted) {
        return PlaceMatching.matchingAreas(areas, wanted);
    }

    static List<String> placeWords(String text) {
        return PlaceMatching.placeWords(text);
    }

    static Comparator<AskSnapshot.Candidate> rank(AskUserContext user) {
        return AskPickOrder.rank(user);
    }

    SpotInfo spotInfo(AskSnapshot.Candidate c, Integer minutes) {
        return ctx.spotInfo(c, minutes);
    }

    Integer driveMinutesOf(long locationId) {
        return ctx.driveMinutesOf(locationId);
    }

    static String dayWord(LocalDate date, LocalDate today) {
        return AskToolContext.dayWord(date, today);
    }

    static String cap(String text, int max) {
        return AskToolContext.cap(text, max);
    }
}
