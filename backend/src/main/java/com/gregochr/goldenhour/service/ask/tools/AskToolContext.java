package com.gregochr.goldenhour.service.ask.tools;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.ask.AskEvidence;
import com.gregochr.goldenhour.service.ask.AskLocationNames;
import com.gregochr.goldenhour.service.ask.AskScope;
import com.gregochr.goldenhour.service.ask.AskClock;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskToolResult;
import com.gregochr.goldenhour.service.ask.AskTools.CompanionPairing;
import com.gregochr.goldenhour.service.ask.AskTools.SpotInfo;
import com.gregochr.goldenhour.service.ask.AskTools.ToolCall;
import com.gregochr.goldenhour.service.ask.AskTools.WarningsInfo;
import com.gregochr.goldenhour.service.ask.AskUserContext;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler;
import com.gregochr.goldenhour.util.DayLabels;
import com.gregochr.goldenhour.util.GeoUtils;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.IntFunction;
import java.util.stream.Collectors;

import static com.gregochr.goldenhour.service.ask.AskTools.HEADLINE_CAP;
import static com.gregochr.goldenhour.service.ask.AskTools.KNOWN_AREAS_CAP;
import static com.gregochr.goldenhour.service.ask.AskTools.RESULT_CHAR_CAP;
import static com.gregochr.goldenhour.service.ask.AskTools.SHORT_SUMMARY_HEADLINE_CAP;
import static com.gregochr.goldenhour.service.ask.AskTools.SUMMARY_HEADLINE_CAP;
import static com.gregochr.goldenhour.service.ask.tools.AskPickOrder.pickKind;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.matchArea;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.placeWords;

/**
 * What one conversation's tools share: the dependencies, every accumulator and flag, and the one
 * {@code finish}, {@code fail} and {@code withWarnings} that serialise a result, apply the character cap,
 * prepend the warnings to the first result of any tool and record the call. {@link AskTools} builds one
 * and hands it to each tool class.
 *
 * <p>Not thread-safe; a conversation is single-threaded.
 */
public final class AskToolContext {

    /** The summary-headline caps a result is tried at, longest first; 0 leaves the summaries out. */
    private static final int[] FALLBACK_CAPS = {SUMMARY_HEADLINE_CAP, SHORT_SUMMARY_HEADLINE_CAP, 0};

    private static final String LIMIT_REACHED =
            "Tool output limit reached for this conversation. Answer now with what you have.";

    final AskSnapshot snapshot;
    final AskUserContext user;
    final AskScope scope;
    private final DriveTimeResolver driveTimes;
    private final ObjectMapper mapper;
    final AskLocationNames places;
    final List<String> windowBound;

    final Set<AskEvidence.Pair> pairs = new LinkedHashSet<>();
    final Set<AskEvidence.EventFact> events = new LinkedHashSet<>();
    final Set<String> listedWindows = new LinkedHashSet<>();
    private final List<ToolCall> trace = new ArrayList<>();
    final Set<LocalDate> nightsConsulted = new TreeSet<>();
    private final Set<String> warningsShown = new LinkedHashSet<>();
    private WarningsInfo warningFacts;
    private boolean warningFactsBuilt;
    /** The lead, companion and kind of the latest {@code rank_spots} result; null when it had no companion. */
    CompanionPairing lastCompanion;
    private boolean warningsDelivered;
    private int charsUsed;
    boolean personal;
    boolean uncacheable;
    private Map<Long, Integer> driveMinutes;

    /**
     * Creates the context of one conversation's tools.
     *
     * @param snapshot    the served snapshot every tool reads
     * @param user        who is asking
     * @param scope       the regions the question is about
     * @param driveTimes  the source of the asker's own drive times
     * @param mapper      serialises results for the model
     * @param places      the enabled locations' coordinates, read lazily
     * @param windowBound the window ids {@code rank_spots} is confined to, or null for every window
     */
    public AskToolContext(AskSnapshot snapshot, AskUserContext user, AskScope scope,
            DriveTimeResolver driveTimes, ObjectMapper mapper, AskLocationNames places,
            List<String> windowBound) {
        this.windowBound = windowBound == null ? null : List.copyOf(windowBound);
        this.snapshot = snapshot;
        this.user = user;
        this.scope = Objects.requireNonNull(scope, "scope");
        this.driveTimes = driveTimes;
        this.mapper = mapper;
        this.places = places;
    }

    /**
     * What this conversation's tools returned, for the validator.
     *
     * @return the evidence so far
     */
    public AskEvidence evidence() {
        return new AskEvidence(pairs, events, trace.size(), AskEvidence.ThreadFact.NONE, listedWindows,
                warningsShown);
    }

