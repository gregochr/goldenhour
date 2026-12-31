package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.ExpandedHotTopicDetail;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.HotTopicFact;
import com.gregochr.goldenhour.model.TopicType;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.format.TextStyle;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * In-memory simulation state for Hot Topics.
 *
 * <p>When enabled, {@link HotTopicAggregator} returns simulated topics instead
 * of running real detectors. State is volatile — resets on server restart.
 * This is admin tooling only, not user-facing state.
 */
@Service
public class HotTopicSimulationService {

    private volatile boolean enabled = false;
    private final Set<String> activeTypes = ConcurrentHashMap.newKeySet();
    private final ServedBriefingEpoch servedEpoch;

    /**
     * Constructs the service.
     *
     * @param servedEpoch bumped on every toggle, so the memoised served briefing is rebuilt
     */
    @Autowired
    public HotTopicSimulationService(ServedBriefingEpoch servedEpoch) {
        this.servedEpoch = servedEpoch;
    }

    /** Constructs the service with a private epoch (nothing memoised observes it); for tests. */
    public HotTopicSimulationService() {
        this(new ServedBriefingEpoch());
    }

    /**
     * Returns true when simulation mode is active.
     *
     * @return {@code true} if simulation is currently enabled
     */
    public boolean isEnabled() {
        return enabled;
    }

