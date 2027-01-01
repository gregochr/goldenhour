package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.CostProperties;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.model.TokenUsage;
import org.springframework.stereotype.Service;

/**
 * Calculates operational costs for external API calls.
 *
 * <p>All calculations return costs in micro-dollars (1 dollar = 1,000,000 µ$), derived from
 * actual token usage for Anthropic calls and flat per-call rates for other services.
 */
@Service
public class CostCalculator {

    private final CostProperties costProperties;

    /**
     * Constructs a {@code CostCalculator}.
     *
     * @param costProperties cost configuration from {@code application.yml}
     */
    public CostCalculator(CostProperties costProperties) {
        this.costProperties = costProperties;
    }

    /**
     * Calculates cost from actual token usage in micro-dollars.
     *
     * @param model   the Anthropic model used
     * @param usage   token counts from the API response
     * @param isBatch whether this was a batch API call (50% discount)
     * @return cost in micro-dollars
     */
    public long calculateCostMicroDollars(EvaluationModel model, TokenUsage usage, boolean isBatch) {
        if (usage == null || model == null) {
            return 0;
        }
        ModelRates rates = ratesFor(model);
        long cost = microDollarsForTokens(usage.inputTokens(), rates.inputUsdPerMtok())
                + microDollarsForTokens(usage.outputTokens(), rates.outputUsdPerMtok())
                + cacheWriteMicroDollars(rates, usage)
                + microDollarsForTokens(usage.cacheReadInputTokens(), rates.cacheReadUsdPerMtok());
        return isBatch ? cost / 2 : cost;
    }

    /**
     * Calculates cost from actual token usage in micro-dollars (non-batch).
     *
     * @param model the Anthropic model used
     * @param usage token counts from the API response
     * @return cost in micro-dollars
     */
    public long calculateCostMicroDollars(EvaluationModel model, TokenUsage usage) {
        return calculateCostMicroDollars(model, usage, false);
    }

    /**
     * The per-million-token USD rates a model is priced at, a read-only snapshot of what
     * {@link #calculateCostMicroDollars} uses.
     *
     * @param inputUsdPerMtok         standard input
     * @param outputUsdPerMtok        output
     * @param cacheWriteUsdPerMtok    cache writes with the 5-minute lifetime
     * @param cacheWrite1hUsdPerMtok  cache writes with the 1-hour lifetime
     * @param cacheReadUsdPerMtok     cache reads
     */
    public record ModelRates(double inputUsdPerMtok, double outputUsdPerMtok, double cacheWriteUsdPerMtok,
            double cacheWrite1hUsdPerMtok, double cacheReadUsdPerMtok) {
    }

    /**
     * Reads the rates a model is priced at: the one place a pricing tier is turned into rates, used
     * by the cost calculation itself.
     *
     * @param model the Anthropic model
     * @return its five per-million-token rates (all zero for a free model)
     */
    public ModelRates ratesFor(EvaluationModel model) {
        return switch (model.pricingTier()) {
            case HAIKU -> new ModelRates(costProperties.getHaikuInputUsdPerMtok(),
                    costProperties.getHaikuOutputUsdPerMtok(),
                    costProperties.getHaikuCacheWriteUsdPerMtok(),
                    costProperties.getHaikuCacheWrite1hUsdPerMtok(),
                    costProperties.getHaikuCacheReadUsdPerMtok());
            case SONNET -> new ModelRates(costProperties.getSonnetInputUsdPerMtok(),
                    costProperties.getSonnetOutputUsdPerMtok(),
                    costProperties.getSonnetCacheWriteUsdPerMtok(),
                    costProperties.getSonnetCacheWrite1hUsdPerMtok(),
                    costProperties.getSonnetCacheReadUsdPerMtok());
            case SONNET_55 -> new ModelRates(costProperties.getSonnet55InputUsdPerMtok(),
                    costProperties.getSonnet55OutputUsdPerMtok(),
                    costProperties.getSonnet55CacheWriteUsdPerMtok(),
                    costProperties.getSonnet55CacheWrite1hUsdPerMtok(),
                    costProperties.getSonnet55CacheReadUsdPerMtok());
            case HAIKU_55 -> new ModelRates(costProperties.getHaiku55InputUsdPerMtok(),
                    costProperties.getHaiku55OutputUsdPerMtok(),
                    costProperties.getHaiku55CacheWriteUsdPerMtok(),
                    costProperties.getHaiku55CacheWrite1hUsdPerMtok(),
                    costProperties.getHaiku55CacheReadUsdPerMtok());
            case OPUS -> new ModelRates(costProperties.getOpusInputUsdPerMtok(),
                    costProperties.getOpusOutputUsdPerMtok(),
                    costProperties.getOpusCacheWriteUsdPerMtok(),
                    costProperties.getOpusCacheWrite1hUsdPerMtok(),
                    costProperties.getOpusCacheReadUsdPerMtok());
            case FREE -> new ModelRates(0.0, 0.0, 0.0, 0.0, 0.0);
        };
    }

    /**
     * Calculates flat cost for non-Anthropic services in micro-dollars.
     *
     * @param service the external service
     * @return cost in micro-dollars
     */
    public long calculateFlatCostMicroDollars(ServiceName service) {
        return switch (service) {
            case WORLD_TIDES -> costProperties.getWorldTidesMicroDollars();
            case OPEN_METEO_FORECAST, OPEN_METEO_AIR_QUALITY, OPEN_METEO_MARINE ->
                    costProperties.getOpenMeteoMicroDollars();
            case ANTHROPIC -> 0;
            case LIGHT_POLLUTION -> 0L;
        };
    }

    /**
     * Prices a metered call from the credit count the provider reported.
     *
     * <p>Only WorldTides is credit-metered; every other non-Anthropic service is flat or free, so
     * they fall through to {@link #calculateFlatCostMicroDollars}. A null credit count also falls
     * through, which is deliberate — a call whose credits are unknown is not a free call, and
     * returning zero would quietly under-count every error path.
     *
     * @param service the external service
     * @param credits credits the provider reported billing, or null if it did not report any
     * @return cost in micro-dollars
     */
    public long calculateMeteredCostMicroDollars(ServiceName service, Integer credits) {
        if (service != ServiceName.WORLD_TIDES || credits == null || credits <= 0) {
            return calculateFlatCostMicroDollars(service);
        }
        return credits * costProperties.getWorldTidesMicroDollarsPerCredit();
    }

    /**
     * Prices cache writes by lifetime: the 1-hour portion at the 1-hour rate (2x input), the
     * remainder at the 5-minute rate (1.25x input). The 1-hour portion is clamped into the total
     * so a malformed breakdown can never price more tokens than were written.
     */
    private long cacheWriteMicroDollars(ModelRates rates, TokenUsage usage) {
        long total = Math.max(0, usage.cacheCreationInputTokens());
        long oneHour = Math.max(0, Math.min(usage.cacheCreationOneHourTokens(), total));
        return microDollarsForTokens(oneHour, rates.cacheWrite1hUsdPerMtok())
                + microDollarsForTokens(total - oneHour, rates.cacheWriteUsdPerMtok());
    }

    private long microDollarsForTokens(long tokens, double usdPerMTok) {
        return Math.round((double) tokens * usdPerMTok);
    }
}
