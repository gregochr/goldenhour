package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.CostProperties;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.model.TokenUsage;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link CostCalculator}.
 */
class CostCalculatorTest {

    private CostCalculator calculator() {
        return new CostCalculator(new CostProperties());
    }

    // --- Token-based micro-dollar tests ---

    @Test
    @DisplayName("calculateCostMicroDollars() for Haiku: 500 input tokens = 500 µ$")
    void calculateCostMicroDollars_haiku_inputTokens() {
        TokenUsage usage = new TokenUsage(500, 0, 0, 0);
        long cost = calculator().calculateCostMicroDollars(EvaluationModel.HAIKU, usage);
        // 500 tokens * $1.00/MTok = 500 µ$
        assertThat(cost).isEqualTo(500);
    }

    @Test
    @DisplayName("calculateCostMicroDollars() for Haiku: 100 output tokens = 500 µ$")
    void calculateCostMicroDollars_haiku_outputTokens() {
        TokenUsage usage = new TokenUsage(0, 100, 0, 0);
        long cost = calculator().calculateCostMicroDollars(EvaluationModel.HAIKU, usage);
        // 100 tokens * $5.00/MTok = 500 µ$
        assertThat(cost).isEqualTo(500);
    }

    @Test
    @DisplayName("calculateCostMicroDollars() for Opus: mixed tokens")
    void calculateCostMicroDollars_opus_mixedTokens() {
        TokenUsage usage = new TokenUsage(1000, 100, 500, 200);
        long cost = calculator().calculateCostMicroDollars(EvaluationModel.OPUS, usage);
        // Input: 1000 * 5.00 = 5000
        // Output: 100 * 25.00 = 2500
        // Cache write: 500 * 6.25 = 3125
        // Cache read: 200 * 0.50 = 100
        // Total: 10725
        assertThat(cost).isEqualTo(10725);
    }

    @Test
    @DisplayName("calculateCostMicroDollars() for Sonnet 5.5: mixed tokens at its own rates")
    void calculateCostMicroDollars_sonnet55_mixedTokens() {
        TokenUsage usage = new TokenUsage(1000, 100, 500, 200);
        long cost = calculator().calculateCostMicroDollars(EvaluationModel.SONNET_55, usage);
        // Input: 1000 * 2.00 = 2000
        // Output: 100 * 10.00 = 1000
        // Cache write (5m): 500 * 2.50 = 1250
        // Cache read: 200 * 0.10 = 20
        // Total: 4270
        assertThat(cost).isEqualTo(4270);
    }

    @Test
    @DisplayName("calculateCostMicroDollars() for Sonnet 5.5 via batch: half of 4270 = 2135")
    void calculateCostMicroDollars_sonnet55_batch() {
        TokenUsage usage = new TokenUsage(1000, 100, 500, 200);
        long cost = calculator().calculateCostMicroDollars(EvaluationModel.SONNET_55, usage, true);
        assertThat(cost).isEqualTo(2135);
    }

