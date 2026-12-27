package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SnowStateEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.HotTopicFact;
import com.gregochr.goldenhour.model.MistPotential;
import com.gregochr.goldenhour.model.SlotSignals;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.SnowStateRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.NullSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link SnowFreshHotTopicStrategy}: SNOW_FRESH and SNOW_MIST from each place's own
 * {@code snow_state} rows (snow-topics-truth-plan §3.3 rule 1; SNOW_FRESH at sunset too), the valley-mist-band
 * rule that decides SNOW_MIST, the per-day and per-event exact-place topics and the 3.0 mm lying boundary. A row built
 * by {@code row} already had its snow at the last run ("snow now"); {@code notYet} is snow still to fall.
 */
@ExtendWith(MockitoExtension.class)
class SnowFreshHotTopicStrategyTest {

    private static final LocalDate FROM = LocalDate.of(2024, 1, 15);
    private static final LocalDate TO = FROM.plusDays(3);
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2024-01-15T06:00:00Z"), ZoneOffset.UTC);
    private static final LocalDateTime FRESH_AT = LocalDateTime.of(2024, 1, 15, 4, 0);

    private static final String LAKES = "The Lake District";
    private static final String MOORS = "The North York Moors";

    @Mock
    private SlotSignalReader slotSignalReader;

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private SnowStateRepository snowStateRepository;

    private SnowFreshHotTopicStrategy strategy;

    @BeforeEach
    void setUp() {
        strategy = new SnowFreshHotTopicStrategy(slotSignalReader, locationRepository,
                new SnowStateReader(snowStateRepository, CLOCK), freshnessAt(CLOCK), CLOCK);
    }

    private static SolarEventFreshness freshnessAt(Clock clock) {
        return new SolarEventFreshness(new SolarService(), clock);
    }

    private SnowFreshHotTopicStrategy strategyAt(String instant) {
        Clock clock = Clock.fixed(Instant.parse(instant), ZoneOffset.UTC);
        return new SnowFreshHotTopicStrategy(slotSignalReader, locationRepository,
                new SnowStateReader(snowStateRepository, clock), freshnessAt(clock), clock);
    }

    private static LocationEntity place(long id, String name, String regionName) {
        RegionEntity region = new RegionEntity();
        region.setName(regionName);
        LocationEntity location = new LocationEntity();
        location.setId(id);
        location.setName(name);
        location.setRegion(region);
        // Lake District: on 15 January sunrise is about 08:25Z and sunset about 16:15Z.
        location.setLat(54.45);
        location.setLon(-3.0);
        return location;
    }

    private static SnowStateEntity row(LocationEntity place, LocalDate date, TargetType event, Double waterMm,
            Double freshCm) {
        return SnowStateEntity.builder().pointKey(SnowStateEntity.locationKey(place.getId()))
                .evaluationDate(date).eventType(event).snowWaterMm(waterMm).snowfall24hCm(freshCm)
                .snowWaterNowMm(waterMm).computedAt(FRESH_AT).build();
    }

    /** A lying row whose place had {@code nowMm} on the ground at the last run (null: unknown). */
    private static SnowStateEntity notYet(LocationEntity place, LocalDate date, TargetType event, Double nowMm,
            double freshCm) {
        SnowStateEntity row = row(place, date, event, 8.0, freshCm);
        row.setSnowWaterNowMm(nowMm);
        return row;
    }

    private static SnowStateEntity lying(LocationEntity place, LocalDate date, double waterMm, Double freshCm) {
        return row(place, date, TargetType.SUNRISE, waterMm, freshCm);
    }

    /** A slot composite whose valley mist band is {@code band} and whose 2 m temperature is given. */
    private static SlotSignals slot(LocationEntity place, LocalDate date, TargetType event, MistPotential band,
            Double temperatureCelsius) {
        SlotSignals.Readings readings = new SlotSignals.Readings(
                null, null, null, null, null, null, 90, null, null, null, temperatureCelsius, null, false,
                null, true, band);
        return new SlotSignals(place, date, event, SlotSignals.Scores.EMPTY, readings);
    }

    private static SlotSignals likely(LocationEntity place, LocalDate date, Double temperatureCelsius) {
        return slot(place, date, TargetType.SUNRISE, MistPotential.LIKELY, temperatureCelsius);
    }

    private List<HotTopic> detect(List<LocationEntity> roster, List<SnowStateEntity> rows,
            List<SlotSignals> signals) {
        return strategy.detect(FROM, TO, HotTopicInputs.ofSnow(() -> signals, () -> roster, () -> rows));
    }

    private static HotTopicFact factWithKey(HotTopic topic, String key) {
        return topic.facts().stream().filter(f -> key.equals(f.key())).findFirst().orElseThrow();
    }

    // ── SNOW_FRESH from the place's own row ──