    /**
     * Sets the master simulation toggle.
     *
     * @param enabled {@code true} to activate simulation; {@code false} to deactivate
     */
    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
        servedEpoch.bump();
    }

    /**
     * Returns a snapshot of the currently active topic types.
     *
     * @return immutable copy of active type identifiers
     */
    public Set<String> getActiveTypes() {
        return Set.copyOf(activeTypes);
    }

    /**
     * Activates or deactivates an individual topic type.
     *
     * @param type   topic type identifier, e.g. "BLUEBELL"
     * @param active {@code true} to activate; {@code false} to deactivate
     */
    public void setTypeActive(String type, boolean active) {
        if (active) {
            activeTypes.add(type);
        } else {
            activeTypes.remove(type);
        }
        servedEpoch.bump();
    }

    /**
     * Returns simulated {@link HotTopic} records for all active types.
     * Each type has a hardcoded realistic example matching what a photographer
     * would see if the phenomenon were real.
     *
     * <p>Returns an empty list when simulation is not enabled.
     *
     * @param fromDate start of the forecast window (inclusive)
     * @param toDate   end of the forecast window (inclusive)
     * @return list of simulated hot topics; never null
     */
    public List<HotTopic> getSimulatedTopics(LocalDate fromDate, LocalDate toDate) {
        if (!enabled) {
            return List.of();
        }

        LocalDate tomorrow = fromDate.plusDays(1);
        LocalDate dayAfter = fromDate.plusDays(2);

        return ALL_SIMULATIONS.stream()
                .filter(sim -> activeTypes.contains(sim.type().name()))
                .map(sim -> sim.withDates(fromDate, tomorrow, dayAfter))
                .toList();
    }

    /**
     * Returns the full catalogue of simulatable topic types, including those not
     * yet implemented as real detectors. Each entry includes the current active flag.
     *
     * @return list of all simulatable types with active state
     */
    public List<SimulatableType> getAllTypes() {
        return ALL_SIMULATIONS.stream()
                .map(sim -> new SimulatableType(
                        sim.type().name(),
                        sim.label(),
                        activeTypes.contains(sim.type().name())))
                .toList();
    }

    /**
     * Describes a simulatable topic type and its current active state.
     *
     * @param type   topic type identifier
     * @param label  human-readable label shown in the admin UI
     * @param active {@code true} if this type is currently selected for simulation
     */
    public record SimulatableType(String type, String label, boolean active) { }

    // ── Simulation catalogue ─────────────────────────────────────────────────

    /**
     * Template for a single simulated topic. Holds static data plus a day offset
     * (0 = today, 1 = tomorrow, 2 = day after) used when generating the live record.
     */
    private record SimulationTemplate(
            TopicType type,
            String label,
            String detail,
            String description,
            int priority,
            String filterAction,
            List<String> regions,
            int dayOffset,
            ExpandedHotTopicDetail expandedDetail,
            Enrichment enrichment) {

        /**
         * The parts of a topic that the plain template shape cannot express.
         *
         * <p>Simulated topics have always been built through {@code HotTopic}'s back-compatible
         * constructor, so none of them carry fact chips, and their event anchor is filled in
         * afterwards by {@link HotTopicEventEnricher}'s static per-type policy. Neither works for a
         * topic whose clock time is its own (an eclipse peaks at 19:06, not at the 20:47 sunset it
         * shares a window with) or whose safety warning is the point of simulating it at all.
         *
         * @param eventType  the photographic window, or null to let the enricher decide
         * @param eventTime  the topic's own local {@code HH:mm}, or null
         * @param facts      the enriched second-row chips, or null
         * @param note       the italic where-to-look cue, or null
         * @param rarityNote the recurrence line, or null
         * @param safetyNote the warning every surface must show, or null
         */
        record Enrichment(String eventType, String eventTime, List<HotTopicFact> facts,
                String note, String rarityNote, String safetyNote) { }

        /**
         * A template for the fifteen topics that carry no enrichment of their own.
         *
         * @param type           the topic type
         * @param label          human-readable label
         * @param detail         supporting detail, to which a day word is appended
         * @param description    the (i) tooltip body
         * @param priority       ordering priority
         * @param filterAction   optional map filter key
         * @param regions        the regions to claim
         * @param dayOffset      0 = today, 1 = tomorrow, 2 = day after
         * @param expandedDetail structured expandable data, or null
         */
        SimulationTemplate(TopicType type, String label, String detail, String description,
                int priority, String filterAction, List<String> regions, int dayOffset,
                ExpandedHotTopicDetail expandedDetail) {
            this(type, label, detail, description, priority, filterAction, regions, dayOffset,
                    expandedDetail, null);
        }

        /**
         * Materialises this template into a {@link HotTopic} using the supplied date references.
         *
         * @param today    the current date
         * @param tomorrow today plus one day
         * @param dayAfter today plus two days
         * @return a live {@link HotTopic} record
         */
        HotTopic withDates(LocalDate today, LocalDate tomorrow, LocalDate dayAfter) {
            LocalDate date = switch (dayOffset) {
                case 0 -> today;
                case 2 -> dayAfter;
                default -> tomorrow;
            };
            String dayLabel = switch (dayOffset) {
                case 0 -> "today";
                case 2 -> date.getDayOfWeek().getDisplayName(TextStyle.FULL, Locale.UK);
                default -> "tomorrow";
            };
            HotTopic topic = new HotTopic(type.name(), label,
                    detail + " " + dayLabel,
                    date, priority, filterAction, regions, description,
                    expandedDetail);
            if (enrichment == null) {
                return topic;
            }
            return topic
                    .withEvent(enrichment.eventType(), enrichment.eventTime())
                    .withScience(enrichment.facts(), enrichment.note())
                    .withRarity(enrichment.rarityNote())
                    .withSafety(enrichment.safetyNote());
        }
    }

    private static final ExpandedHotTopicDetail BLUEBELL_SIM_DETAIL = new ExpandedHotTopicDetail(
            List.of(
                    new ExpandedHotTopicDetail.RegionGroup("Northumberland", null, null, null,
                            List.of(
                                    new ExpandedHotTopicDetail.LocationEntry("Allen Banks",
                                            "Woodland", "Best",
                                            new ExpandedHotTopicDetail.BluebellLocationMetrics(
                                                    9, "WOODLAND", "Misty and still — ideal"),
                                            null),
                                    new ExpandedHotTopicDetail.LocationEntry("Briarwood Banks",
                                            "Woodland", null,
                                            new ExpandedHotTopicDetail.BluebellLocationMetrics(
                                                    7, "WOODLAND", "Calm morning conditions"),
                                            null))),
                    new ExpandedHotTopicDetail.RegionGroup("The Lake District", null, null, null,
                            List.of(
                                    new ExpandedHotTopicDetail.LocationEntry("Rannerdale",
                                            "Open fell", "Best",
                                            new ExpandedHotTopicDetail.BluebellLocationMetrics(
                                                    8, "OPEN_FELL", "Golden hour light on open fell"),
                                            null),
                                    new ExpandedHotTopicDetail.LocationEntry("Loughrigg Terrace",
                                            "Woodland", null,
                                            new ExpandedHotTopicDetail.BluebellLocationMetrics(
                                                    6, "WOODLAND", "Sheltered from wind"),
                                            null)))),
            new ExpandedHotTopicDetail.BluebellMetrics(9, "Excellent", 4),
            null);

    private static final ExpandedHotTopicDetail KING_TIDE_SIM_DETAIL = new ExpandedHotTopicDetail(
            List.of(
                    new ExpandedHotTopicDetail.RegionGroup("Northumberland", null, null, null,
                            List.of(
                                    new ExpandedHotTopicDetail.LocationEntry("Dunstanburgh Castle",
                                            "Coastal", null, null,
                                            new ExpandedHotTopicDetail.TideLocationMetrics("HIGH")),
                                    new ExpandedHotTopicDetail.LocationEntry("Bamburgh",
                                            "Coastal", null, null,
                                            new ExpandedHotTopicDetail.TideLocationMetrics("HIGH")))),
                    new ExpandedHotTopicDetail.RegionGroup("The North Yorkshire Coast", null,
                            null, null,
                            List.of(
                                    new ExpandedHotTopicDetail.LocationEntry("Saltwick Bay",
                                            "Coastal", null, null,
                                            new ExpandedHotTopicDetail.TideLocationMetrics("MID")),
                                    new ExpandedHotTopicDetail.LocationEntry("Whitby Piers",
                                            "Coastal", null, null,
                                            new ExpandedHotTopicDetail.TideLocationMetrics(
                                                    "HIGH"))))),
            null,
            new ExpandedHotTopicDetail.TideMetrics("King tide", "New Moon", 3, 2));

    private static final ExpandedHotTopicDetail SPRING_TIDE_SIM_DETAIL = new ExpandedHotTopicDetail(
            List.of(
                    new ExpandedHotTopicDetail.RegionGroup("The North Yorkshire Coast", null,
                            null, null,
                            List.of(
                                    new ExpandedHotTopicDetail.LocationEntry("Saltwick Bay",
                                            "Coastal", null, null,
                                            new ExpandedHotTopicDetail.TideLocationMetrics("MID")),
                                    new ExpandedHotTopicDetail.LocationEntry("Whitby Piers",
                                            "Coastal", null, null,
                                            new ExpandedHotTopicDetail.TideLocationMetrics(
                                                    "HIGH"))))),
            null,
            new ExpandedHotTopicDetail.TideMetrics("Spring tide", "Full Moon", 1, 1));

    /**
     * The simulated eclipse's enriched second row, and its warning.
     *
     * <p>Figures are the ones {@code EclipseHotTopicStrategy} reduces for the Northumberland coast
     * on 12 August 2026 — copied so that what the admin panel demonstrates is what the pill really
     * renders, rather than invented placeholders that would drift from it. The safety warning is
     * the point of being able to simulate this type at all: it is the only warning in the catalogue
     * and the only way to check it survives every tier gate on a day that is not eclipse day.
     */
    private static final SimulationTemplate.Enrichment ECLIPSE_SIM_ENRICHMENT =
            new SimulationTemplate.Enrichment(
                    "SUNSET", "19:06",
                    List.of(
                            HotTopicFact.directional("max", "90% covered · sun only 13° up", "W", true),
                            HotTopicFact.metric("contacts", "18:09 → 19:06 → 20:00"),
                            HotTopicFact.metric("sun", "sets 20:47, 47 min after last contact")
                                    .asOptional()),
                    "a clear low western horizon matters more than the last 2%",
                    "nothing comparable from the UK until 2081 · 1h 51m of it",
                    "Certified solar filter on the lens — not only over your eye");

    /**
     * The simulated lunar eclipse's enriched second row, and its recurrence line.
     *
     * <p>Figures are Dunstanburgh's own reduction of the 2026-08-28 eclipse — the worked example
     * {@code lunar-eclipse-plan.md} uses throughout — copied from {@code LunarEclipseCatalog}'s own
     * class javadoc, which independently verified this location's altitude (7.65° → 8°), bearing
     * (241° → WSW) and moonset (06:18:46 BST) against {@code LunarCalculator}/
     * {@code MoonriseMoonsetCalculator} directly. Times are truncated to the minute exactly as
     * {@code LunarEclipseHotTopicStrategy#londonTime}/{@code #localTime} truncate at runtime (never
     * rounded), which is why this reads 05:12/03:33/06:18 rather than the design mockup's rounded
     * 05:13/03:34/06:16 — the same one-minute divergence between this app's own precise reduction
     * and a rounded published/design figure that {@code EclipseHotTopicStrategy}'s own class
     * javadoc documents for the solar eclipse. {@code nextComparable}/{@code nextComparableKind} are
     * {@code LunarEclipseCatalog}'s real successor entry for this date (2028 Jan 12, partial) rather
     * than invented, for the same reason {@link #ECLIPSE_SIM_ENRICHMENT} copies the real reduction:
     * what the admin panel demonstrates should be what the pill really renders. The "seen from"
     * count is the one figure this template cannot derive without a live roster and is kept as the
     * plan's own illustrative number.
     *
     * <p><b>No safety note</b> — unlike the solar eclipse, nothing about photographing an eclipsed
     * Moon is hazardous, so this template carries no fifth argument to {@link
     * SimulationTemplate.Enrichment}'s constructor other than {@code null}. {@code
     * HotTopicSimulationServiceTest.onlyTheEclipseCarriesAWarning} pins that {@code ECLIPSE} stays
     * the only warning-carrying type once this one is active too.
     */
    private static final SimulationTemplate.Enrichment LUNAR_ECLIPSE_SIM_ENRICHMENT =
            new SimulationTemplate.Enrichment(
                    "SUNRISE", "05:12",
                    List.of(
                            HotTopicFact.directional("max", "93% in shadow · moon 8° up", "WSW", true),
                            HotTopicFact.metric("in shadow", "03:33 → sets 06:18"),
                            HotTopicFact.metric("seen from", "41 of 57 sites")),
                    "No filter needed — bracket, the shadow is ~10 stops under the lit edge",
                    "next from the UK: a partial eclipse, Wed 12 Jan 2028",
                    null);

    private static final List<SimulationTemplate> ALL_SIMULATIONS = List.of(
            new SimulationTemplate(
                    TopicType.ECLIPSE, "Deep partial eclipse",
                    "90% of the sun covered, and it sits only 13° up",
                    "Brightness falls with the uncovered area, not with how dark it feels. At"
                            + " maximum a sliver of photosphere is still throwing roughly 10% of"
                            + " full sunlight — thousands of times brighter than a full moon, and a"
                            + " light meter still reads daylight. What changes is the quality:"
                            + " colour goes metallic, shadows sharpen to knife edges, and pinholes"
                            + " between leaves cast crescents on the ground.",
                    4, null,
                    List.of("Northumberland", "The North Yorkshire Coast"), 0,
                    null, ECLIPSE_SIM_ENRICHMENT),
            new SimulationTemplate(
                    TopicType.LUNAR_ECLIPSE, "Lunar eclipse",
                    "93% of the moon in shadow, low above the west-south-west horizon",
                    "Earth's atmosphere bends a little sunlight into its own shadow and filters out"
                            + " the blue on the way, so the shadowed moon glows the colour of every"
                            + " sunrise and sunset on Earth at once. 93% is a fraction of the moon's"
                            + " diameter in shadow, not its area. The lit sliver on the lower-left"
                            + " edge will still be much the brightest thing in the frame.",
                    4, null,
                    List.of("Northumberland", "The North Yorkshire Coast"), 0,
                    null, LUNAR_ECLIPSE_SIM_ENRICHMENT),
            new SimulationTemplate(
                    TopicType.BLUEBELL, "Bluebell conditions",
                    "Misty and still — perfect morning conditions",
                    "Bluebell season runs mid-April to mid-May. We score mist, wind, light and"
                            + " recent rain to find the best mornings for woodland and"
                            + " open-fell bluebell photography.",
                    1, "BLUEBELL",
                    List.of("Northumberland", "The Lake District"), 1,
                    BLUEBELL_SIM_DETAIL),
            new SimulationTemplate(
                    TopicType.KING_TIDE, "King tide",
                    "Rare extreme tidal range — exceptional coastal foreground",
                    "King tides occur when a new or full moon coincides with the moon's closest"
                            + " approach to Earth, producing exceptionally large tidal ranges."
                            + " Only happens 5–10 times per year — rare dramatic foreground at"
                            + " coastal locations.",
                    1, null,
                    List.of("Northumberland", "The North Yorkshire Coast"), 2,
                    KING_TIDE_SIM_DETAIL),
            new SimulationTemplate(
                    TopicType.SPRING_TIDE, "Spring tide",
                    "Aligned with sunrise",
                    "Spring tides happen around each new and full moon, producing the biggest"
                            + " tidal ranges. Higher water at coastal locations means more"
                            + " dramatic foreground and wave action.",
                    2, null,
                    List.of("The North Yorkshire Coast"), 2,
                    SPRING_TIDE_SIM_DETAIL),
            new SimulationTemplate(
                    TopicType.STORM_SURGE, "Storm surge",
                    "Onshore wind + high tide — dramatic coastal conditions",
                    "Low pressure and onshore winds push water levels above predicted heights."
                            + " Combined with high tide, this creates crashing waves and"
                            + " dramatic coastal conditions — even midday.",
                    2, null,
                    List.of("Northumberland"), 1, null),
            new SimulationTemplate(
                    TopicType.AURORA, "Aurora possible",
                    "Kp 5 forecast tonight — 12 dark-sky locations",
                    "The aurora borealis is occasionally visible from northern England when"
                            + " solar activity is high. Best seen from dark-sky locations with"
                            + " a clear northern horizon.",
                    1, null,
                    List.of("Northumberland"), 0, null),
            new SimulationTemplate(
                    TopicType.DUST, "Elevated dust",
                    "Saharan dust at sunset",
                    "Saharan dust carried north by upper winds can scatter light into unusually"
                            + " vivid orange and red skies at sunrise and sunset — when the sky is"
                            + " clear enough to show it.",
                    3, null,
                    List.of("Northumberland", "The North Yorkshire Coast"), 2, null),
            new SimulationTemplate(
                    TopicType.INVERSION, "Cloud inversion",
                    "Strong inversion forecast at elevated locations",
                    "A temperature inversion traps cloud below elevated viewpoints, creating a"
                            + " 'sea of clouds' effect. Best seen from high ground overlooking"
                            + " water at dawn.",
                    2, null,
                    List.of("The North York Moors"), 1, null),
            new SimulationTemplate(
                    TopicType.MIST, "Valley mist",
                    "Valley mist likely at mist-prone sites",
                    "On a clear, calm, near-saturated night, mist forms over rivers, lake shores"
                            + " and valley floors. Low sun through it is among the most"
                            + " atmospheric light the landscape offers.",
                    2, null,
                    List.of("The Lake District"), 1, null),
            new SimulationTemplate(
                    TopicType.SEA_MIST, "Sea mist",
                    "Light sea mist likely at sunrise",
                    "On a still, near-saturated morning a thin veil of sea mist can drift in off the"
                            + " North Sea. Low sun through it softens the coast. It is patchy, and some"
                            + " mornings turn out clear.",
                    3, null,
                    List.of("Northumberland"), 1, null),
            new SimulationTemplate(
                    TopicType.FROST_MIST, "Frost & mist",
                    "Hoar frost and valley mist at first light",
                    "On a cold, still, misty night, hoar frost can feather twigs and grass, and mist pools"
                            + " on the valley floor. Where the mist thickens it may freeze as rime. Both go"
                            + " as the sun warms the ground, so first light is the window.",
                    1, null,
                    List.of("The Lake District"), 1, null),
            new SimulationTemplate(
                    TopicType.SUPERMOON, "Supermoon",
                    "Full moon at perigee — moonrise over the coast",
                    "A supermoon occurs when the full moon coincides with its closest approach"
                            + " to Earth, appearing larger and brighter. Moonrise over the coast"
                            + " or behind a landmark is a classic shot.",
                    3, null,
                    List.of("Northumberland", "The North Yorkshire Coast"), 0, null),
            new SimulationTemplate(
                    TopicType.SNOW_FRESH, "Snow lying",
                    "Snow on the ground, with fresh snow on top",
                    "Snow transforms familiar landscapes. Cold air means it holds — white ground is a"
                            + " rare opportunity.",
                    1, null,
                    List.of("The Lake District", "The North York Moors"), 1, null),
            new SimulationTemplate(
                    TopicType.SNOW_POSSIBLE, "Snow possible",
                    "Snow in the forecast, which may still change",
                    "Snow still to fall often changes in the forecast, so check again nearer the time.",
                    2, null,
                    List.of("The Lake District", "The North York Moors"), 1, null),
            new SimulationTemplate(
                    TopicType.SNOW_MIST, "Fresh snow with mist",
                    "Overnight snow and morning mist — extraordinary conditions",
                    "Overnight snow combined with morning mist creates ethereal conditions."
                            + " Trees and landmarks emerge from fog against a white landscape"
                            + " — among the most dramatic photography conditions possible.",
                    1, null,
                    List.of("The Lake District", "The North York Moors"), 1, null),
            new SimulationTemplate(
                    TopicType.SNOW_TOPS, "Snow on the fells",
                    "Tops white above green valleys",
                    "Snow has fallen on the high ground: fell tops are capped with snow while"
                            + " valleys stay green. A classic Lake District and"
                            + " Pennine composition.",
                    2, null,
                    List.of("The Lake District"), 1, null),
            new SimulationTemplate(
                    TopicType.NLC, "Noctilucent cloud season",
                    "NLC season active — check north-facing locations after sunset",
                    "Noctilucent clouds are extremely high ice clouds that catch sunlight after"
                            + " sunset, glowing electric blue on the northern horizon."
                            + " Visible late May to early August.",
                    3, null,
                    List.of("Northumberland"), 0, null),
            new SimulationTemplate(
                    TopicType.METEOR, "Meteor shower",
                    "Perseids peak tonight — 8 Bortle 3 or darker locations",
                    "During a meteor shower, shooting stars are more frequent than usual."
                            + " Best photographed from dark-sky locations with a wide-angle"
                            + " lens on a long exposure.",
                    2, null,
                    List.of("Northumberland"), 0, null),
            new SimulationTemplate(
                    TopicType.EQUINOX, "Equinox alignment",
                    "Sun rises due east — aligns with river valleys",
                    "At the spring and autumn equinoxes the sun rises almost exactly due east"
                            + " and sets almost exactly due west — a rare solar alignment with"
                            + " valleys, rivers and roads.",
                    3, null,
                    List.of("Tyne and Wear"), 1, null),
            new SimulationTemplate(
                    TopicType.CLEARANCE, "Dramatic clearance",
                    "Cloud clearing forecast during golden hour",
                    "A clearance occurs when cloud parts rapidly during golden hour, creating"
                            + " shafts of dramatic light and contrast between the bright sky"
                            + " and retreating dark cloud.",
                    2, null,
                    List.of("Northumberland", "The North Yorkshire Coast"), 2, null)
    );
}