    /**
     * Whether the asker's own drive times or home were used.
     *
     * @return true once a personal filter has been used by a user
     */
    public boolean personal() {
        return personal;
    }

    /**
     * Whether a result that must never reach the typed cache has been returned.
     *
     * @return true once such a result has been returned
     */
    public boolean uncacheable() {
        return uncacheable;
    }

    /**
     * The dates of the nights {@code rank_night_spots} answered about.
     *
     * @return the dates, earliest first
     */
    public Set<LocalDate> nightsConsulted() {
        return Collections.unmodifiableSet(new TreeSet<>(nightsConsulted));
    }

    /**
     * Every tool call so far, in order.
     *
     * @return the trace
     */
    public List<ToolCall> trace() {
        return List.copyOf(trace);
    }

    /**
     * The characters of successful output returned so far.
     *
     * @return the running total
     */
    public int charsUsed() {
        return charsUsed;
    }

    /**
     * The pairing of the latest {@code rank_spots} result.
     *
     * @return the pairing, or empty when the last call had no companion
     */
    public Optional<CompanionPairing> lastCompanionPairing() {
        return Optional.ofNullable(lastCompanion);
    }

    /**
     * Whether the first successful result will carry Met Office warning facts.
     *
     * @return true when it will
     */
    public boolean hasWarningFacts() {
        return warningFacts() != null;
    }

    /**
     * The Met Office warnings this conversation may show the model, built once: typed conversations only (a
     * user-less Ready conversation is shared with every reader and never sees one), only while the feature is on,
     * and only warnings covering a place the question is about, most severe first (the served order).
     */
    private WarningsInfo warningFacts() {
        if (warningFactsBuilt) {
            return warningFacts;
        }
        warningFactsBuilt = true;
        warningFacts = WarningFactsBuilder.build(this);
        return warningFacts;
    }

    /** Joins two optional notes with a space; null when both are null. */
    static String joinNotes(String first, String second) {
        if (first == null) {
            return second;
        }
        return second == null ? first : first + " " + second;
    }

    /**
     * One slot as {@code rank_spots} renders it: the one vocabulary the model reads, whether the slot
     * came from a tool result or from a thread's earlier pick.
     *
     * @param c       the slot
     * @param minutes the asker's drive minutes to it, or null
     * @return the rendered spot
     */
    public SpotInfo spotInfo(AskSnapshot.Candidate c, Integer minutes) {
        return spotInfo(c, minutes, false, SUMMARY_HEADLINE_CAP);
    }

    /**
     * One slot as {@code rank_spots} renders it, optionally with the reader's favourite marks. The marks ride only
     * a result that shows favourites ({@code favourites: true}, or the favourite tie-break changed the list), so
     * an unchanged order keeps the shared, single-answer result byte for byte.
     *
     * @param c       the slot
     * @param minutes the asker's drive minutes to it, or null
     * @param marks   true to carry {@code favourite} and {@code favouriteArea}
     * @param summaryCap the longest summary standing in for a missing headline; 0 for none
     * @return the rendered spot
     */
    SpotInfo spotInfo(AskSnapshot.Candidate c, Integer minutes, boolean marks, int summaryCap) {
        AskSnapshot.Slot s = c.slot();
        Optional<BriefingWindow.PickKind> kind = pickKind(c);
        return new SpotInfo(s.locationId(), s.name(), c.region().name(), c.window().id(),
                s.rating(), s.verdict() == null ? null : s.verdict().name(), s.tideState(),
                s.coastal() ? s.tideGood() : null, s.tideFitPhrase(),
                spotHeadline(s, s.neighbourOutlier() ? 0 : summaryCap), kind.map(Enum::name).orElse(null), minutes,
                user.hasUser() ? s.fierySky() : null, user.hasUser() ? s.goldenHour() : null,
                marks && user.isFavourite(s.locationId()) ? Boolean.TRUE : null,
                marks ? user.favouriteAreaOf(s.locationId()) : null,
                AskClock.londonHHmm(s.solarEventTime()));
    }

    /**
     * The {@code headline} a spot is returned with: the served one, else the summary where the caller allows it to
     * stand in (model-registry plan Phase 5: sky ratings no longer carry a headline).
     *
     * @param s          the slot
     * @param summaryCap the longest summary that may stand in; 0 when none may (the row is unrated, a neighbour
     *                   outlier, or already carries the summary, or the result would not fit with one)
     * @return the headline, or null
     */
    static String spotHeadline(AskSnapshot.Slot s, int summaryCap) {
        if (s.headline() != null && !s.headline().isBlank()) {
            return cap(s.headline(), HEADLINE_CAP);
        }
        return summaryCap > 0 ? quoteSafeSummary(s.summary(), summaryCap) : null;
    }

