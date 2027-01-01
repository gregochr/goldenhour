package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.ForecastStability;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.BlendedCloud;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.SolarCloudTrend;
import com.gregochr.goldenhour.model.SolarCloudTrend.SolarCloudSlot;
import com.gregochr.goldenhour.model.StormSurgeBreakdown;
import com.gregochr.goldenhour.model.TideRiskLevel;
import com.gregochr.goldenhour.model.UpwindCloudSample;
import com.gregochr.goldenhour.service.evaluation.CoastalPromptBuilder;
import com.gregochr.goldenhour.service.evaluation.PromptBuilder;
import com.gregochr.goldenhour.service.evaluation.StarCheckRewrite;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Proves the star check's rewrite against the app itself: a message rewritten with a blend's figures
 * equals the message {@link PromptBuilder} builds from the data after {@code LowCloudBlendStep.swap}.
 */
class StarCheckRewriteTest {

    /** One day's sun-side figures; a null slot list means no trend, a null upwind none. */
    private record Figures(int cone, Integer far, int[] trend, int[] upwind) {
    }

    private static final PromptBuilder BUILDER = new PromptBuilder();

    private static AtmosphericData data(Figures f, int solarMid, int[] mid, int[] high, boolean approach,
            ForecastStability stability) {
        DirectionalCloudData dc = new DirectionalCloudData(f.cone(), solarMid, 20, 30, 40, 50, f.far());
        SolarCloudTrend trend = null;
        if (f.trend() != null) {
            List<SolarCloudSlot> slots = new ArrayList<>();
            for (int i = 0; i < 4; i++) {
                int hours = 3 - i;
                int low = hours == 0 ? f.cone() : f.trend()[i];
                slots.add(mid == null ? new SolarCloudSlot(hours, low)
                        : new SolarCloudSlot(hours, low, mid[i], high[i]));
            }
            trend = new SolarCloudTrend(slots);
        }
        UpwindCloudSample upwind = f.upwind() == null ? null
                : new UpwindCloudSample(63, 225, f.upwind()[0], f.upwind()[1]);
        return TestAtmosphericData.builder().directionalCloud(dc)
                .cloudApproach(approach ? new CloudApproachData(trend, upwind) : null)
                .stability(stability).build();
    }

    private static BlendedCloud blendOf(Figures f, AtmosphericData today) {
        CloudApproachData approach = today.cloudApproach();
        List<SolarCloudSlot> slots = new ArrayList<>();
        if (approach != null && approach.solarTrend() != null) {
            for (SolarCloudSlot s : approach.solarTrend().slots()) {
                int low = s.hoursBeforeEvent() == 0 ? f.cone() : f.trend()[3 - s.hoursBeforeEvent()];
                slots.add(new SolarCloudSlot(s.hoursBeforeEvent(), low, s.midCloudPercent(), s.highCloudPercent()));
            }
        }
        UpwindCloudSample upwind = f.upwind() == null || approach == null || approach.upwindSample() == null ? null
                : new UpwindCloudSample(approach.upwindSample().distanceKm(),
                        approach.upwindSample().windFromBearing(), f.upwind()[0], f.upwind()[1]);
        return new BlendedCloud(f.cone(), f.far(), new SolarCloudTrend(slots), upwind);
    }

    private static StarCheckRewrite.Blend figures(Figures f) {
        int[] t = f.trend();
        return new StarCheckRewrite.Blend(f.cone(), f.far(), t == null ? null : t[0], t == null ? null : t[1],
                t == null ? null : t[2], f.upwind() == null ? null : f.upwind()[0],
                f.upwind() == null ? null : f.upwind()[1]);
    }

    /** Asserts the round trip and the equivalence with the app's swap; returns the rewritten message. */
    private static String assertAsTheApp(Figures today, Figures blend, int solarMid, int[] mid, int[] high,
            boolean approach, ForecastStability stability) {
        AtmosphericData before = data(today, solarMid, mid, high, approach, stability);
        String message = BUILDER.buildUserMessage(before);
        assertThat(StarCheckRewrite.rewriteWithOwn(message)).isEqualTo(message);
        AtmosphericData after = LowCloudBlendStep.swap(before, blendOf(blend, before), null);
        String rewritten = StarCheckRewrite.rewrite(message, figures(blend));
        assertThat(rewritten).isEqualTo(BUILDER.buildUserMessage(after));
        return rewritten;
    }