    @Test
    @DisplayName("a place's own lying snow fires SNOW_FRESH at priority 2, ringing exactly that place")
    void detect_ownSnowLying_firesFreshForThatPlaceOnly() {
        LocationEntity rydal = place(1, "Rydal Water", LAKES);
        LocationEntity mallerstang = place(2, "Mallerstang", LAKES);

        List<HotTopic> topics = detect(List.of(rydal, mallerstang),
                List.of(lying(mallerstang, FROM, 8.0, 0.0)), List.of());

        assertThat(topics).hasSize(1);
        HotTopic topic = topics.get(0);
        assertThat(topic.type()).isEqualTo("SNOW_FRESH");
        assertThat(topic.label()).isEqualTo("Snow lying");
        assertThat(topic.priority()).isEqualTo(2);
        assertThat(topic.date()).isEqualTo(FROM);
        assertThat(topic.regions()).containsExactly(LAKES);
        assertThat(topic.locationNames()).containsExactly("Mallerstang");
        assertThat(topic.note()).isEqualTo("clean at first light, before wind and footprints");
    }

    @Test
    @DisplayName("nothing fell in the last 24 h: 'Snow on the ground' detail and an 'on the ground' fact")
    void detect_nothingFellRecently_onTheGroundCopy() {
        LocationEntity mallerstang = place(2, "Mallerstang", LAKES);

        HotTopic topic = detect(List.of(mallerstang),
                List.of(lying(mallerstang, FROM, 8.0, 0.9)), List.of()).get(0);

        assertThat(topic.detail()).isEqualTo("Snow on the ground");
        assertThat(topic.facts()).extracting(HotTopicFact::value).containsExactly("on the ground");
    }

    @Test
    @DisplayName("snow that fell in the last 24 h (1 cm or more): 'with fresh snow on top' and 'fresh ~N cm'")
    void detect_snowFellRecently_freshOvernightCopy() {
        LocationEntity mallerstang = place(2, "Mallerstang", LAKES);
        LocationEntity rydal = place(1, "Rydal Water", LAKES);

        HotTopic topic = detect(List.of(mallerstang, rydal),
                List.of(lying(mallerstang, FROM, 8.0, 5.4), lying(rydal, FROM, 4.0, 1.0)), List.of()).get(0);

        assertThat(topic.detail()).isEqualTo("Snow on the ground, with fresh snow on top");
        assertThat(topic.facts()).extracting(HotTopicFact::value).containsExactly("fresh ~5 cm");
    }

    @Test
    @DisplayName("exactly 1 cm is fresh; a row with no snowfall figure reads as on the ground")
    void detect_freshBoundaryAndNullSnowfall() {
        LocationEntity a = place(1, "A", LAKES);
        LocationEntity b = place(2, "B", MOORS);

        List<HotTopic> topics = detect(List.of(a, b),
                List.of(lying(a, FROM, 4.0, 1.0), lying(b, FROM, 4.0, null)), List.of());

        assertThat(topics).hasSize(1);
        assertThat(topics.get(0).facts()).extracting(HotTopicFact::value).containsExactly("fresh ~1 cm");
        assertThat(topics.get(0).regions()).containsExactly(LAKES, MOORS);

        assertThat(detect(List.of(b), List.of(lying(b, FROM, 4.0, null)), List.of()).get(0).facts())
                .extracting(HotTopicFact::value).containsExactly("on the ground");
    }

    @Test
    @DisplayName("3.0 mm of modelled snow water is lying (boundary); just under, and a null, are not")
    void detect_lyingBoundary() {
        LocationEntity a = place(1, "A", LAKES);

        assertThat(detect(List.of(a), List.of(lying(a, FROM, 3.0, 0.0)), List.of())).hasSize(1);
        assertThat(detect(List.of(a), List.of(lying(a, FROM, 2.99, 0.0)), List.of())).isEmpty();
        assertThat(detect(List.of(a), List.of(row(a, FROM, TargetType.SUNRISE, null, 5.0)), List.of())).isEmpty();
    }

    @Test
    @DisplayName("snow lying counts at any height: a high place with a null elevation still fires")
    void detect_anyHeight() {
        LocationEntity summitViewpoint = place(1, "Haystacks", LAKES);
        summitViewpoint.setElevationMetres(580);
        LocationEntity noElevation = place(2, "Mystery", LAKES);

        List<HotTopic> topics = detect(List.of(summitViewpoint, noElevation),
                List.of(lying(summitViewpoint, FROM, 20.0, 0.0), lying(noElevation, FROM, 20.0, 0.0)), List.of());

        assertThat(topics).hasSize(1);
        assertThat(topics.get(0).locationNames()).containsExactly("Haystacks", "Mystery");
    }

    @Test
    @DisplayName("a place with no row (missing or stale) gets no topic: unknown is never snow")
    void detect_noRow_noTopic() {
        LocationEntity unknown = place(1, "Rydal Water", LAKES);
        LocationEntity snowy = place(2, "Mallerstang", LAKES);

        List<HotTopic> topics = detect(List.of(unknown, snowy),
                List.of(lying(snowy, FROM, 8.0, 0.0)), List.of());

        assertThat(topics).singleElement().satisfies(
                t -> assertThat(t.locationNames()).containsExactly("Mallerstang"));
    }