    /**
     * The served summary as a tool result carries it: quotes become apostrophes and backslashes go, so JSON
     * escaping cannot grow the text past its cap.
     *
     * @param summary the served summary, or null
     * @param max     the most characters to keep
     * @return the cleaned text, or null when there is none, it is blank, or it is the "not forecast" placeholder
     *         (which names Claude)
     */
    static String quoteSafeSummary(String summary, int max) {
        if (summary == null || ForecastResultHandler.SKY_NOT_FORECAST_SUMMARY.equals(summary)) {
            return null;
        }
        String cleaned = cap(summary.replace('"', '\'').replace("\\", ""), max);
        return cleaned.isBlank() ? null : cleaned;
    }

    /** {@code Today}, {@code Tomorrow} or the weekday: the shared relative day, capitalised for a tool result. */
    String dayWord(LocalDate date) {
        return dayWord(date, snapshot.today());
    }

    /**
     * The same day word for any date: {@code Today}, {@code Tomorrow} or the weekday.
     *
     * @param date  the date
     * @param today the day {@code Today} is
     * @return the capitalised day word
     */
    public static String dayWord(LocalDate date, LocalDate today) {
        String relative = DayLabels.relative(date, today);
        return Character.toUpperCase(relative.charAt(0)) + relative.substring(1);
    }

    Map<Long, Integer> driveMinutesByLocation() {
        if (driveMinutes == null) {
            driveMinutes = driveTimes.getAllMinutes(user.userId());
        }
        return driveMinutes;
    }

    /**
     * The asker's drive minutes to a location, for a thread's pick line. Unlike {@code rank_spots} this
     * is read without a drive limit, but only for a user who has drive times, and it does not make the
     * answer personal (a follow-up is never cached or shared).
     *
     * @param locationId the location id
     * @return the minutes, or null when the asker has none for it
     */
    public Integer driveMinutesOf(long locationId) {
        if (!user.hasUser() || !user.hasDriveTimes()) {
            return null;
        }
        return driveMinutesByLocation().get(locationId);
    }

    /**
     * The ids of the enabled locations within the asker's saved radius of home, in straight-line miles:
     * {@code GeoUtils.distanceMiles}, the measure the retired Close-to-home panel applied to that
     * radius (not the drive time the Map's reach lens uses). A location the lookup does not hold is
     * not near.
     */
    Set<Long> locationsNearHome() {
        AskUserContext.Home home = user.home();
        Set<Long> near = new HashSet<>();
        places.byId().forEach((id, place) -> {
            if (GeoUtils.distanceMiles(home.latitude(), home.longitude(), place.lat(), place.lon())
                    <= home.radiusMiles()) {
                near.add(id);
            }
        });
        return near;
    }

    static boolean withinDrive(Map<Long, Integer> minutes, AskSnapshot.Candidate c,
            int max) {
        Integer m = minutes.get(c.slot().locationId());
        return m != null && m <= max;
    }

    String canonicalRegion(String name) {
        if (name == null) {
            return null;
        }
        String wanted = name.strip().toLowerCase(Locale.ROOT);
        return regionUniverse().stream()
                .filter(n -> n.toLowerCase(Locale.ROOT).equals(wanted))
                .findFirst()
                .orElse(null);
    }

    /** Every region name a region argument may name: the windows' regions and the night spots' regions. */
    private TreeSet<String> regionUniverse() {
        TreeSet<String> names = new TreeSet<>();
        snapshot.windows().forEach(w -> w.regions().forEach(r -> names.add(r.name())));
        // The night spots' regions count too: a question about a region that has night forecasts and no
        // solar window in the set must still be able to name it.
        snapshot.nights().nights().forEach(n -> n.spots().forEach(s -> names.add(s.regionName())));
        return names;
    }

    /**
     * What a region name that is no region says. In a typed conversation a name that is a named area is told to
     * be passed as {@code areaName}; otherwise the regions this question may name are listed, so the model can
     * correct itself ({@code areaName} is mentioned only where it exists).
     */
    String unknownRegionMessage(String name) {
        if (user.hasUser() && matchArea(snapshot.areas(), placeWords(name)) != null) {
            return "'" + cap(name, 40) + "' is a named area: pass it as areaName.";
        }
        String known = regionUniverse().stream().filter(scope::contains).collect(Collectors.joining(", "));
        return "Unknown region '" + cap(name, 40) + "'. Known: "
                + cap(known.isEmpty() ? "none" : known, KNOWN_AREAS_CAP) + ".";
    }