    private static final int[] FLAT = {10, 10, 10};
    private static final int[] MID = {40, 40, 40, 40};

    private static String rewrittenTo(int cone, Integer far, int[] trend, int[] upwind, int[] mid, int[] high) {
        Figures today = new Figures(20, 10, FLAT, new int[] {5, 5});
        return assertAsTheApp(today, new Figures(cone, far, trend, upwind), 40, mid, high, true, null);
    }

    @Test
    @DisplayName("BLOCKED follows the cone at 60/61, and a thin strip removes it")
    void blocked() {
        int[] up = {5, 5};
        assertThat(rewrittenTo(60, 60, FLAT, up, MID, MID)).doesNotContain("[BLOCKED");
        assertThat(rewrittenTo(61, 60, FLAT, up, MID, MID)).contains("[BLOCKED");
        assertThat(rewrittenTo(61, 31, FLAT, up, MID, MID)).doesNotContain("[BLOCKED").contains("[THIN STRIP");
        assertThat(rewrittenTo(61, 32, FLAT, up, MID, MID)).contains("[BLOCKED").doesNotContain("[THIN STRIP");
    }

    @Test
    @DisplayName("THIN STRIP and FAR CORRIDOR at near 49/50 and a drop of 29/30")
    void thinStripAndFarCorridor() {
        int[] up = {5, 5};
        assertThat(rewrittenTo(49, 10, FLAT, up, MID, MID)).doesNotContain("THIN STRIP", "FAR CORRIDOR");
        assertThat(rewrittenTo(50, 20, FLAT, up, MID, MID)).contains("[THIN STRIP");
        assertThat(rewrittenTo(50, 21, FLAT, up, MID, MID)).doesNotContain("THIN STRIP", "FAR CORRIDOR");
        assertThat(rewrittenTo(50, 50, FLAT, up, MID, MID)).contains("[FAR CORRIDOR ALSO CLOUDY");
        assertThat(rewrittenTo(80, 49, FLAT, up, MID, MID)).contains("[THIN STRIP");
    }

    @Test
    @DisplayName("BUILDING at a rise of 19/20, its thin-strip form, and the combined signal at upwind 59/60")
    void buildingAndCombinedSignal() {
        assertThat(rewrittenTo(29, 10, FLAT, new int[] {60, 5}, MID, MID)).doesNotContain("[BUILDING", "COMBINED");
        assertThat(rewrittenTo(30, 10, FLAT, new int[] {59, 5}, MID, MID))
                .contains("[BUILDING]").doesNotContain("COMBINED");
        assertThat(rewrittenTo(30, 10, FLAT, new int[] {60, 5}, MID, MID))
                .contains("[BUILDING]", "COMBINED APPROACH SIGNAL");
        assertThat(rewrittenTo(60, 20, FLAT, new int[] {90, 5}, MID, MID))
                .contains("[BUILDING — but THIN STRIP CONFIRMED").doesNotContain("COMBINED");
    }

    @Test
    @DisplayName("CLEARING at a drop of 19/20 and the canvas floor and collapse limits")
    void clearing() {
        int[] up = {5, 5};
        assertThat(rewrittenTo(10, 10, new int[] {29, 20, 15}, up, MID, MID)).doesNotContain("[CLEARING");
        assertThat(rewrittenTo(10, 10, new int[] {30, 20, 15}, up, MID, MID)).contains("[CLEARING");
        int[] floor = {24, 24, 24, 24};
        assertThat(rewrittenTo(10, 10, new int[] {60, 20, 15}, up, floor, floor)).doesNotContain("[CLEARING");
        int[] falling = {60, 50, 45, 40};
        int[] none = {0, 0, 0, 0};
        assertThat(rewrittenTo(10, 10, new int[] {60, 20, 15}, up, falling, none)).doesNotContain("[CLEARING");
        assertThat(rewrittenTo(10, 10, new int[] {60, 20, 15}, up, null, null))
                .contains("low cloud trend (113km)").doesNotContain("[CLEARING");
    }

