package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.MistTrend;
import com.gregochr.goldenhour.model.SolarCloudTrend;
import com.gregochr.goldenhour.model.UpwindCloudSample;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Copt Hill, 2 December 2026, SUNSET 15:43:10 UTC, a cloudless sky: the inputs production sent for
 * {@code forecast_evaluation} id 199369 (Sonnet 5.5, batch near-term run of 2026-12-02 13:23 UTC),
 * shared by the {@link CoptHillCloudlessPromptFidelityTest} and the Sky Eval fixture check in
 * {@link SkyRatingEvalPortedFixtureFidelityTest}, so the numbers live in exactly one place.
 *
 * <p>The stored prompt was captured after the user-message trims, so unlike Steel Rigg's it is compared
 * as stored: {@link PromptTrims#apply} would fail on it (nothing left to trim).
 */
final class CoptHillCloudlessFixture {

    private static final String STORED_PROMPT_RESOURCE =
            "/prompt-regression/copt-hill-2026-12-02-sunset.txt";

    private CoptHillCloudlessFixture() {
    }

    /**
     * Builds the atmospheric data of the production request. Copt Hill is inland, so there is no tide
     * and no surge: the non-coastal prompt builder is selected exactly as the batch pipeline selects it.
     *
     * @return the atmospheric data for Copt Hill's 2 Dec 2026 sunset
     */
    static AtmosphericData atmosphericData() {
        return TestAtmosphericData.builder()
                .locationName("Copt Hill")
                .targetType(TargetType.SUNSET)
                .solarEventTime(LocalDateTime.of(2026, 12, 2, 15, 43, 10))
                .lowCloud(0)
                .midCloud(0)
                .highCloud(0)
                .visibility(16040)
                .windSpeed(new BigDecimal("1.90"))
                .windDirection(308)
                .precipitation(new BigDecimal("0.00"))
                .humidity(82)
                .weatherCode(0)
                .boundaryLayerHeight(220)
                .shortwaveRadiation(new BigDecimal("0"))
                .pm25(new BigDecimal("3.50"))
                .dust(new BigDecimal("0.00"))
                .aod(new BigDecimal("0.030"))
                .temperature(5.6)
                .dewPoint(2.8)
                .directionalCloud(new DirectionalCloudData(
                        0, 0, 4,         // solar horizon: Low 0%, Mid 0%, High 4%
                        0, 0, 0,         // antisolar horizon: Low 0%, Mid 0%, High 0%
                        74))             // far solar (226km): Low 74%
                .cloudApproach(new CloudApproachData(
                        new SolarCloudTrend(List.of(
                                new SolarCloudTrend.SolarCloudSlot(3, 0, 33, 100),
                                new SolarCloudTrend.SolarCloudSlot(2, 0, 0, 75),
                                new SolarCloudTrend.SolarCloudSlot(1, 0, 0, 57),
                                new SolarCloudTrend.SolarCloudSlot(0, 0, 0, 4))),
                        new UpwindCloudSample(15, 308, 0, 0)))
                .mistTrend(new MistTrend(List.of(
                        new MistTrend.MistSlot(-3, 20600, 3.2, 6.9),
                        new MistTrend.MistSlot(-2, 21140, 2.5, 7.0),
                        new MistTrend.MistSlot(-1, 20480, 2.5, 6.8),
                        new MistTrend.MistSlot(0, 16040, 2.8, 5.6),
                        new MistTrend.MistSlot(1, 13300, 2.2, 4.2),
                        new MistTrend.MistSlot(2, 13240, 1.8, 3.5))))
                .build();
    }

    /**
     * Builds the user message exactly as the batch pipeline does for an inland location: the plain
     * builder, since there is no tide (and so no surge).
     *
     * @param data the atmospheric data
     * @return the user message
     */
    static String userMessage(AtmosphericData data) {
        PromptBuilder builder = data.tide() != null ? new CoastalPromptBuilder() : new PromptBuilder();
        return builder.buildUserMessage(data);
    }

    /**
     * Loads the user message production sent for record 199369, verbatim.
     *
     * @return the stored prompt text
     */
    static String storedProductionPrompt() {
        try (InputStream in = CoptHillCloudlessFixture.class.getResourceAsStream(STORED_PROMPT_RESOURCE)) {
            if (in == null) {
                throw new IllegalStateException("Missing test resource " + STORED_PROMPT_RESOURCE);
            }
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException("Cannot read " + STORED_PROMPT_RESOURCE, e);
        }
    }
}