    @Test
    @DisplayName("a sunset-only row, a summit row, a disabled place and an out-of-window date ring nothing")
    void detect_rowsThatDoNotCount() {
        LocationEntity enabled = place(1, "Rydal Water", LAKES);
        LocationEntity disabled = place(2, "Closed", LAKES);
        LocationEntity noId = place(3, "No id", LAKES);
        noId.setId(null);
        SnowStateEntity summit = SnowStateEntity.builder().pointKey("summit:helvellyn").evaluationDate(FROM)
                .eventType(TargetType.SUNRISE).snowWaterMm(40.0).snowfall24hCm(0.0).computedAt(FRESH_AT).build();

        List<HotTopic> topics = detect(List.of(enabled, noId),
                List.of(summit,
                        lying(disabled, FROM, 8.0, 0.0), lying(enabled, TO.plusDays(1), 8.0, 0.0),
                        lying(enabled, FROM.minusDays(1), 8.0, 0.0)),
                List.of());

        assertThat(topics).isEmpty();
    }

    // ── SNOW_FRESH at sunset ──

    private static SnowStateEntity lyingAtSunset(LocationEntity place, LocalDate date, double waterMm,
            Double freshCm) {
        return row(place, date, TargetType.SUNSET, waterMm, freshCm);
    }

    @Test
    @DisplayName("a sunset-only lying row fires SNOW_FRESH stamped SUNSET, with the sunset wording")
    void detect_sunsetOnly_firesSunsetTopic() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        List<HotTopic> topics = detect(List.of(place), List.of(lyingAtSunset(place, FROM, 8.0, 0.0)), List.of());