    /** The failure for an {@code areaName} no named area matches: the names that do. */
    String unknownAreaMessage(String areaName) {
        String known = snapshot.areas().isEmpty() ? "none"
                : String.join(", ", snapshot.areas().stream().map(AskSnapshot.Area::name).toList());
        return "Unknown named area '" + cap(areaName.strip(), 40) + "'. Known: " + cap(known, KNOWN_AREAS_CAP) + ".";
    }

    <T> AskToolResult<T> fail(String tool, String message) {
        trace.add(new ToolCall(tool, true, 0));
        return AskToolResult.error(message);
    }

    /**
     * Serialises a payload, applies the conversation's character cap, and on success records the
     * call and runs {@code accepted}. A result the cap refuses records nothing as returned.
     */
    <T> AskToolResult<T> finish(String tool, T payload, Runnable accepted) {
        return finishFitting(tool, summaryCap -> payload, accepted);
    }

    /**
     * As {@link #finish}, for a payload whose summary headlines can be shortened: it is built at each of
     * {@link #FALLBACK_CAPS} in turn and the first that fits what is left of the conversation's cap is returned, so
     * a summary standing in for a headline is never why a result is refused. Served headlines are never shortened.
     * {@code accepted} runs once, for the payload returned.
     *
     * @param payloadAt the payload with summary headlines at most this long (0: none)
     */
    <T> AskToolResult<T> finishFitting(String tool, IntFunction<T> payloadAt, Runnable accepted) {
        // The warnings ride the FIRST result the model gets, whichever tool it is, so a question about one place
        // (which may never call list_windows) still sees them. A result the cap refuses delivers nothing.
        WarningsInfo warnings = warningsDelivered ? null : warningFacts();
        for (int summaryCap : FALLBACK_CAPS) {
            T payload = payloadAt.apply(summaryCap);
            String json;
            try {
                json = mapper.writeValueAsString(payload);
            } catch (JsonProcessingException e) {
                return fail(tool, "The result could not be produced.");
            }
            String withWarnings = warnings == null ? null : withWarnings(json, warnings);
            String sent = withWarnings == null ? json : withWarnings;
            if (charsUsed + sent.length() <= RESULT_CHAR_CAP) {
                return deliver(tool, payload, sent, withWarnings == null ? null : warnings, accepted);
            }
        }
        return fail(tool, LIMIT_REACHED);
    }

    /** Records a result that fits, with the warnings it carries (null for none). */
    private <T> AskToolResult<T> deliver(String tool, T payload, String json, WarningsInfo warnings,
            Runnable accepted) {
        charsUsed += json.length();
        trace.add(new ToolCall(tool, false, json.length()));
        accepted.run();
        if (warnings != null) {
            warningsDelivered = true;
            warnings.inForce().forEach(w -> warningsShown.add(w.id()));
            // Warning facts are read per request and never frozen into a shared answer.
            uncacheable = true;
        }
        return new AskToolResult<>(false, json, payload);
    }

    /** The payload's JSON with the warnings block first (the payload's own fields keep their order), or null. */
    private String withWarnings(String json, WarningsInfo warnings) {
        try {
            ObjectNode combined = mapper.createObjectNode();
            combined.set("warnings", mapper.valueToTree(warnings));
            combined.setAll((ObjectNode) mapper.readTree(json));
            return mapper.writeValueAsString(combined);
        } catch (JsonProcessingException e) {
            // Unreachable for a payload this class has just serialised; sent without them, never failed.
            return null;
        }
    }

    static int clamp(Integer requested, int fallback, int max) {
        int value = requested == null ? fallback : requested;
        return Math.clamp(value, 1, max);
    }

    static String iso(LocalDate date) {
        return date == null ? null : date.toString();
    }

    /**
     * Cuts text to at most {@code max} characters, marking the cut with an ellipsis.
     *
     * @param text the text, or null
     * @param max  the most characters to keep
     * @return the text, cut if need be
     */
    public static String cap(String text, int max) {
        if (text == null || text.length() <= max) {
            return text;
        }
        int end = max - 1;
        // Never split a surrogate pair: a lone half is invalid text.
        if (Character.isHighSurrogate(text.charAt(end - 1))) {
            end--;
        }
        return text.substring(0, end).stripTrailing() + "…";
    }
}