    @Test
    @DisplayName("a missing blended upwind drops the line; a missing today upwind or block adds nothing")
    void upwindAndBlock() {
        Figures withUp = new Figures(20, 10, FLAT, new int[] {70, 60});
        Figures noUp = new Figures(70, 60, FLAT, null);
        assertThat(assertAsTheApp(withUp, noUp, 40, MID, MID, true, null)).doesNotContain("Upwind sample");
        assertThat(assertAsTheApp(noUp, withUp, 40, MID, MID, true, null)).doesNotContain("Upwind sample");
        assertThat(assertAsTheApp(withUp, noUp, 40, MID, MID, false, null)).doesNotContain("CLOUD APPROACH RISK");
        Figures bare = new Figures(20, 10, null, null);
        assertAsTheApp(bare, new Figures(70, 10, null, null), 40, null, null, true, null);
        assertThat(assertAsTheApp(new Figures(20, null, FLAT, null), new Figures(70, 60, FLAT, null), 90, MID, MID,
                true, ForecastStability.UNSETTLED))
                .contains("Beyond horizon", "THICK MID CLOUD", "FORECAST RELIABILITY");
    }

    @Test
    @DisplayName("4000 random pairs of figures rewrite exactly as the app would build them")
    void random() {
        Random random = new Random(20270101);
        for (int i = 0; i < 4000; i++) {
            Figures today = randomFigures(random);
            Figures blend = randomFigures(random);
            if (today.trend() != null && blend.trend() == null) {
                blend = new Figures(blend.cone(), blend.far(), new int[] {pick(random), pick(random), pick(random)},
                        blend.upwind());
            }
            boolean canvas = random.nextBoolean();
            assertAsTheApp(today, new Figures(blend.cone(), blend.far() == null ? 0 : blend.far(), blend.trend(),
                            blend.upwind()), pick(random), canvas ? four(random) : null,
                    canvas ? four(random) : null, random.nextInt(8) > 0,
                    random.nextBoolean() ? null : ForecastStability.TRANSITIONAL);
        }
    }

    @Test
    @DisplayName("the coastal message with its storm surge block keeps everything after the sun side")
    void coastalSurge() {
        Figures today = new Figures(20, 10, FLAT, new int[] {5, 5});
        AtmosphericData before = data(today, 40, MID, MID, true, ForecastStability.UNSETTLED);
        StormSurgeBreakdown surge = new StormSurgeBreakdown(0.3, 0.2, 0.5, 990, 15, 90, 0.9, TideRiskLevel.HIGH, "x");
        CoastalPromptBuilder coastal = new CoastalPromptBuilder();
        String message = coastal.buildUserMessage(before, surge, 4.5, 4.0);
        assertThat(message).contains("STORM SURGE");
        Figures blend = new Figures(70, 65, new int[] {10, 20, 40}, new int[] {80, 70});
        String expected = coastal.buildUserMessage(
                LowCloudBlendStep.swap(before, blendOf(blend, before), null), surge, 4.5, 4.0);
        assertThat(StarCheckRewrite.rewrite(message, figures(blend))).isEqualTo(expected);
    }

    @Test
    @DisplayName("a trend hour with no blended figure, or a message with no directional block, is refused")
    void refusals() {
        String message = BUILDER.buildUserMessage(
                data(new Figures(20, 10, FLAT, null), 40, MID, MID, true, null));
        assertThatThrownBy(() -> StarCheckRewrite.rewrite(message,
                new StarCheckRewrite.Blend(30, 30, null, 1, 1, null, null)))
                .hasMessageContaining("T-3h");
        assertThatThrownBy(() -> StarCheckRewrite.parse("Location: x"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    private static int pick(Random random) {
        int[] edges = {0, 19, 20, 24, 25, 29, 30, 31, 49, 50, 51, 59, 60, 61, 79, 80, 81, 100};
        return random.nextBoolean() ? edges[random.nextInt(edges.length)] : random.nextInt(101);
    }

    private static int[] four(Random random) {
        return new int[] {pick(random), pick(random), pick(random), pick(random)};
    }

    private static Figures randomFigures(Random random) {
        return new Figures(pick(random), random.nextInt(6) == 0 ? null : pick(random),
                random.nextInt(8) == 0 ? null : new int[] {pick(random), pick(random), pick(random)},
                random.nextInt(4) == 0 ? null : new int[] {pick(random), pick(random)});
    }
}