        assertThat(topics).hasSize(1);
        HotTopic topic = topics.get(0);
        assertThat(topic.type()).isEqualTo("SNOW_FRESH");
        assertThat(topic.label()).isEqualTo("Snow lying");
        assertThat(topic.date()).isEqualTo(FROM);
        assertThat(topic.eventType()).isEqualTo("SUNSET");
        assertThat(topic.eventTime()).isNull();
        assertThat(topic.detail()).isEqualTo("Snow on the ground");
        assertThat(topic.note()).isEqualTo("low sun rakes across the snow, then blue hour cools it");
        assertThat(topic.regions()).containsExactly(LAKES);
        assertThat(topic.locationNames()).containsExactly("Rydal Water");
        assertThat(topic.facts()).extracting(HotTopicFact::value).containsExactly("on the ground");
        verifyNoInteractions(slotSignalReader);
    }

    @Test
    @DisplayName("sunrise and sunset each carry their own places, regions, cm and wording, sunrise first")
    void detect_bothEvents_ownPlacesAndFigures() {
        LocationEntity dawn = place(1, "Rydal Water", LAKES);
        LocationEntity dusk = place(2, "Rosedale", MOORS);

        List<HotTopic> topics = detect(List.of(dawn, dusk),
                List.of(lyingAtSunset(dusk, FROM, 8.0, 3.0), lying(dawn, FROM, 8.0, 6.0)), List.of());

        assertThat(topics).extracting(HotTopic::eventType, HotTopic::detail, HotTopic::note, HotTopic::locationNames,
                        HotTopic::regions)
                .containsExactly(
                        tuple("SUNRISE", "Snow on the ground, with fresh snow on top",
                                "clean at first light, before wind and footprints",
                                List.of("Rydal Water"), List.of(LAKES)),
                        tuple("SUNSET", "Snow on the ground, with fresh snow on top",
                                "low sun rakes across the snow, then blue hour cools it",
                                List.of("Rosedale"), List.of(MOORS)));
        assertThat(topics).extracting(t -> t.facts().get(0).value())
                .containsExactly("fresh ~6 cm", "fresh ~3 cm");
    }

    @Test
    @DisplayName("misty at sunrise and lying at sunset: SNOW_MIST and a sunset SNOW_FRESH for the same place")
    void detect_mistyAtSunrise_stillFreshAtSunset() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        List<HotTopic> topics = detect(List.of(place),
                List.of(lying(place, FROM, 8.0, 0.0), lyingAtSunset(place, FROM, 8.0, 0.0)),
                List.of(likely(place, FROM, 2.0)));

        assertThat(topics).extracting(HotTopic::type, HotTopic::eventType)
                .containsExactly(tuple("SNOW_MIST", null), tuple("SNOW_FRESH", "SUNSET"));
    }

    @Test
    @DisplayName("snow lying at sunrise and melted by sunset gives no sunset topic")
    void detect_meltedBySunset_sunriseOnly() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        assertThat(detect(List.of(place),
                List.of(lying(place, FROM, 8.0, 0.0), lyingAtSunset(place, FROM, 2.99, 0.0)), List.of()))
                .extracting(HotTopic::eventType).containsExactly("SUNRISE");
    }

    @Test
    @DisplayName("order: SNOW_MIST, then every sunrise SNOW_FRESH, then every sunset SNOW_FRESH")
    void detect_order() {
        LocationEntity misty = place(1, "Misty Tarn", LAKES);
        LocationEntity plain = place(2, "Plain Fell", LAKES);
        LocalDate next = FROM.plusDays(1);

        List<HotTopic> topics = detect(List.of(misty, plain),
                List.of(lyingAtSunset(plain, FROM, 8.0, 0.0), lyingAtSunset(plain, next, 8.0, 0.0),
                        lying(plain, next, 8.0, 0.0), lying(plain, FROM, 8.0, 0.0),
                        lying(misty, next, 8.0, 0.0)),
                List.of(likely(misty, next, 2.0)));

        assertThat(topics).extracting(HotTopic::type, HotTopic::eventType, HotTopic::date)
                .containsExactly(tuple("SNOW_MIST", null, next),
                        tuple("SNOW_FRESH", "SUNRISE", FROM), tuple("SNOW_FRESH", "SUNRISE", next),
                        tuple("SNOW_FRESH", "SUNSET", FROM), tuple("SNOW_FRESH", "SUNSET", next));
    }

    // ── snow lying now, or only forecast ──

    @Test
    @DisplayName("3.0 mm on the ground at the last run is Snow lying; just under, or unknown, is Snow possible")
    void detect_snowNowBoundary() {
        LocationEntity a = place(1, "A", LAKES);

        for (TargetType event : new TargetType[] {TargetType.SUNRISE, TargetType.SUNSET}) {
            assertThat(detect(List.of(a), List.of(notYet(a, FROM, event, 3.0, 0.0)), List.of()))
                    .extracting(HotTopic::type, HotTopic::label)
                    .containsExactly(tuple("SNOW_FRESH", "Snow lying"));
            for (Double now : new Double[] {2.99, 0.0, null}) {
                assertThat(detect(List.of(a), List.of(notYet(a, FROM, event, now, 0.0)), List.of()))
                        .as("now %s at %s", now, event)
                        .extracting(HotTopic::type, HotTopic::label, HotTopic::eventType)
                        .containsExactly(tuple("SNOW_POSSIBLE", "Snow possible", event.name()));
            }
        }
    }

    @Test
    @DisplayName("snow on the ground now that will have gone by the event gives no topic")
    void detect_snowNowButNotLyingAtEvent_nothing() {
        LocationEntity a = place(1, "A", LAKES);
        SnowStateEntity melted = row(a, FROM, TargetType.SUNRISE, 2.99, 0.0);
        melted.setSnowWaterNowMm(20.0);

        assertThat(detect(List.of(a), List.of(melted), List.of())).isEmpty();
    }

    @Test
    @DisplayName("Snow possible says what was forecast, never that the ground is bare, at a priority just below lying")
    void detect_possibleWording() {
        LocationEntity a = place(1, "A", LAKES);

        HotTopic topic = detect(List.of(a), List.of(notYet(a, FROM, TargetType.SUNRISE, 0.0, 5.4)), List.of()).get(0);

        assertThat(topic.detail()).isEqualTo("Snow in the forecast, which may still change");
        assertThat(topic.description())
                .isEqualTo("Snow still to fall often changes in the forecast, so check again nearer the time.");
        assertThat(topic.priority()).isEqualTo(3);
        assertThat(topic.note()).isNull();
        assertThat(topic.regions()).containsExactly(LAKES);
        assertThat(topic.locationNames()).containsExactly("A");
        assertThat(topic.facts()).extracting(HotTopicFact::value).containsExactly("~5 cm forecast");
        assertThat(new HotTopicGlanceDecorator().decorate(List.of(topic)).get(0).glance().value())
                .isEqualTo("~5 cm forecast");
    }

    @ParameterizedTest(name = "{0} cm falling reads as ''{1}''")
    @org.junit.jupiter.params.provider.CsvSource({"1.0, ~1 cm forecast", "0.9, forecast", "0.0, forecast"})
    @DisplayName("the forecast figure is printed from 1 cm")
    void detect_possibleFactBoundary(double freshCm, String expected) {
        LocationEntity a = place(1, "A", LAKES);

        HotTopic topic = detect(List.of(a), List.of(notYet(a, FROM, TargetType.SUNRISE, 0.0, freshCm)),
                List.of()).get(0);

        assertThat(topic.facts()).extracting(HotTopicFact::value).containsExactly(expected);
    }

    @Test
    @DisplayName("places on one event split into Snow lying and Snow possible, with disjoint places, lying first")
    void detect_mixedPlaces_disjointTopics() {
        LocationEntity lies = place(1, "Has Snow", LAKES);
        LocationEntity due = place(2, "Snow Due", MOORS);

        List<HotTopic> topics = detect(List.of(lies, due),
                List.of(notYet(due, FROM, TargetType.SUNRISE, 0.0, 4.0),
                        notYet(due, FROM, TargetType.SUNSET, 0.0, 4.0),
                        lying(lies, FROM, 8.0, 0.0), lyingAtSunset(lies, FROM, 8.0, 0.0)),
                List.of());

        assertThat(topics).extracting(HotTopic::type, HotTopic::eventType, HotTopic::locationNames)
                .containsExactly(tuple("SNOW_FRESH", "SUNRISE", List.of("Has Snow")),
                        tuple("SNOW_FRESH", "SUNSET", List.of("Has Snow")),
                        tuple("SNOW_POSSIBLE", "SUNRISE", List.of("Snow Due")),
                        tuple("SNOW_POSSIBLE", "SUNSET", List.of("Snow Due")));
    }

    @Test
    @DisplayName("a misty sunrise is SNOW_MIST only with snow now; without it the place is Snow possible")
    void detect_mistyNeedsSnowNow() {
        LocationEntity lies = place(1, "Misty Lying", LAKES);
        LocationEntity due = place(2, "Misty Due", LAKES);
        LocationEntity unknown = place(3, "Misty Unknown", LAKES);

        List<HotTopic> topics = detect(List.of(lies, due, unknown),
                List.of(lying(lies, FROM, 8.0, 0.0), notYet(due, FROM, TargetType.SUNRISE, 2.99, 4.0),
                        notYet(unknown, FROM, TargetType.SUNRISE, null, 4.0)),
                List.of(likely(lies, FROM, -3.0), likely(due, FROM, -3.0), likely(unknown, FROM, -3.0)));

        assertThat(topics).extracting(HotTopic::type, HotTopic::locationNames)
                .containsExactly(tuple("SNOW_MIST", List.of("Misty Lying")),
                        tuple("SNOW_POSSIBLE", List.of("Misty Due", "Misty Unknown")));
    }

    @Test
    @DisplayName("once today's sunrise has passed, a place with no snow now has no topic, misty or not")
    void detect_passedSunrise_possibleGone() {
        LocationEntity misty = place(1, "Misty Due", LAKES);
        LocationEntity plain = place(2, "Plain Due", LAKES);

        List<HotTopic> topics = strategyAt("2024-01-15T18:00:00Z").detect(FROM, TO, HotTopicInputs.ofSnow(
                () -> List.of(likely(misty, FROM, 2.0)), () -> List.of(misty, plain),
                () -> List.of(notYet(misty, FROM, TargetType.SUNRISE, 0.0, 4.0),
                        notYet(plain, FROM, TargetType.SUNRISE, 0.0, 4.0))));

        assertThat(topics).isEmpty();
    }

    // ── fallen today, or forecast for a later day ──

    @Test
    @DisplayName("today's snowfall figure is stated as fallen; tomorrow's as more in the forecast")
    void detect_laterDay_snowfallIsForecast() {
        LocationEntity place = place(1, "Rydal Water", LAKES);
        LocalDate next = FROM.plusDays(1);

        List<HotTopic> topics = detect(List.of(place),
                List.of(lying(place, FROM, 8.0, 5.4), lying(place, next, 8.0, 5.4)), List.of());

        assertThat(topics).extracting(HotTopic::date, HotTopic::detail, t -> t.facts().get(0).value())
                .containsExactly(tuple(FROM, "Snow on the ground, with fresh snow on top", "fresh ~5 cm"),
                        tuple(next, "Snow on the ground, with more in the forecast", "~5 cm more forecast"));
        assertThat(new HotTopicGlanceDecorator().decorate(topics)).extracting(t -> t.glance().value())
                .containsExactly("fresh ~5 cm", "~5 cm more forecast");
    }

    @Test
    @DisplayName("below 1 cm a later day reads as today does")
    void detect_laterDay_underOneCentimetre_unchanged() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        HotTopic topic = detect(List.of(place), List.of(lying(place, FROM.plusDays(1), 8.0, 0.9)), List.of()).get(0);

        assertThat(topic.detail()).isEqualTo("Snow on the ground");
        assertThat(topic.facts()).extracting(HotTopicFact::value).containsExactly("on the ground");
    }

    @Test
    @DisplayName("a later misty sunrise never says snow fell overnight")
    void detect_laterDay_mist_snowfallIsForecast() {
        LocationEntity place = place(1, "Rydal Water", LAKES);
        LocalDate next = FROM.plusDays(1);

        HotTopic topic = detect(List.of(place), List.of(lying(place, next, 8.0, 6.0)),
                List.of(likely(place, next, 2.0))).get(0);

        assertThat(topic.type()).isEqualTo("SNOW_MIST");
        assertThat(topic.detail()).isEqualTo("Snow lying with mist — exceptional conditions");
        assertThat(topic.facts().get(0).value()).isEqualTo("~6 cm more forecast");
    }

    @ParameterizedTest(name = "at {0} the 1 July event reads {1}")
    @org.junit.jupiter.params.provider.CsvSource(delimiter = '|', value = {
        "2024-06-30T22:59:00Z | ~5 cm more forecast",
        "2024-06-30T23:00:00Z | fresh ~5 cm"})
    @DisplayName("today is the UK civil day: in BST it turns over at 23:00 UTC")
    void detect_ukMidnightInBst(String instant, String expected) {
        LocationEntity place = place(1, "Rydal Water", LAKES);
        LocalDate july = LocalDate.of(2024, 7, 1);
        SnowStateEntity row = lying(place, july, 8.0, 5.4);

        List<HotTopic> topics = strategyAt(instant).detect(july, july,
                HotTopicInputs.ofSnow(List::of, () -> List.of(place), () -> List.of(row)));

        assertThat(topics).singleElement()
                .satisfies(t -> assertThat(t.facts().get(0).value()).isEqualTo(expected));
    }

    // ── SNOW_MIST ──

    @Test
    @DisplayName("a lying place whose sunrise valley mist band is LIKELY is SNOW_MIST at priority 1")
    void detect_misty_firesSnowMist() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        List<HotTopic> topics = detect(List.of(place), List.of(lying(place, FROM, 8.0, 0.0)),
                List.of(likely(place, FROM, 2.0)));

        assertThat(topics).hasSize(1);
        HotTopic topic = topics.get(0);
        assertThat(topic.type()).isEqualTo("SNOW_MIST");
        assertThat(topic.label()).isEqualTo("Fresh snow with mist");
        assertThat(topic.detail()).isEqualTo("Snow lying with mist — exceptional conditions");
        assertThat(topic.priority()).isEqualTo(1);
        assertThat(topic.locationNames()).containsExactly("Rydal Water");
        assertThat(topic.note()).isEqualTo("mist over lying snow — soft, flat light");
        assertThat(factWithKey(topic, "mist").value()).isEqualTo("mist likely");
        assertThat(topic.facts().get(0).value()).isEqualTo("lying");
    }

    @Test
    @DisplayName("misty snow that fell overnight says 'Fresh snow overnight with mist'")
    void detect_mistyFreshSnow_detail() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        HotTopic topic = detect(List.of(place), List.of(lying(place, FROM, 8.0, 6.0)),
                List.of(likely(place, FROM, 2.0))).get(0);

        assertThat(topic.detail()).isEqualTo("Fresh snow overnight with mist — exceptional conditions");
        assertThat(topic.facts().get(0).value()).isEqualTo("fresh ~6 cm");
    }

    @ParameterizedTest(name = "band {0} leaves SNOW_FRESH")
    @NullSource
    @EnumSource(value = MistPotential.class, names = "LIKELY", mode = EnumSource.Mode.EXCLUDE)
    @DisplayName("any band short of LIKELY (or no band) leaves SNOW_FRESH only")
    void detect_otherBands_freshOnly(MistPotential band) {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        List<HotTopic> topics = detect(List.of(place), List.of(lying(place, FROM, 8.0, 0.0)),
                List.of(slot(place, FROM, TargetType.SUNRISE, band, null)));

        assertThat(topics).extracting(HotTopic::type).containsExactly("SNOW_FRESH");
    }

    @Test
    @DisplayName("a place with no slot row is not misty: SNOW_FRESH. A LIKELY sunset slot does not make it misty")
    void detect_noSlotRowOrSunsetSlot_isFresh() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        assertThat(detect(List.of(place), List.of(lying(place, FROM, 8.0, 0.0)), List.of()))
                .extracting(HotTopic::type).containsExactly("SNOW_FRESH");
        assertThat(detect(List.of(place), List.of(lying(place, FROM, 8.0, 0.0)),
                List.of(slot(place, FROM, TargetType.SUNSET, MistPotential.LIKELY, null))))
                .extracting(HotTopic::type).containsExactly("SNOW_FRESH");
    }

    @Test
    @DisplayName("a LIKELY slot for a place with no snow adds nothing; a slot row without an id is skipped")
    void detect_mistWithoutSnow_nothing() {
        LocationEntity snowy = place(1, "Rydal Water", LAKES);
        LocationEntity dry = place(2, "Dry", LAKES);
        LocationEntity anonymous = place(3, "Anon", LAKES);
        anonymous.setId(null);

        List<HotTopic> topics = detect(List.of(snowy, dry), List.of(lying(snowy, FROM, 8.0, 0.0)),
                List.of(likely(dry, FROM, 2.0), likely(anonymous, FROM, 2.0)));

        assertThat(topics).extracting(HotTopic::type).containsExactly("SNOW_FRESH");
    }

    @Test
    @DisplayName("misty and plain places on one day give two topics, SNOW_MIST first, each ringing its own places")
    void detect_mistyAndPlainSameDay_twoTopicsMistFirst() {
        LocationEntity misty = place(1, "Misty Tarn", LAKES);
        LocationEntity plain = place(2, "Plain Fell", LAKES);

        List<HotTopic> topics = detect(List.of(misty, plain),
                List.of(lying(misty, FROM, 8.0, 0.0), lying(plain, FROM, 8.0, 0.0)),
                List.of(likely(misty, FROM, 2.0)));

        assertThat(topics).extracting(HotTopic::type, HotTopic::locationNames)
                .containsExactly(tuple("SNOW_MIST", List.of("Misty Tarn")),
                        tuple("SNOW_FRESH", List.of("Plain Fell")));
    }

    @Test
    @DisplayName("the same place misty on day 0 and plain on day 1 gives one topic per day, each its own kind")
    void detect_mistyThenPlain_oneTopicPerDay() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        List<HotTopic> topics = detect(List.of(place),
                List.of(lying(place, FROM, 8.0, 0.0), lying(place, FROM.plusDays(1), 8.0, 0.0)),
                List.of(likely(place, FROM, 2.0)));

        assertThat(topics).extracting(HotTopic::type, HotTopic::date)
                .containsExactly(tuple("SNOW_MIST", FROM), tuple("SNOW_FRESH", FROM.plusDays(1)));
    }

    // ── frost wording (unchanged) ──

    @Test
    @DisplayName("sub-zero misty snow becomes 'Snow, mist & frost' with the freezing-air fact")
    void detect_subZeroMist_frost() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        HotTopic topic = detect(List.of(place), List.of(lying(place, FROM, 8.0, 0.0)),
                List.of(likely(place, FROM, -3.4))).get(0);

        assertThat(topic.type()).isEqualTo("SNOW_MIST");
        assertThat(topic.label()).isEqualTo("Snow, mist & frost");
        assertThat(topic.detail()).isEqualTo("Freezing mist and frost over lying snow");
        assertThat(topic.description()).contains("hoar frost");
        assertThat(topic.note()).isEqualTo("densest before dawn — frost on every branch");
        assertThat(factWithKey(topic, "air").value()).isEqualTo("-3 °C · frost likely");
    }

    @Test
    @DisplayName("air exactly 0 °C, or unknown, is not sub-zero: stays plain 'Fresh snow with mist'")
    void detect_zeroOrUnknownAir_notFrost() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        for (Double temperature : new Double[] {0.0, 1.5, null}) {
            HotTopic topic = detect(List.of(place), List.of(lying(place, FROM, 8.0, 0.0)),
                    List.of(likely(place, FROM, temperature))).get(0);

            assertThat(topic.label()).isEqualTo("Fresh snow with mist");
            assertThat(topic.facts()).extracting(HotTopicFact::key).doesNotContain("air");
        }
    }

    @Test
    @DisplayName("a barely sub-zero reading shows '-1 °C', never a self-contradictory '0 °C · frost'")
    void detect_barelySubZero_showsMinusOne() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        HotTopic topic = detect(List.of(place), List.of(lying(place, FROM, 8.0, 0.0)),
                List.of(likely(place, FROM, -0.2))).get(0);

        assertThat(factWithKey(topic, "air").value()).isEqualTo("-1 °C · frost likely");
    }

    @Test
    @DisplayName("frost is read from the day's snowiest misty place, per day")
    void detect_frostFromSnowiestPlacePerDay() {
        LocationEntity cold = place(1, "Cold Tarn", LAKES);
        LocationEntity mild = place(2, "Mild Beck", LAKES);

        List<HotTopic> topics = detect(List.of(cold, mild),
                List.of(lying(cold, FROM, 30.0, 0.0), lying(mild, FROM, 5.0, 0.0),
                        lying(cold, FROM.plusDays(1), 5.0, 0.0), lying(mild, FROM.plusDays(1), 30.0, 0.0)),
                List.of(likely(cold, FROM, -4.0), likely(mild, FROM, 3.0),
                        likely(cold, FROM.plusDays(1), -4.0), likely(mild, FROM.plusDays(1), 3.0)));

        assertThat(topics).extracting(HotTopic::date, HotTopic::label)
                .containsExactly(tuple(FROM, "Snow, mist & frost"),
                        tuple(FROM.plusDays(1), "Fresh snow with mist"));
    }

    // ── per day ──

    @Test
    @DisplayName("a multi-day spell is one topic per day, each with its own regions and places")
    void detect_multipleDays_oneTopicEach() {
        LocationEntity lakes = place(1, "Rydal Water", LAKES);
        LocationEntity moors = place(2, "Rosedale", MOORS);

        List<HotTopic> topics = detect(List.of(lakes, moors),
                List.of(lying(moors, FROM.plusDays(1), 8.0, 0.0), lying(lakes, FROM, 8.0, 0.0)), List.of());

        assertThat(topics).extracting(HotTopic::date).containsExactly(FROM, FROM.plusDays(1));
        assertThat(topics.get(0).regions()).containsExactly(LAKES);
        assertThat(topics.get(0).locationNames()).containsExactly("Rydal Water");
        assertThat(topics.get(1).regions()).containsExactly(MOORS);
        assertThat(topics.get(1).locationNames()).containsExactly("Rosedale");
        assertThat(topics).extracting(HotTopic::detail).containsOnly("Snow on the ground");
    }

    @Test
    @DisplayName("at 14:00 today's sunrise topic has gone and only places lying at sunset are listed")
    void detect_afternoon_sunsetOnly() {
        LocationEntity dawnOnly = place(1, "Dawn Only", LAKES);
        LocationEntity dusk = place(2, "Dusk Tarn", LAKES);

        List<HotTopic> topics = strategyAt("2024-01-15T14:00:00Z").detect(FROM, TO, HotTopicInputs.ofSnow(List::of,
                () -> List.of(dawnOnly, dusk),
                () -> List.of(lying(dawnOnly, FROM, 8.0, 0.0), lying(dusk, FROM, 8.0, 0.0),
                        lyingAtSunset(dusk, FROM, 8.0, 0.0))));

        assertThat(topics).extracting(HotTopic::date, HotTopic::eventType, HotTopic::locationNames)
                .containsExactly(tuple(FROM, "SUNSET", List.of("Dusk Tarn")));
    }

    @Test
    @DisplayName("after sunset today's SNOW_FRESH has gone and tomorrow's remains")
    void detect_afterSunset_todayGone() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        List<HotTopic> topics = strategyAt("2024-01-15T18:00:00Z").detect(FROM, TO, HotTopicInputs.ofSnow(List::of,
                () -> List.of(place),
                () -> List.of(lying(place, FROM, 8.0, 0.0), lyingAtSunset(place, FROM, 8.0, 0.0),
                        lying(place, FROM.plusDays(1), 8.0, 0.0))));

        assertThat(topics).extracting(HotTopic::date, HotTopic::eventType)
                .containsExactly(tuple(FROM.plusDays(1), "SUNRISE"));
    }

    @Test
    @DisplayName("after dawn today's SNOW_MIST stays, and its place does not leak into a sunrise SNOW_FRESH")
    void detect_mistAfterDawn_stillEmitted() {
        LocationEntity place = place(1, "Rydal Water", LAKES);

        List<HotTopic> topics = strategyAt("2024-01-15T18:00:00Z").detect(FROM, TO, HotTopicInputs.ofSnow(
                () -> List.of(likely(place, FROM, 2.0)), () -> List.of(place),
                () -> List.of(lying(place, FROM, 8.0, 0.0))));

        assertThat(topics).extracting(HotTopic::type, HotTopic::date).containsExactly(tuple("SNOW_MIST", FROM));
    }

    @Test
    @DisplayName("a place with no region or no name still rings (the region and name are simply absent)")
    void detect_placeWithoutRegionOrName() {
        LocationEntity noRegion = place(1, "Nowhere", LAKES);
        noRegion.setRegion(null);
        LocationEntity noName = place(2, "x", LAKES);
        noName.setName(null);
        LocationEntity unnamedRegion = place(3, "Y", null);

        List<HotTopic> topics = detect(List.of(noRegion, noName, unnamedRegion),
                List.of(lying(noRegion, FROM, 8.0, 0.0), lying(noName, FROM, 8.0, 0.0),
                        lying(unnamedRegion, FROM, 8.0, 0.0)), List.of());

        assertThat(topics).hasSize(1);
        assertThat(topics.get(0).regions()).containsExactly(LAKES);
        assertThat(topics.get(0).locationNames()).containsExactly("Nowhere", "Y");
    }

    // ── the two-argument detect reads for itself ──

    @Test
    @DisplayName("the two-argument detect reads the roster, rows and slots itself, and drops a stale row")
    void detect_twoArgument_readsItselfAndDropsStaleRow() {
        LocationEntity fresh = place(1, "Rydal Water", LAKES);
        LocationEntity stale = place(2, "Stale Tarn", LAKES);
        SnowStateEntity staleRow = lying(stale, FROM, 8.0, 0.0);
        staleRow.setComputedAt(LocalDateTime.of(2024, 1, 13, 4, 0));
        when(locationRepository.findAllByEnabledTrueOrderByNameAsc()).thenReturn(List.of(fresh, stale));
        when(snowStateRepository.findByEvaluationDateBetween(FROM, TO))
                .thenReturn(List.of(lying(fresh, FROM, 8.0, 0.0), staleRow));
        when(slotSignalReader.read(FROM, TO)).thenReturn(List.of(likely(fresh, FROM, 2.0)));

        List<HotTopic> topics = strategy.detect(FROM, TO);

        assertThat(topics).extracting(HotTopic::type, HotTopic::locationNames)
                .containsExactly(tuple("SNOW_MIST", List.of("Rydal Water")));
    }

    @Test
    @DisplayName("with no snow lying anywhere the slot signals are never read")
    void detect_noSnow_slotSignalsUntouched() {
        when(locationRepository.findAllByEnabledTrueOrderByNameAsc()).thenReturn(List.of());
        when(snowStateRepository.findByEvaluationDateBetween(FROM, TO)).thenReturn(List.of());

        assertThat(strategy.detect(FROM, TO)).isEmpty();
        verifyNoInteractions(slotSignalReader);
    }

    // ── isMisty: a SUNRISE row whose valley mist band is LIKELY ──

    @Test
    @DisplayName("a LIKELY sunrise is misty")
    void isMisty_likelySunrise_true() {
        assertThat(SnowFreshHotTopicStrategy.isMisty(likely(place(1, "A", LAKES), FROM, null))).isTrue();
    }

    @Test
    @DisplayName("a LIKELY sunset is not misty")
    void isMisty_likelySunset_false() {
        assertThat(SnowFreshHotTopicStrategy.isMisty(
                slot(place(1, "A", LAKES), FROM, TargetType.SUNSET, MistPotential.LIKELY, null))).isFalse();
    }

    @ParameterizedTest(name = "band {0} is not misty")
    @NullSource
    @EnumSource(value = MistPotential.class, names = "LIKELY", mode = EnumSource.Mode.EXCLUDE)
    @DisplayName("POSSIBLE, NONE, FOGBOUND and an absent band are not misty")
    void isMisty_otherBands_false(MistPotential band) {
        assertThat(SnowFreshHotTopicStrategy.isMisty(
                slot(place(1, "A", LAKES), FROM, TargetType.SUNRISE, band, null))).isFalse();
    }
}
