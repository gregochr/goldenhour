package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.SnowStateEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.HotTopicFact;
import com.gregochr.goldenhour.model.SlotSignals;
import com.gregochr.goldenhour.model.TopicType;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.SnowRows.PointDay;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeMap;

/**
 * Detects the three snow-underfoot hot topics (SNOW_FRESH "Snow lying", SNOW_MIST and SNOW_POSSIBLE) from each
 * place's own modelled snowpack ({@code snow_state}, snow-topics-truth-plan §3.3 rule 1; snow-possible-plan).
 *
 * <p>A place has snow lying at an event when its own row for that event is fresh and its modelled snow water is at
 * or above
 * {@code PointSnowpack.LYING_MM}, at any height: a snowy summit viewpoint is "snow underfoot". A missing, stale
 * or null row means unknown, so the place gets no topic (null never fires).
 *
 * <p>Whether the snow can be relied on turns on whether the place already has it: {@link SnowRows#hasSnowNow} (the
 * snow water at the last snow run). A lying place with snow now whose valley mist band is {@code LIKELY} at that
 * sunrise ({@link MistHotTopicStrategy#isLikely}, the same rule as the MIST topic) becomes SNOW_MIST; other places with
 * snow now are SNOW_FRESH; places with none now, or an unknown value, are SNOW_POSSIBLE, misty or not. A place with
 * no slot row is not misty. Humidity no longer decides mist (see
 * {@code docs/engineering/snow-mist-valley-band-plan.md}).
 *
 * <p>SNOW_FRESH and SNOW_POSSIBLE come from SUNRISE and SUNSET rows alike, one topic per (date, event), and only while
 * that event is still ahead ({@link SolarEventFreshness}). SNOW_MIST reads SUNRISE rows only and stays until
 * midnight. Makes no external API calls.
 *
 * <p>The snowfall figure is the 24 hours before the event, so for a day after the UK civil today it is a forecast:
 * SNOW_FRESH and SNOW_MIST then word it as more to come, never as snow that has fallen.
 */
@Component
public class SnowFreshHotTopicStrategy implements HotTopicStrategy {

    private static final String FRESH_DESCRIPTION =
            "Snow transforms familiar landscapes. Cold air means it holds — white ground is a"
                    + " rare opportunity.";

    private static final String MIST_DESCRIPTION =
            "Snow combined with mist creates ethereal conditions. Trees and landmarks"
                    + " emerge from fog against a white landscape — among the most dramatic"
                    + " photography conditions possible.";

    private static final String FROST_DESCRIPTION =
            "A clear, calm, freezing night over lying snow: hoar frost feathers every twig and blade,"
                    + " and mist pools on the valley floor. Where the mist thickens it freezes on contact"
                    + " as rime. It's densest before dawn and goes as the sun warms the ground, so first"
                    + " light is the window.";

    private static final String POSSIBLE_DESCRIPTION =
            "Snow still to fall often changes in the forecast, so check again nearer the time.";

    private static final String FRESH_DETAIL_FELL = "Snow on the ground, with fresh snow on top";

    private static final String FRESH_DETAIL_LYING = "Snow on the ground";

    private static final String POSSIBLE_DETAIL = "Snow in the forecast, which may still change";

    private static final String FRESH_DETAIL_MORE = "Snow on the ground, with more in the forecast";

    private static final String MIST_DETAIL_FELL = "Fresh snow overnight with mist — exceptional conditions";

    private static final String MIST_DETAIL_LYING = "Snow lying with mist — exceptional conditions";

    private static final String FROST_DETAIL = "Freezing mist and frost over lying snow";

    private static final String FRESH_LABEL = "Snow lying";

    private static final String POSSIBLE_LABEL = "Snow possible";

    private static final String MIST_LABEL = "Fresh snow with mist";

    private static final String FROST_LABEL = "Snow, mist & frost";

    /** Topic priority for snow on the ground — act-on-it, sorts above the calendar heads-ups. */
    private static final int PRIORITY_FRESH = 2;

    /** Topic priority for snow that has yet to fall: just below snow already on the ground. */
    private static final int PRIORITY_POSSIBLE = 3;

    /** Topic priority when mist co-occurs — the standout condition, ranks above plain fresh snow. */
    private static final int PRIORITY_MIST = 1;

    /** Snow that fell in the last 24 h counts as "fresh" from this many centimetres. */
    static final double FRESH_FELL_CM = 1.0;

    /** The italic cue for plain fresh snow. */
    private static final String FRESH_NOTE = "clean at first light, before wind and footprints";

    /** The italic cue for plain fresh snow at sunset. */
    private static final String SUNSET_NOTE = "low sun rakes across the snow, then blue hour cools it";

    /** The italic cue when the mist sits over sub-zero snow (frost likely). */
    static final String FROST_NOTE = "densest before dawn — frost on every branch";