    @Test
    @DisplayName("Sonnet 5.5 cache reads are $0.10 per million tokens, by default and in the example config")
    void sonnet55_cacheReadRate() throws java.io.IOException {
        assertThat(new com.gregochr.goldenhour.config.CostProperties().getSonnet55CacheReadUsdPerMtok())
                .isEqualTo(0.10);
        assertThat(java.nio.file.Files.readString(
                java.nio.file.Path.of("src/main/resources/application-example.yml")))
                .containsPattern("sonnet55-cache-read-usd-per-mtok: 0\\.10\\b");
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.SONNET_55,
                new TokenUsage(0, 0, 0, 1_000_000))).isEqualTo(100_000);
    }

    @Test
    @DisplayName("Sonnet 5.6 is priced at the Sonnet 5.5 rates, standard and batch")
    void calculateCostMicroDollars_sonnet56_sharesSonnet55Rates() {
        TokenUsage usage = new TokenUsage(1000, 100, 500, 200);
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.SONNET_56, usage)).isEqualTo(4270);
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.SONNET_56, usage, true))
                .isEqualTo(2135);
    }

    @Test
    @DisplayName("calculateCostMicroDollars() for Haiku 5.5: mixed tokens at its own rates")
    void calculateCostMicroDollars_haiku55_mixedTokens() {
        TokenUsage usage = new TokenUsage(1000, 100, 500, 200);
        long cost = calculator().calculateCostMicroDollars(EvaluationModel.HAIKU_55, usage);
        // Input 1000 * 0.10 = 100, output 100 * 0.50 = 50, 5m cache write 500 * 0.125 = 62.5,
        // cache read 200 * 0.01 = 2: total 214.5, rounded
        assertThat(cost).isBetween(214L, 215L);
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.HAIKU_55, usage, true))
                .isBetween(107L, 108L);
    }

    @Test
    @DisplayName("calculateCostMicroDollars() for Sonnet 4.6 is unchanged by the 5.5 tier")
    void calculateCostMicroDollars_sonnet46_unchanged() {
        TokenUsage usage = new TokenUsage(1000, 100, 500, 200);
        // 3000 + 1500 + 1875 + 60
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.SONNET, usage))
                .isEqualTo(6435);
    }

    @Test
    @DisplayName("calculateCostMicroDollars() for Sonnet: cache write tokens")
    void calculateCostMicroDollars_sonnet_cacheWriteTokens() {
        TokenUsage usage = new TokenUsage(0, 0, 1000, 0);
        long cost = calculator().calculateCostMicroDollars(EvaluationModel.SONNET, usage);
        // 1000 tokens * $3.75/MTok = 3750 µ$
        assertThat(cost).isEqualTo(3750);
    }

    @Test
    @DisplayName("calculateCostMicroDollars() for Haiku: cache read tokens")
    void calculateCostMicroDollars_haiku_cacheReadTokens() {
        TokenUsage usage = new TokenUsage(0, 0, 0, 1000);
        long cost = calculator().calculateCostMicroDollars(EvaluationModel.HAIKU, usage);
        // 1000 tokens * $0.10/MTok = 100 µ$
        assertThat(cost).isEqualTo(100);
    }

    @Test
    @DisplayName("calculateCostMicroDollars() with batch flag halves cost")
    void calculateCostMicroDollars_batch_halvesCost() {
        TokenUsage usage = new TokenUsage(1000, 0, 0, 0);
        long normalCost = calculator().calculateCostMicroDollars(EvaluationModel.HAIKU, usage, false);
        long batchCost = calculator().calculateCostMicroDollars(EvaluationModel.HAIKU, usage, true);
        assertThat(batchCost).isEqualTo(normalCost / 2);
    }

    @Test
    @DisplayName("calculateCostMicroDollars() returns 0 for EMPTY usage")
    void calculateCostMicroDollars_empty_returnsZero() {
        long cost = calculator().calculateCostMicroDollars(EvaluationModel.SONNET, TokenUsage.EMPTY);
        assertThat(cost).isZero();
    }

    @Test
    @DisplayName("calculateCostMicroDollars() returns 0 for null usage")
    void calculateCostMicroDollars_nullUsage_returnsZero() {
        long cost = calculator().calculateCostMicroDollars(EvaluationModel.SONNET, null);
        assertThat(cost).isZero();
    }

    @Test
    @DisplayName("calculateCostMicroDollars() returns 0 for null model")
    void calculateCostMicroDollars_nullModel_returnsZero() {
        long cost = calculator().calculateCostMicroDollars(null, new TokenUsage(100, 50, 0, 0));
        assertThat(cost).isZero();
    }

    // --- Flat cost micro-dollar tests ---

    @Test
    @DisplayName("calculateFlatCostMicroDollars() for WorldTides returns configured value")
    void calculateFlatCostMicroDollars_worldTides() {
        assertThat(calculator().calculateFlatCostMicroDollars(ServiceName.WORLD_TIDES))
                .isEqualTo(3000);
    }

    @Test
    @DisplayName("calculateFlatCostMicroDollars() for OpenMeteo returns 0")
    void calculateFlatCostMicroDollars_openMeteo() {
        assertThat(calculator().calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_FORECAST)).isZero();
        assertThat(calculator().calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_AIR_QUALITY)).isZero();
    }

    @Test
    @DisplayName("calculateFlatCostMicroDollars() for LIGHT_POLLUTION returns 0 (free API)")
    void calculateFlatCostMicroDollars_lightPollution_returnsZero() {
        assertThat(calculator().calculateFlatCostMicroDollars(ServiceName.LIGHT_POLLUTION)).isZero();
    }

    // --- Extended thinking variant cost tests ---

    @Test
    @DisplayName("SONNET_ET input tokens billed at Sonnet rate: 1000 tokens = 3000 µ$")
    void calculateCostMicroDollars_sonnetEt_inputUsesSonnetRate() {
        // SONNET rate = $3.00/MTok; 1000 tokens * 3.00 = 3000 µ$
        TokenUsage usage = new TokenUsage(1000, 0, 0, 0);
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.SONNET_ET, usage))
                .isEqualTo(3000);
    }

    @Test
    @DisplayName("SONNET_ET output tokens billed at Sonnet rate: 100 tokens = 1500 µ$")
    void calculateCostMicroDollars_sonnetEt_outputUsesSonnetRate() {
        // SONNET rate = $15.00/MTok; 100 tokens * 15.00 = 1500 µ$
        TokenUsage usage = new TokenUsage(0, 100, 0, 0);
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.SONNET_ET, usage))
                .isEqualTo(1500);
    }

    @Test
    @DisplayName("SONNET_ET cache write billed at Sonnet rate: 1000 tokens = 3750 µ$")
    void calculateCostMicroDollars_sonnetEt_cacheWriteUsesSonnetRate() {
        // SONNET rate = $3.75/MTok; 1000 tokens * 3.75 = 3750 µ$
        TokenUsage usage = new TokenUsage(0, 0, 1000, 0);
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.SONNET_ET, usage))
                .isEqualTo(3750);
    }

    @Test
    @DisplayName("OPUS_ET input tokens billed at Opus rate: 1000 tokens = 5000 µ$")
    void calculateCostMicroDollars_opusEt_inputUsesOpusRate() {
        // OPUS rate = $5.00/MTok; 1000 tokens * 5.00 = 5000 µ$
        TokenUsage usage = new TokenUsage(1000, 0, 0, 0);
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.OPUS_ET, usage))
                .isEqualTo(5000);
    }

    @Test
    @DisplayName("OPUS_ET output tokens billed at Opus rate: 100 tokens = 2500 µ$")
    void calculateCostMicroDollars_opusEt_outputUsesOpusRate() {
        // OPUS rate = $25.00/MTok; 100 tokens * 25.00 = 2500 µ$
        TokenUsage usage = new TokenUsage(0, 100, 0, 0);
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.OPUS_ET, usage))
                .isEqualTo(2500);
    }

    @Test
    @DisplayName("OPUS_ET cache write billed at Opus rate: 1000 tokens = 6250 µ$")
    void calculateCostMicroDollars_opusEt_cacheWriteUsesOpusRate() {
        // OPUS rate = $6.25/MTok; 1000 tokens * 6.25 = 6250 µ$
        TokenUsage usage = new TokenUsage(0, 0, 1000, 0);
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.OPUS_ET, usage))
                .isEqualTo(6250);
    }

    @Test
    @DisplayName("SONNET_ET and SONNET produce identical costs for the same usage")
    void calculateCostMicroDollars_sonnetEt_matchesSonnet() {
        TokenUsage usage = new TokenUsage(500, 200, 100, 50);
        long sonnetCost = calculator().calculateCostMicroDollars(EvaluationModel.SONNET, usage);
        long sonnetEtCost = calculator().calculateCostMicroDollars(EvaluationModel.SONNET_ET, usage);
        assertThat(sonnetEtCost).isEqualTo(sonnetCost);
    }

    @Test
    @DisplayName("OPUS_ET and OPUS produce identical costs for the same usage")
    void calculateCostMicroDollars_opusEt_matchesOpus() {
        TokenUsage usage = new TokenUsage(500, 200, 100, 50);
        long opusCost = calculator().calculateCostMicroDollars(EvaluationModel.OPUS, usage);
        long opusEtCost = calculator().calculateCostMicroDollars(EvaluationModel.OPUS_ET, usage);
        assertThat(opusEtCost).isEqualTo(opusCost);
    }

    @Test
    @DisplayName("SONNET_ET is distinctly more expensive than HAIKU for the same output tokens")
    void calculateCostMicroDollars_sonnetEt_moreExpensiveThanHaiku() {
        // Sanity: thinking tokens billed at output rate — ET should cost more than Haiku
        TokenUsage usage = new TokenUsage(0, 1000, 0, 0);
        long haikuCost = calculator().calculateCostMicroDollars(EvaluationModel.HAIKU, usage);
        long sonnetEtCost = calculator().calculateCostMicroDollars(EvaluationModel.SONNET_ET, usage);
        assertThat(sonnetEtCost).isGreaterThan(haikuCost);
    }

    @Test
    @DisplayName("the free WILDLIFE model costs nothing whatever tokens it uses, batch or not")
    void calculateCostMicroDollars_freeModel_costsNothing() {
        TokenUsage usage = new TokenUsage(1000, 100, 500, 200, 300);

        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.WILDLIFE, usage)).isZero();
        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.WILDLIFE, usage, true)).isZero();
    }

    @Test
    @DisplayName("every Open-Meteo service costs the configured flat figure; Anthropic is not flat-priced")
    void calculateFlatCostMicroDollars_allOpenMeteoServicesAndAnthropic() {
        CostProperties properties = new CostProperties();
        properties.setOpenMeteoMicroDollars(7);
        CostCalculator priced = new CostCalculator(properties);

        assertThat(priced.calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_FORECAST)).isEqualTo(7);
        assertThat(priced.calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_AIR_QUALITY)).isEqualTo(7);
        assertThat(priced.calculateFlatCostMicroDollars(ServiceName.OPEN_METEO_MARINE)).isEqualTo(7);
        assertThat(priced.calculateFlatCostMicroDollars(ServiceName.ANTHROPIC)).isZero();
    }

    @Test
    @DisplayName("a 1-hour cache-write figure larger than the total is clamped to the total")
    void calculateCostMicroDollars_oneHourLargerThanTotal_isClamped() {
        // 1000 written, 5000 claimed as 1-hour: priced as 1000 at the 1-hour Haiku rate ($2.00) = 2000
        TokenUsage usage = new TokenUsage(0, 0, 1000, 0, 5000);

        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.HAIKU, usage)).isEqualTo(2000);
    }

    @Test
    @DisplayName("negative cache-write figures price as zero rather than crediting the caller")
    void calculateCostMicroDollars_negativeCacheWrites_priceAsZero() {
        TokenUsage usage = new TokenUsage(0, 0, -500, 0, -100);

        assertThat(calculator().calculateCostMicroDollars(EvaluationModel.HAIKU, usage)).isZero();
    }
}
