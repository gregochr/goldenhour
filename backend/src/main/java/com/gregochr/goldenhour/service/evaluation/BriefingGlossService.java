package com.gregochr.goldenhour.service.evaluation;

import com.anthropic.models.messages.ContentBlock;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.TextBlock;
import com.anthropic.models.messages.TextBlockParam;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.service.BriefingRatingStats;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.service.EvaluationFailure;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.SlotCloud;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Generates Claude-authored one-line glosses for briefing regions that have at least
 * one slot.
 *
 * <p>After the briefing triage builds the day → event → region hierarchy, this service
 * enriches each region with a short (~10 word) explanation. The model is told the verdict
 * readers see beside the text ({@link BriefingRegion#displayVerdict()}), never the weather
 * screen's, so the two agree. When the ratings set that verdict the input carries the rating
 * statistics; when they did not, it carries the screen's GO and MARGINAL counts instead.
 * Every region with a slot is glossed, stood down or not; a region with none is skipped
 * (gloss left null).
 *
 * <p>Calls are made in parallel using virtual threads with a concurrency cap. Each call
 * is individually error-handled — a failed gloss never blocks the briefing.
 */
@Service
public class BriefingGlossService {

    private static final Logger LOG = LoggerFactory.getLogger(BriefingGlossService.class);

    /** Maximum response tokens — headline + detail JSON needs more than a single phrase. */
    private static final int MAX_TOKENS = 256;

    /**
     * Version of everything that turns the model's output into the stored gloss. It is part of the
     * reuse key, so <b>bump it whenever the post-processing changes</b>: {@code sanitizeBrand},
     * {@code truncateToWords(7)}, the leaked-input drop ({@link #LEAKED_INPUT_TOKEN} and
     * {@code withoutLeakedInputToken}), the JSON-parse fallback — or anything else between the raw
     * response and the headline and detail that are kept. A change to {@code SYSTEM_PROMPT}, the
     * model setting or the user message needs no bump: those are hashed into the key directly.
     */
    static final String GLOSS_VERSION = "3";

    /** Maximum concurrent Haiku calls. */
    private static final int MAX_CONCURRENCY = 10;

    /**
     * The multi-word camelCase keys {@code buildUserMessage} writes into the model input. If the
     * model echoes one into the prose it is a leak, and the affected half is dropped. A new
     * {@code node.put} key of that shape must be added here. Single-word keys (region, event, date,
     * verdict) are ordinary English and deliberately absent. The verdict codes are listed too,
     * matched case-sensitively as whole words, so "maybe", "Awaiting" and "stand down" survive.
     */
    private static final Pattern LEAKED_INPUT_TOKEN = Pattern.compile(
            "\\b(cloudLow|cloudMid|cloudHigh|clearAllLayers|buildingTrend|tideAlignedCount|hasKingTide"
                    + "|hasSpringTide|coastalLocationCount|goCount|marginalCount|totalLocations"
                    + "|claudeRatedCount|claudeHighRatedCount|claudeMediumRatedCount|claudeAverageRating"
                    + "|claudeCoverageRatio|lowCoverage|cloudSampledOnHorizons"
                    + "|WORTH_IT|STAND_DOWN|UNRATED|AWAITING|MAYBE)\\b");

    /**
     * The average rating above which the prompt invites optimistic language.
     */
    static final double OPTIMISTIC_AVERAGE_RATING = 3.5;

    /** A strict majority needs more than this share of the median source slots. */
    private static final int MAJORITY_DIVISOR = 2;

    private static final String SYSTEM_PROMPT = """
            You are a photography forecast assistant. Given weather and tide data for a \
            region at a sunrise or sunset, respond with a JSON object containing two fields:
            {"headline": "...", "detail": "..."}
            HEADLINE rules:
            - 7 words maximum. Count every word before responding.
            - Write a COMPLETE thought that makes sense on its own.
            - Do NOT start a sentence you cannot finish in 7 words.
            - If your first attempt is too long, rewrite from scratch — do not truncate a longer sentence.
            - No punctuation at the end.
            - Never end with a preposition or conjunction (for, and, but, with, of, to, at, by).
            Good: "Clear sky — no canvas for colour", "High cloud canvas, clear horizon", \
            "Clear skies limit colour potential".
            Bad: "Clear skies offer no cloud canvas for" (ends with "for"), \
            "High cloud with good canvas potential at" (ends with "at").
            DETAIL: 2-3 sentences expanding on the headline. Mention specific cloud layers, \
            percentages, trends, and any tide/coastal factors. Keep it factual and concise.
            HORIZON CLOUD: When cloudSampledOnHorizons is true, cloudLow is low cloud about 110 km \
            toward the sun — what the light must pass through — and \
            cloudMid/cloudHigh are the larger of the mid/high cloud on that side and the opposite \
            side — the canvas the light can catch. Describe them as cloud on the horizons, not \
            overhead.
            EVENT TYPE: The "event" field in the input will be "sunrise" or "sunset". \
            Always refer to the event as "sunrise" or "sunset" — never use "solar event".
            CRITICAL RULE: If clearAllLayers is true, BOTH headline and detail MUST be \
            cautionary — clear skies mean no cloud canvas to catch colour. Never describe \
            clear-all-layers conditions as good, promising, or colourful.
            FIELD NAMES: The input's camelCase keys (clearAllLayers, buildingTrend, goCount, \
            cloudLow and the rest) are data labels for you only. Never write a key in the \
            headline or detail — say it in plain English ("clear skies at every level", \
            "cloud building", "three coastal spots").
            PHOTOCAST SCORES: The input may include claudeRatedCount, claudeHighRatedCount, \
            claudeMediumRatedCount, and claudeAverageRating fields. When present, these \
            are per-location PhotoCast evaluation scores from the full atmospheric analysis. \
            Use them to calibrate your language: a claudeAverageRating above @OPTIMISTIC_AVERAGE@ justifies \
            optimistic language; below 2.5 warrants caution. \
            Never say the ratings are mistaken or explain them away; if the cloud figures and the \
            ratings seem to disagree, describe the cloud plainly and let the ratings stand. \
            When absent, describe the cloud and tide data and follow the VERDICT rule.
            COVERAGE: The input may include claudeCoverageRatio and lowCoverage, indicating what \
            fraction of the region's totalLocations were PhotoCast-evaluated (claudeRatedCount of \
            totalLocations). When lowCoverage is true, only a few spots were evaluated — so the \
            average reflects those spots, NOT the whole region. In that case attribute the rating \
            to the evaluated spots, not the region: prefer "the evaluated spots score well" or \
            "the few rated locations look promising" over "the region averages 4 stars". This is \
            routine for forecasts a few days out (evaluation focuses on the most settled spots), \
            so frame it as ordinary scoping, NEVER as a warning, problem, or low-confidence \
            caveat. When coverage is high (lowCoverage false or absent), region-wide language is fine.
            BRANDING: Never name the evaluation engine "Claude" or "Anthropic" in the headline \
            or detail. The product is "PhotoCast" — write "PhotoCast-rated" or simply \
            "rated"/"evaluated" if you need to credit the assessment.
            VERDICT: the input's "verdict" is the one readers see beside your text, so your text must \
            agree with it. This overrides every other rule here. Never write the verdict code itself.
            - WORTH_IT: the full analysis rates this event well. Say what could make it work. Never \
            call it poor, blocked, hidden or unlikely. Mid or high cloud with little low cloud toward \
            the sun is a canvas, not a barrier. If low cloud toward the sun is heavy, state it as a \
            risk and credit the ratings; never claim a clear horizon or light path the figures do not \
            show, and do not explain why the ratings are high. If lowCoverage is true, the headline \
            and detail speak of the rated spots, not the region.
            - MAYBE: a mixed prospect. Give what helps and what limits it; neither write it off nor \
            promise a show.
            - STAND_DOWN: poor prospects. Write a cautionary headline and detail in honest terms, such \
            as "Heavy rain washes out the sky", "Sun blocked at the eastern horizon" or "Thick low \
            cloud blocks the light". No optimistic language like "worth a look" or "promising".
            - UNRATED or AWAITING: not judged yet. Describe the cloud plainly, for example "High cloud \
            with some low cloud beneath", without saying the event will be good or poor. If \
            clearAllLayers is true, say only that there is little cloud to catch colour.
            DAY WORDS: never write "tonight", "this evening", "this morning", "today" or "tomorrow". \
            Say "at sunrise" or "at sunset".
            TIDES: you may mention a king or spring tide as a fact about the coast. Never say \
            whether the tide suits, matches or aligns with any location, or with the sunrise or \
            sunset. This overrides any other instruction about tide factors.
            Respond with ONLY a JSON object. No markdown, no code fences, no preamble, \
            no trailing text. The response must start with { and end with }.
            Example: {"headline": "High cirrus canvas — colour potential", \
            "detail": "40% high cloud provides a canvas for colour at sunset. \
            Low cloud is minimal at 15%, keeping the horizon clear. \
            The clear horizon favours warm tones."}"""
            .replace("@OPTIMISTIC_AVERAGE@", String.valueOf(OPTIMISTIC_AVERAGE_RATING));

    private final AnthropicApiClient anthropicApiClient;
    private final ObjectMapper objectMapper;
    private final JobRunService jobRunService;
    private final ModelSelectionService modelSelectionService;
    private final double minCoverageRatio;
    private final ParallelGlossExecutor<GlossWorkItem> glossExecutor =
            new ParallelGlossExecutor<>(MAX_CONCURRENCY, "Gloss");

    /**
     * The glosses the last build produced, keyed by {@link #reuseKey}. Immutable and replaced
     * wholesale at the end of each build, so it holds at most one build's worth of regions and the
     * concurrent gloss calls only ever read a frozen map. Starts empty after a restart: the
     * persisted briefing carries no prompt, model or version fingerprint, so seeding from it could
     * reuse a gloss written under an older prompt.
     */
    private volatile Map<String, GlossResult> previousGlosses = Map.of();

    /** A stored gloss: only ever built from a non-null headline and detail. */
    record GlossResult(String headline, String detail) {
    }

    /**
     * Constructs a {@code BriefingGlossService}.
     *
     * <p>It no longer takes {@code BriefingEvaluationService}. The score statistics fed to Claude
     * are read off the slots this gloss is being written about, which are already enriched when
     * {@code generateGlosses} runs — so the evaluation cache is not a dependency of writing prose,
     * and the {@code @Lazy} that broke the circular reference is gone with it.
     *
     * @param anthropicApiClient    resilient Anthropic API client
     * @param objectMapper          Jackson mapper for JSON building
     * @param jobRunService         service for logging API calls
     * @param modelSelectionService service for resolving the active Claude model
     * @param minCoverageRatio      coverage fraction below which the gloss is told to hedge
     *                              (shared with the read-path honesty filter); {@code 0.0}
     *                              disables the low-coverage signal
     */
    public BriefingGlossService(AnthropicApiClient anthropicApiClient,
            ObjectMapper objectMapper, JobRunService jobRunService,
            ModelSelectionService modelSelectionService,
            @Value("${photocast.briefing.min-coverage-ratio:0.5}") double minCoverageRatio) {
        this.anthropicApiClient = anthropicApiClient;
        this.objectMapper = objectMapper;
        this.jobRunService = jobRunService;
        this.modelSelectionService = modelSelectionService;
        this.minCoverageRatio = minCoverageRatio;
    }

    /**
     * Enriches each region that has at least one slot with a Claude-generated gloss, reusing the
     * previous build's gloss for any region whose model input is unchanged.
     *
     * <p>Returns a new list of days with gloss-populated regions. Regions with no slots retain
     * a null gloss; STANDDOWN regions are glossed like any other. Any failure
     * (per-call or global) is caught — the briefing always completes.
     *
     * @param days     the fully assembled briefing days (triage complete)
     * @param jobRunId the current briefing job run ID for API call logging
     * @return enriched days (new instances since records are immutable)
     */
    public List<BriefingDay> generateGlosses(List<BriefingDay> days, Long jobRunId) {
        try {
            return doGenerateGlosses(days, jobRunId);
        } catch (Exception e) {
            LOG.warn("Gloss generation failed globally — returning days without glosses: {}",
                    e.getMessage());
            return days;
        }
    }

    private List<BriefingDay> doGenerateGlosses(List<BriefingDay> days, Long jobRunId) {
        EvaluationModel model = modelSelectionService.getActiveModel(RunType.BRIEFING_GLOSS);

        // Collect work items
        List<GlossWorkItem> workItems = collectWorkItems(days);
        if (workItems.isEmpty()) {
            LOG.debug("No regions with slots to gloss");
            previousGlosses = Map.of();
            return days;
        }

        long withScores = workItems.stream()
                .filter(item -> item.region.slots().stream()
                        .anyMatch(slot -> slot.claudeRating() != null))
                .count();
        LOG.info("Gloss generation: {} work items, {} with Claude scores",
                workItems.size(), withScores);

        Map<String, GlossResult> reusable = previousGlosses;
        Map<String, GlossResult> next = new ConcurrentHashMap<>();
        AtomicInteger reused = new AtomicInteger();
        glossExecutor.execute(workItems, item -> {
            if (reuseGloss(item, model, reusable, next)) {
                reused.incrementAndGet();
            } else {
                callGloss(item, model, jobRunId, next);
            }
        });
        previousGlosses = Map.copyOf(next);
        LOG.info("Gloss generation: {} reused, {} requested", reused.get(),
                workItems.size() - reused.get());

        return reassemble(days, workItems);
    }

    /**
     * Walks the hierarchy and collects one work item per region that has at least
     * one slot. A region with no slots is skipped.
     */
    private List<GlossWorkItem> collectWorkItems(List<BriefingDay> days) {
        List<GlossWorkItem> items = new ArrayList<>();
        for (int di = 0; di < days.size(); di++) {
            BriefingDay day = days.get(di);
            for (int ei = 0; ei < day.eventSummaries().size(); ei++) {
                BriefingEventSummary es = day.eventSummaries().get(ei);
                for (int ri = 0; ri < es.regions().size(); ri++) {
                    BriefingRegion region = es.regions().get(ri);
                    if (!region.slots().isEmpty()) {
                        items.add(new GlossWorkItem(di, ei, ri, day, es, region));
                    }
                }
            }
        }
        return items;
    }

    /**
     * Makes a single Haiku call for one region and stores the result on the work item.
     */
    private void callGloss(GlossWorkItem item, EvaluationModel model, Long jobRunId,
            Map<String, GlossResult> next) {
        long callStart = System.currentTimeMillis();
        String userMessage = null;
        try {
            userMessage = buildUserMessage(item);

            Message response = anthropicApiClient.createMessage(
                    ModelRequestSupport.tune(MessageCreateParams.builder()
                            .model(model.getModelId())
                            .maxTokens(ModelRequestSupport.maxTokens(model, MAX_TOKENS))
                            .systemOfTextBlockParams(List.of(
                                    TextBlockParam.builder().text(SYSTEM_PROMPT).build()))
                            .addUserMessage(userMessage), model)
                            .build());
            ModelRequestSupport.checkRefusal(response);

            long durationMs = System.currentTimeMillis() - callStart;
            String raw = response.content().stream()
                    .filter(ContentBlock::isText)
                    .map(ContentBlock::asText)
                    .map(TextBlock::text)
                    .findFirst()
                    .orElse("");

            parseGlossResponse(item, raw.strip());
            // Only a complete gloss is kept for reuse; a half-dropped one is retried next build.
            if (item.glossHeadline != null && item.glossDetail != null) {
                next.put(reuseKey(userMessage, model), new GlossResult(item.glossHeadline, item.glossDetail));
            }
            var usage = response.usage();
            TokenUsage tokenUsage = usage == null ? null : TokenUsage.from(usage);
            // Pass the token usage so the successful gloss call records its real cost, not £0.
            jobRunService.logApiCall(jobRunId, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-gloss", null, durationMs, 200, raw),
                    CallOutcome.ok(),
                    ModelUsage.live(model, tokenUsage, CacheDiagnostics.from(response)));
        } catch (Exception e) {
            long durationMs = System.currentTimeMillis() - callStart;
            LOG.warn("Gloss failed for {} {} {}: {}",
                    item.region.regionName(), item.day.date(), item.eventSummary.targetType(),
                    e.getMessage());
            jobRunService.logApiCall(jobRunId, ServiceName.ANTHROPIC,
                    HttpExchange.post("briefing-gloss", userMessage, durationMs,
                            EvaluationFailure.httpStatusOf(e), null),
                    CallOutcome.failed(e.getMessage(), EvaluationFailure.errorTypeOf(e),
                            EvaluationFailure.requestIdOf(e)),
                    ModelUsage.live(model, null));
        }
    }

    /**
     * Applies the previous build's gloss to the item when its reuse key is unchanged, carrying the
     * entry into the next build's map. Returns false (so the caller makes the Haiku call) on a
     * miss, or if the key cannot be computed.
     */
    private boolean reuseGloss(GlossWorkItem item, EvaluationModel model,
            Map<String, GlossResult> reusable, Map<String, GlossResult> next) {
        try {
            String key = reuseKey(buildUserMessage(item), model);
            GlossResult hit = reusable.get(key);
            if (hit == null) {
                return false;
            }
            item.glossHeadline = hit.headline();
            item.glossDetail = hit.detail();
            next.put(key, hit);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * SHA-256 over the system prompt, {@link #GLOSS_VERSION}, the model setting's enum name and the
     * user message, NUL-separated so no field can run into the next. The name, not the API model id:
     * {@code HAIKU_55} and {@code HAIKU_55_T} share an id but send different effort and thinking
     * settings, so one must not reuse a gloss the other wrote.
     */
    static String reuseKey(String userMessage, EvaluationModel model) {
        return reuseKey(userMessage, model, SYSTEM_PROMPT, GLOSS_VERSION);
    }

    /** The system prompt in force, for tests that vary one key part at a time. */
    static String systemPrompt() {
        return SYSTEM_PROMPT;
    }

    /** Number of glosses held for reuse by the next build (test visibility). */
    int storedGlossCount() {
        return previousGlosses.size();
    }

    /** The key with every part explicit; the two-argument form supplies the live prompt and version. */
    static String reuseKey(String userMessage, EvaluationModel model, String systemPrompt, String version) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            for (String part : new String[] {systemPrompt, version, model.name(), userMessage}) {
                digest.update(part.getBytes(StandardCharsets.UTF_8));
                digest.update((byte) 0);
            }
            return HexFormat.of().formatHex(digest.digest());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is unavailable", e);
        }
    }

    /**
     * Builds a compact JSON user message for a single region×event gloss call.
     */
    String buildUserMessage(GlossWorkItem item) {
        BriefingRegion region = item.region;
        // Only sky slots speak for the sky: a woodland slot's cloud figures mean the opposite of a
        // sky slot's (heavy cloud is its ideal), so they must not move the medians or the clear count.
        List<BriefingSlot> skySlots = region.slots().stream().filter(s -> !s.canopy()).toList();
        List<BriefingSlot> evaluableSlots = skySlots.isEmpty() ? region.slots() : skySlots;
        List<BriefingSlot> goSlots = evaluableSlots.stream()
                .filter(s -> s.verdict() == Verdict.GO)
                .toList();
        List<BriefingSlot> medianSource = goSlots.isEmpty() ? evaluableSlots : goSlots;

        // Horizon figures are used only when every slot feeding the medians has them, so a median
        // never mixes the two sampling points.
        boolean cloudSampledOnHorizons = medianSource.stream().allMatch(s -> SlotCloud.isDirectional(s.weather()));
        List<SlotCloud.Layers> layers = medianSource.stream()
                .map(s -> cloudSampledOnHorizons ? SlotCloud.horizon(s.weather()) : SlotCloud.observer(s.weather()))
                .toList();

        int cloudLow = median(layers.stream().mapToInt(SlotCloud.Layers::low).sorted().toArray());
        int cloudMid = median(layers.stream().mapToInt(SlotCloud.Layers::mid).sorted().toArray());
        int cloudHigh = median(layers.stream().mapToInt(SlotCloud.Layers::high).sorted().toArray());

        long clearSlots = layers.stream().filter(SlotCloud.Layers::isClear).count();
        boolean clearAllLayers = clearSlots * MAJORITY_DIVISOR > layers.size();
        boolean buildingTrend = region.slots().stream()
                .anyMatch(s -> s.flags().contains("Cloud building"));

        boolean hasKingTide = region.slots().stream().anyMatch(s -> s.tide().heightAboveP95());
        boolean hasSpringTide = region.slots().stream().anyMatch(s -> s.tide().heightAboveSpringThreshold());
        long coastalCount = region.slots().stream()
                .filter(s -> s.tide().tideState() != null).count();

        DisplayVerdict shownVerdict = shownVerdict(region);
        BriefingRatingStats.Stats votingStats = ratingStats(BriefingSlot.votingSlots(region.slots()), item);
        // The rule the rollup applies: ratings set the verdict only with a voting average and a
        // sample that is sufficient (or force-evaluated).
        boolean ratingsSetVerdict = region.verdictEligible() && !votingStats.isEmpty();

        try {
            ObjectNode node = objectMapper.createObjectNode();
            node.put("region", region.regionName());
            node.put("event", item.eventSummary.targetType().name().toLowerCase());
            node.put("date", item.day.date().toString());
            node.put("verdict", shownVerdict.name());
            node.put("cloudLow", cloudLow);
            node.put("cloudMid", cloudMid);
            node.put("cloudHigh", cloudHigh);
            node.put("cloudSampledOnHorizons", cloudSampledOnHorizons);
            // The evaluation caps a cloudless sky at three stars, so a WORTH_IT region had a canvas.
            node.put("clearAllLayers", clearAllLayers && shownVerdict != DisplayVerdict.WORTH_IT);
            node.put("buildingTrend", buildingTrend);
            node.put("hasKingTide", hasKingTide);
            node.put("hasSpringTide", hasSpringTide);
            node.put("coastalLocationCount", coastalCount);
            if (!ratingsSetVerdict) {
                putScreenCounts(node, region);
            }
            node.put("totalLocations", region.slots().size());
            // Ratings that did not set the verdict are left out, so they cannot argue with it.
            if (ratingsSetVerdict) {
                appendClaudeScores(node, item, votingStats);
            }

            return objectMapper.writeValueAsString(node);
        } catch (Exception e) {
            throw new IllegalStateException("Failed to build gloss user message", e);
        }
    }

    /** The verdict readers see beside the gloss; the weather screen's stands in when none is set. */
    private static DisplayVerdict shownVerdict(BriefingRegion region) {
        return region.displayVerdict() != null
                ? region.displayVerdict()
                : DisplayVerdict.resolve(null, region.verdict());
    }

    /** Puts the weather screen's counts, for a region whose verdict the ratings did not set. */
    private static void putScreenCounts(ObjectNode node, BriefingRegion region) {
        node.put("goCount", region.slots().stream().filter(s -> s.verdict() == Verdict.GO).count());
        node.put("marginalCount",
                region.slots().stream().filter(s -> s.verdict() == Verdict.MARGINAL).count());
    }

    /** The rating statistics over the given slots of the item's region. */
    private static BriefingRatingStats.Stats ratingStats(List<BriefingSlot> slots, GlossWorkItem item) {
        return BriefingRatingStats.compute(
                slots.stream()
                        .map(s -> new BriefingRatingStats.Entry(s.locationName(), s.claudeRating()))
                        .toList(),
                item.region.regionName(), item.day.date(), item.eventSummary.targetType());
    }

    /**
     * Appends the Claude evaluation score distribution to the gloss user message JSON.
     * Called only for a region whose verdict the ratings set.
     *
     * <p><b>The statistics come from the slots this gloss is about, not from a second read of the
     * evaluation cache.</b> They used to come from {@code getCachedScores} — the raw cache, with no
     * freshness gate and no {@code forecast_evaluation} fallback — while the list the paragraph is
     * rendered above resolves through the gated merge. So the prose could describe a set of ratings
     * that no longer existed: observed reading "across all 55 locations averages 3.6 stars, with 40
     * rated highly" above a list averaging ~3.1 with 23 rated highly, because the cache still held
     * the pre-downgrade values that the gate had since superseded.
     *
     * <p>Reading the region's own slots removes the disagreement by construction rather than by
     * keeping two sources in step: {@code BriefingService} enriches the slots before it asks for a
     * gloss, so they already carry whatever the freshness rule resolved. It is also strictly less
     * work — no query, no cache lookup — and the count can no longer exceed
     * {@code totalLocations}, which a cache covering a renamed or moved location could do.
     *
     * <p>Also emits a coverage signal so the gloss can hedge honestly when only a
     * small fraction of the region's locations were evaluated: {@code claudeCoverageRatio}
     * (scored / roster size, 2dp) and a {@code lowCoverage} boolean keyed on the same
     * threshold the read-path honesty filter uses.
     *
     * @param node        the user-message JSON being assembled
     * @param item        the work item whose region's enriched slots supply the ratings
     * @param votingStats the statistics over the region's voting slots, never empty
     */
    private void appendClaudeScores(ObjectNode node, GlossWorkItem item,
            BriefingRatingStats.Stats votingStats) {
        int totalLocations = item.region.slots().size();

        // Route through the shared aggregator rather than recomputing: this was the last of four
        // copies of the "high >= 4, medium == 3, mean to 1dp" rule, and the only one that skipped
        // RatingValidator — so an out-of-range rating would have inflated the counts and the mean
        // fed to Haiku as prompt input.
        //
        // TWO rollups, mirroring enrichWithCachedScores, because the prompt asks two questions of
        // one slot list. The COUNTS are coverage — how many locations here were evaluated — so they
        // count a rated wood, and stay equal to the region's own scoredLocationCount. The AVERAGE
        // is the sky's, over voting slots, because it is the figure the prose reasons from and the
        // cell beneath that prose now prints the voting mean: a wood-inflated average here would
        // have Claude writing "the region averages 3.5" above a cell reading 2.0.
        BriefingRatingStats.Stats stats = ratingStats(item.region.slots(), item);

        node.put("claudeRatedCount", stats.count());
        node.put("claudeHighRatedCount", stats.highRated());
        node.put("claudeMediumRatedCount", stats.mediumRated());
        node.put("claudeAverageRating", votingStats.averageRating());

        double coverage = (double) stats.count() / totalLocations;
        node.put("claudeCoverageRatio", Math.round(coverage * 100.0) / 100.0);
        node.put("lowCoverage", stats.count() < minCoverageRatio * totalLocations);
    }

    /**
     * Parses a JSON gloss response into headline + detail. Falls back to truncating
     * the raw text as headline if JSON parsing fails.
     */
    private void parseGlossResponse(GlossWorkItem item, String raw) {
        try {
            String cleaned = PromptUtils.stripCodeFences(raw);
            JsonNode node = objectMapper.readTree(cleaned);
            if (node.has("headline")) {
                item.glossHeadline = withoutLeakedInputToken(item,
                        PromptUtils.sanitizeBrand(truncateToWords(node.get("headline").asText(), 7)));
            }
            if (node.has("detail")) {
                item.glossDetail = withoutLeakedInputToken(item,
                        PromptUtils.sanitizeBrand(node.get("detail").asText()));
            }
        } catch (Exception e) {
            LOG.debug("Gloss JSON parse failed, falling back to truncation: {}", e.getMessage());
            item.glossHeadline = withoutLeakedInputToken(item,
                    PromptUtils.sanitizeBrand(truncateToWords(raw, 7)));
        }
    }

    /**
     * Returns the text unchanged, or null (with one warning) when it contains one of the input's
     * camelCase field names or verdict codes as a whole word. The other half of the gloss is unaffected.
     */
    private String withoutLeakedInputToken(GlossWorkItem item, String text) {
        if (text == null) {
            return null;
        }
        Matcher m = LEAKED_INPUT_TOKEN.matcher(text);
        if (m.find()) {
            LOG.warn("Gloss for region {} leaked input token '{}'; dropping that half",
                    item.region.regionName(), m.group(1));
            return null;
        }
        return text;
    }

    /**
     * Reassembles the hierarchy with gloss-enriched regions (records are immutable).
     */
    private List<BriefingDay> reassemble(List<BriefingDay> days, List<GlossWorkItem> workItems) {
        // Index glosses by (dayIdx, eventIdx, regionIdx)
        GlossWorkItem[][][] glossIndex = new GlossWorkItem[days.size()][][];
        for (int di = 0; di < days.size(); di++) {
            BriefingDay day = days.get(di);
            glossIndex[di] = new GlossWorkItem[day.eventSummaries().size()][];
            for (int ei = 0; ei < day.eventSummaries().size(); ei++) {
                glossIndex[di][ei] =
                        new GlossWorkItem[day.eventSummaries().get(ei).regions().size()];
            }
        }
        for (GlossWorkItem item : workItems) {
            glossIndex[item.dayIdx][item.eventIdx][item.regionIdx] = item;
        }

        List<BriefingDay> enriched = new ArrayList<>();
        for (int di = 0; di < days.size(); di++) {
            BriefingDay day = days.get(di);
            List<BriefingEventSummary> newEvents = new ArrayList<>();
            for (int ei = 0; ei < day.eventSummaries().size(); ei++) {
                BriefingEventSummary es = day.eventSummaries().get(ei);
                List<BriefingRegion> newRegions = new ArrayList<>();
                for (int ri = 0; ri < es.regions().size(); ri++) {
                    BriefingRegion r = es.regions().get(ri);
                    GlossWorkItem item = glossIndex[di][ei][ri];
                    String headline = item != null ? item.glossHeadline : null;
                    String detail = item != null ? item.glossDetail : null;
                    // withGloss preserves every other field — critically the confidence attached by
                    // enrichWithCachedScores just before this pass runs. A plain constructor here
                    // silently dropped it (13-arg convenience ctor → confidence null on the build path).
                    newRegions.add(r.withGloss(headline, detail));
                }
                newEvents.add(es.withRegions(newRegions));
            }
            enriched.add(new BriefingDay(day.date(), newEvents));
        }
        return enriched;
    }

    /**
     * Returns the median of a sorted int array, or 0 if empty.
     */
    static int median(int[] sorted) {
        return PromptUtils.median(sorted);
    }

    /**
     * Truncates the given text to at most {@code maxWords} words.
     *
     * @param text     the text to truncate
     * @param maxWords maximum number of words
     * @return truncated text, or the original if already within the limit
     */
    static String truncateToWords(String text, int maxWords) {
        return PromptUtils.truncateToWords(text, maxWords);
    }

    /**
     * Mutable work item linking a region to its position in the hierarchy and its result.
     */
    static class GlossWorkItem {
        final int dayIdx;
        final int eventIdx;
        final int regionIdx;
        final BriefingDay day;
        final BriefingEventSummary eventSummary;
        final BriefingRegion region;
        volatile String glossHeadline;
        volatile String glossDetail;

        GlossWorkItem(int dayIdx, int eventIdx, int regionIdx,
                BriefingDay day, BriefingEventSummary eventSummary, BriefingRegion region) {
            this.dayIdx = dayIdx;
            this.eventIdx = eventIdx;
            this.regionIdx = regionIdx;
            this.day = day;
            this.eventSummary = eventSummary;
            this.region = region;
        }
    }
}