    /** The italic cue when mist sits over snow but the air is not (provably) sub-zero. */
    private static final String MIST_NOTE = "mist over lying snow — soft, flat light";

    private final SlotSignalReader slotSignalReader;
    private final LocationRepository locationRepository;
    private final SnowStateReader snowStateReader;
    private final SolarEventFreshness freshness;
    private final Clock clock;

    /** One place with snow lying at one solar event; {@code mist} is its LIKELY-band slot row, or null. */
    private record Lying(LocationEntity place, SnowStateEntity row, SlotSignals mist) {
    }

    /** One event's places by day: SNOW_MIST, SNOW_FRESH and SNOW_POSSIBLE. */
    private record Split(Map<LocalDate, List<Lying>> misty, Map<LocalDate, List<Lying>> lying,
            Map<LocalDate, List<Lying>> possible) {
    }

    /**
     * Constructs a {@code SnowFreshHotTopicStrategy}.
     *
     * @param slotSignalReader   the unified slot read model (valley mist band and temperature readings)
     * @param locationRepository the enabled location roster
     * @param snowStateReader    the fresh {@code snow_state} rows
     * @param freshness          shared filter dropping SNOW_FRESH events already past
     * @param clock              clock resolving "today" on the UK civil calendar
     */
    public SnowFreshHotTopicStrategy(SlotSignalReader slotSignalReader, LocationRepository locationRepository,
            SnowStateReader snowStateReader, SolarEventFreshness freshness, Clock clock) {
        this.slotSignalReader = slotSignalReader;
        this.locationRepository = locationRepository;
        this.snowStateReader = snowStateReader;
        this.freshness = freshness;
        this.clock = clock;
    }

    /**
     * Returns true when the row is a sunrise whose valley mist band is {@code LIKELY}, through
     * {@link MistHotTopicStrategy#isLikely} so SNOW_MIST and the MIST topic share one rule. SNOW_MIST
     * is a first-light topic, so a sunset row never counts; FOGBOUND, POSSIBLE, NONE and an absent
     * band (an unflagged site, a scored-null row) are not misty. Humidity is not consulted.
     *
     * @param signals the slot's composite
     * @return true if the mist signal is present
     */
    static boolean isMisty(SlotSignals signals) {
        return signals.eventType() == TargetType.SUNRISE && MistHotTopicStrategy.isLikely(signals);
    }

    /**
     * {@inheritDoc}
     *
     * <p>Builds from each place's own snow rows and emits one topic per day and event, each carrying that event's
     * regions and the exact places with snow lying in {@code locationNames}, so the map rings only them.
     * At sunrise, the lying places with snow now whose valley mist band is {@code LIKELY} yield a SNOW_MIST topic
     * (higher priority, mist-aware label and description), which has no dawn cut-off: today's stays until midnight.
     * The remaining places lying at sunrise, and separately the places lying at sunset (misty at sunrise or not), are
     * SNOW_FRESH when they have snow now and SNOW_POSSIBLE when not, kept only while that place's event is still
     * ahead. Order: SNOW_MIST topics, then sunrise and sunset SNOW_FRESH, then sunrise and sunset SNOW_POSSIBLE.
     * Returns empty when no topic is left.
     */
    @Override
    public List<HotTopic> detect(LocalDate fromDate, LocalDate toDate) {
        return detect(fromDate, toDate, HotTopicInputs.ofSnow(
                () -> slotSignalReader.read(fromDate, toDate),
                locationRepository::findAllByEnabledTrueOrderByNameAsc,
                () -> snowStateReader.freshRows(fromDate, toDate)));
    }

    @Override
    public List<HotTopic> detect(LocalDate fromDate, LocalDate toDate, HotTopicInputs inputs) {
        Map<String, LocationEntity> placesByKey = new HashMap<>();
        for (LocationEntity place : inputs.enabledLocations()) {
            String key = SnowRows.keyOf(place);
            if (key != null) {
                placesByKey.put(key, place);
            }
        }
        List<Map.Entry<PointDay, SnowStateEntity>> sunriseRows =
                lyingRows(inputs, placesByKey, TargetType.SUNRISE, fromDate, toDate);
        List<Map.Entry<PointDay, SnowStateEntity>> sunsetRows =
                lyingRows(inputs, placesByKey, TargetType.SUNSET, fromDate, toDate);

        Split sunrise = splitByDate(sunriseRows, placesByKey, TargetType.SUNRISE, mistySignals(inputs, sunriseRows));
        Split sunset = splitByDate(sunsetRows, placesByKey, TargetType.SUNSET, Map.of());

        List<HotTopic> topics = new ArrayList<>();
        sunrise.misty().forEach((date, rows) -> topics.add(buildMistTopic(date, rows)));
        sunrise.lying().forEach((date, rows) -> topics.add(buildFreshTopic(date, rows, TargetType.SUNRISE)));
        sunset.lying().forEach((date, rows) -> topics.add(buildFreshTopic(date, rows, TargetType.SUNSET)));
        sunrise.possible().forEach((date, rows) -> topics.add(buildPossibleTopic(date, rows, TargetType.SUNRISE)));
        sunset.possible().forEach((date, rows) -> topics.add(buildPossibleTopic(date, rows, TargetType.SUNSET)));
        return topics;
    }

    /** The LIKELY-band sunrise slot rows by place and day; the signals stay unread when no sunrise snow lies. */
    private static Map<PointDay, SlotSignals> mistySignals(HotTopicInputs inputs,
            List<Map.Entry<PointDay, SnowStateEntity>> sunriseRows) {
        Map<PointDay, SlotSignals> misty = new HashMap<>();
        if (sunriseRows.isEmpty()) {
            return misty;
        }
        for (SlotSignals s : inputs.slotSignals()) {
            String key = SnowRows.keyOf(s.location());
            if (key != null && isMisty(s)) {
                misty.putIfAbsent(new PointDay(key, s.date()), s);
            }
        }
        return misty;
    }

    /**
     * Sorts one event's lying rows into misty, lying-now and only-forecast places by day. A misty sunrise with snow
     * now is SNOW_MIST only and is kept even once that sunrise has passed; without snow now the badge is not given
     * (the MIST or FROST_MIST topic already covers its mist). Everything else is kept while its event is ahead.
     */
    private Split splitByDate(List<Map.Entry<PointDay, SnowStateEntity>> rows,
            Map<String, LocationEntity> placesByKey, TargetType event, Map<PointDay, SlotSignals> mistySignals) {
        Split split = new Split(new TreeMap<>(), new TreeMap<>(), new TreeMap<>());
        for (Map.Entry<PointDay, SnowStateEntity> e : rows) {
            LocationEntity place = placesByKey.get(e.getKey().pointKey());
            LocalDate date = e.getKey().date();
            boolean snowNow = SnowRows.hasSnowNow(e.getValue());
            SlotSignals mist = snowNow ? mistySignals.get(e.getKey()) : null;
            if (mist != null) {
                split.misty().computeIfAbsent(date, d -> new ArrayList<>()).add(new Lying(place, e.getValue(), mist));
            } else if (freshness.isAhead(place, date, event)) {
                (snowNow ? split.lying() : split.possible())
                        .computeIfAbsent(date, d -> new ArrayList<>()).add(new Lying(place, e.getValue(), null));
            }
        }
        return split;
    }

    /** One event's lying rows for enabled places within the range, ordered by date then place name. */
    private static List<Map.Entry<PointDay, SnowStateEntity>> lyingRows(HotTopicInputs inputs,
            Map<String, LocationEntity> placesByKey, TargetType event, LocalDate fromDate, LocalDate toDate) {
        return SnowRows.byPointDay(inputs.snowRows(), event)
                .entrySet().stream()
                .filter(e -> placesByKey.containsKey(e.getKey().pointKey()))
                .filter(e -> !e.getKey().date().isBefore(fromDate) && !e.getKey().date().isAfter(toDate))
                .filter(e -> SnowRows.isLying(e.getValue()))
                .sorted(Comparator.comparing((Map.Entry<PointDay, SnowStateEntity> e) -> e.getKey().date())
                        .thenComparing(e -> Objects.toString(placesByKey.get(e.getKey().pointKey()).getName(), "")))
                .toList();
    }

    /** Whether the date is after the UK civil today, so its 24 h snowfall figure has still to fall. */
    private boolean isLaterDay(LocalDate date) {
        return date.isAfter(ForecastHorizon.today(clock));
    }

    /** A day's snow-on-the-ground topic for one event: the exact places, with the snow fact line. */
    private HotTopic buildFreshTopic(LocalDate date, List<Lying> rows, TargetType event) {
        double freshCm = maxFreshCm(rows);
        boolean later = isLaterDay(date);
        String detail = FRESH_DETAIL_LYING;
        if (freshCm >= FRESH_FELL_CM) {
            detail = later ? FRESH_DETAIL_MORE : FRESH_DETAIL_FELL;
        }
        return new HotTopic(TopicType.SNOW_FRESH.name(), FRESH_LABEL, detail,
                date, PRIORITY_FRESH, null, regionsOf(rows), FRESH_DESCRIPTION, null)
                .withLocations(namesOf(rows))
                .withScience(List.of(groundFact(freshCm, later)), event == TargetType.SUNSET ? SUNSET_NOTE : FRESH_NOTE)
                .withEvent(event.name(), null);
    }

    /** A day's snow-in-the-forecast topic for one event, for places with no snow on the ground that is known of. */
    private HotTopic buildPossibleTopic(LocalDate date, List<Lying> rows, TargetType event) {
        return new HotTopic(TopicType.SNOW_POSSIBLE.name(), POSSIBLE_LABEL, POSSIBLE_DETAIL,
                date, PRIORITY_POSSIBLE, null, regionsOf(rows), POSSIBLE_DESCRIPTION, null)
                .withLocations(namesOf(rows))
                .withScience(List.of(forecastFact(maxFreshCm(rows))), null)
                .withEvent(event.name(), null);
    }

    /**
     * A day's mist topic from that day's lying places whose valley mist band is LIKELY. When the representative
     * place's slot temperature is provably sub-zero the topic becomes the "Snow, mist &amp; frost" case: a clear,
     * calm, near-saturated night over snow, so hoar frost is near certain and mist likely; the fact line leads with
     * the sub-zero air. Otherwise it stays a plain "fresh snow with mist" pill. The representative is the place
     * with the most modelled snow, so its temperature is a coherent single-location reading.
     */
    private HotTopic buildMistTopic(LocalDate date, List<Lying> rows) {
        Lying rep = rows.stream()
                .max(Comparator.comparingDouble(l -> l.row().getSnowWaterMm()))
                .orElseThrow();
        Double temperature = rep.mist().readings().temperatureCelsius();
        boolean frost = temperature != null && temperature < 0;
        double freshCm = maxFreshCm(rows);
        boolean later = isLaterDay(date);

        List<HotTopicFact> facts = new ArrayList<>();
        facts.add(mistSnowFact(freshCm, later));
        if (frost) {
            facts.add(FrostAir.fact(temperature));
        }
        facts.add(new HotTopicFact("mist", "mist likely", null, false, true));

        String label = frost ? FROST_LABEL : MIST_LABEL;
        boolean fallen = !later && freshCm >= FRESH_FELL_CM;
        String detail = frost ? FROST_DETAIL : (fallen ? MIST_DETAIL_FELL : MIST_DETAIL_LYING);
        // The (i) "science" tooltip explains the frost only when the air is provably sub-zero;
        // otherwise it keeps the general snow-mist copy (no over-claiming what forms).
        String description = frost ? FROST_DESCRIPTION : MIST_DESCRIPTION;
        return new HotTopic(TopicType.SNOW_MIST.name(), label, detail, date, PRIORITY_MIST, null,
                regionsOf(rows), description, null)
                .withLocations(namesOf(rows))
                .withScience(facts, frost ? FROST_NOTE : MIST_NOTE);
    }

    /** SNOW_MIST: the snowfall figure from a centimetre, else {@code lying}. */
    private static HotTopicFact mistSnowFact(double freshCm, boolean later) {
        return snowFact(freshCm >= FRESH_FELL_CM ? fallenOrForecast(freshCm, later) : "lying");
    }

    /** SNOW_FRESH: as SNOW_MIST, but {@code on the ground} below a centimetre (the label already says lying). */
    private static HotTopicFact groundFact(double freshCm, boolean later) {
        return snowFact(freshCm >= FRESH_FELL_CM ? fallenOrForecast(freshCm, later) : "on the ground");
    }

    /** {@code fresh ~N cm} for today; {@code ~N cm more forecast} for a later day. */
    private static String fallenOrForecast(double freshCm, boolean later) {
        long cm = Math.round(freshCm);
        return later ? "~" + cm + " cm more forecast" : "fresh ~" + cm + " cm";
    }

    /** SNOW_POSSIBLE: {@code ~N cm forecast} from a centimetre, else {@code forecast}. */
    private static HotTopicFact forecastFact(double freshCm) {
        return snowFact(freshCm >= FRESH_FELL_CM ? "~" + Math.round(freshCm) + " cm forecast" : "forecast");
    }

    private static HotTopicFact snowFact(String value) {
        return new HotTopicFact(null, value, null, true, false);
    }

    /** The most snow that fell in the last 24 h at any of the day's places (rows without it count as 0). */
    private static double maxFreshCm(List<Lying> rows) {
        return rows.stream()
                .map(l -> l.row().getSnowfall24hCm())
                .filter(Objects::nonNull)
                .mapToDouble(Double::doubleValue)
                .max().orElse(0.0);
    }

    private static List<String> regionsOf(List<Lying> rows) {
        Set<String> regions = new LinkedHashSet<>();
        for (Lying l : rows) {
            if (l.place().getRegion() != null && l.place().getRegion().getName() != null) {
                regions.add(l.place().getRegion().getName());
            }
        }
        return new ArrayList<>(regions);
    }

    private static List<String> namesOf(List<Lying> rows) {
        Set<String> names = new LinkedHashSet<>();
        rows.stream()
                .map(l -> l.place().getName())
                .filter(Objects::nonNull)
                .forEach(names::add);
        return new ArrayList<>(names);
    }
}
