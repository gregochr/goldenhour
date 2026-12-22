package com.gregochr.goldenhour.entity;

import com.anthropic.models.messages.Model;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;

/**
 * Identifies which evaluation path produced a {@code ForecastEvaluationEntity} row.
 *
 * <p>Constant order matters: {@code BatchResultProcessor.resolveEvaluationModel} returns the first
 * constant whose model id is contained in a response's model id, so a base model must precede any
 * variant sharing its id (the extended-thinking variants, and {@code HAIKU_55_T}).
 *
 * <p>{@code HAIKU} rows carry a 1–5 {@code rating}; {@code SONNET} rows carry
 * {@code fierySkyPotential} and {@code goldenHourPotential} (0–100 each);
 * {@code WILDLIFE} rows skip Claude entirely and carry only comfort weather fields.
 */
public enum EvaluationModel {

    /** Claude Haiku — lower cost, 1–5 rating output. */
    HAIKU("Haiku 4.5", "4.5", Model.CLAUDE_HAIKU_4_5_20251001, true, PricingTier.HAIKU, RequestStyle.PLAIN),

    /**
     * Claude Haiku 5.5 — selectable only, never a default. Its request style is
     * {@link RequestStyle#LOW_EFFORT_NO_THINKING}. Its tokeniser counts about 30% more tokens
     * than Haiku 4.5's for the same text. The enum name is 8 characters, inside the VARCHAR(10)
     * model columns described on {@link #SONNET_55}.
     *
     * <p>A refusal from this model counts as a failed result for {@code LocationFailureService}
     * exactly like any other failed result.
     */
    HAIKU_55("Haiku 5.5", "5.5", Model.CLAUDE_HAIKU_5_5, true, PricingTier.HAIKU_55,
            RequestStyle.LOW_EFFORT_NO_THINKING),

    /**
     * Claude Haiku 5.5 with its adaptive thinking left on, at medium effort — <b>eval-only</b>
     * ({@link #isEvalOnly()}): the Sky Eval can score it, no run type can use it. It shares
     * {@link #HAIKU_55}'s model id and price tier, so anything resolving a model from a response
     * or an id ({@code resolveEvaluationModel}, {@link #fromModelId}) returns {@code HAIKU_55},
     * which is declared first. Production use would therefore log these calls as
     * {@code HAIKU_55}; that must be solved before it is ever selected
     * ({@code docs/engineering/model-registry-plan.md}, Phase 2). The enum name is exactly
     * 10 characters, the column limit described on {@link #SONNET_55}.
     */
    HAIKU_55_T("Haiku 5.5 (thinking)", "5.5", Model.CLAUDE_HAIKU_5_5, true, PricingTier.HAIKU_55,
            RequestStyle.MEDIUM_EFFORT_ADAPTIVE),

    /** Claude Sonnet — higher accuracy, dual 0–100 score output. */
    SONNET("Sonnet 4.6", "4.6", Model.CLAUDE_SONNET_4_6, true, PricingTier.SONNET, RequestStyle.PLAIN),

    /** Claude Sonnet with extended thinking — same model, thinking enabled. */
    SONNET_ET("Sonnet 4.6 (ET)", "4.6", Model.CLAUDE_SONNET_4_6, false, PricingTier.SONNET,
            RequestStyle.PLAIN),

    /**
     * Claude Sonnet 5.5 — selectable only, never a default. Its request style is
     * {@link RequestStyle#LOW_EFFORT_ADAPTIVE}. The enum
     * name is capped at 10 characters because every column storing a model name is VARCHAR(10) in
     * production (as of 2026-10-04): api_call_log.evaluation_model, forecast_evaluation.evaluation_model,
     * job_run.evaluation_model, model_selection.active_model and sky_rating_eval_run.model. (The
     * Prompt Test and model-test result tables that also carried one were dropped by V198 and V200.)
     *
     * <p>A refusal from this model counts as a failed result for {@code LocationFailureService}
     * exactly like any other failed result (it can contribute to a place's auto-disable count).
     */
    SONNET_55("Sonnet 5.5", "5.5", Model.CLAUDE_SONNET_5_5, true, PricingTier.SONNET_55,
            RequestStyle.LOW_EFFORT_ADAPTIVE),

    /**
     * Claude Sonnet 5.6 — selectable only, never a default, and selected for no run type. Its request
     * style is {@link RequestStyle#LOW_EFFORT_ADAPTIVE}: thinking cannot be switched off and the
     * model's default effort is medium, so effort low is sent explicitly and no {@code thinking}
     * field is sent. It bills at {@link PricingTier#SONNET_55} because all five published rates are
     * equal. It is opted out of the weekly sky-rating eval until ticked (V238). The enum name is
     * 9 characters, inside the limit described on {@link #SONNET_55}.
     */
    SONNET_56("Sonnet 5.6", "5.6", Model.CLAUDE_SONNET_5_6, true, PricingTier.SONNET_55,
            RequestStyle.LOW_EFFORT_ADAPTIVE),

    /** Claude Opus — highest accuracy, dual 0–100 score output. */
    OPUS("Opus", "4.6", Model.CLAUDE_OPUS_4_6, true, PricingTier.OPUS, RequestStyle.PLAIN),

    /** Claude Opus with extended thinking — same model, thinking enabled. */
    OPUS_ET("Opus (ET)", "4.6", Model.CLAUDE_OPUS_4_6, false, PricingTier.OPUS, RequestStyle.PLAIN),

    /** No Claude call — raw comfort weather data only (temperature, wind, rain). */
    WILDLIFE("Wildlife", null, null, false, PricingTier.FREE, RequestStyle.PLAIN);

    private static final int ADAPTIVE_THINKING_MAX_TOKENS = 4096;

    private final String label;
    private final String version;
    private final String modelId;
    private final boolean selectable;
    private final PricingTier pricingTier;
    private final RequestStyle requestStyle;

    /**
     * Every argument is required, so a new constant cannot leave one out. Each model id comes from
     * the SDK's typed {@link Model} constants, so a typo is a compile error and the SDK's own
     * deprecation markers are visible at the point of use. {@code WILDLIFE} makes no Claude call
     * and so has no model.
     */
    EvaluationModel(String label, String version, Model model, boolean selectable,
            PricingTier pricingTier, RequestStyle requestStyle) {
        this.label = label;
        this.version = version;
        this.modelId = model == null ? null : model.asString();
        this.selectable = selectable;
        this.pricingTier = pricingTier;
        this.requestStyle = requestStyle;
    }

    /**
     * Returns the display label served to the screens. The frontend keeps a static mirror in
     * {@code utils/modelLabels.js}, held equal by a test.
     *
     * @return the label, such as "Sonnet 5.5"
     */
    public String getLabel() {
        return label;
    }

    /**
     * Returns how a request for this model has to be shaped.
     *
     * @return the request style
     */
    public RequestStyle requestStyle() {
        return requestStyle;
    }

    /**
     * Whether this is a platform model: one an admin can pick on the Models screen and the weekly
     * sky-rating eval scores. The extended-thinking variants and WILDLIFE are not.
     *
     * @return true if selectable
     */
    public boolean isSelectable() {
        return selectable;
    }

    /**
     * Whether only the sky-rating eval may use this model. An eval-only model is
     * {@link #isSelectable() selectable} (the Sky Eval offers and schedules it like any other) but
     * {@code ModelSelectionService.allowedModels} leaves it out of every run type, so Run Config
     * does not offer it and the API refuses it. A model is eval-only while its calls cannot be told
     * apart from another constant's, which is the case when two share a model id.
     *
     * @return true only for {@link #HAIKU_55_T}
     */
    public boolean isEvalOnly() {
        return this == HAIKU_55_T;
    }

    /**
     * The one list of platform models, in declaration order (family then version).
     *
     * <p>A new constant with {@code selectable} set gets, from that one declaration (its other
     * arguments are required), a place on the Models screen (unless {@link #isEvalOnly()
     * eval-only}), the weekly sky-rating eval (unless opted out) and the eval screen, its served
     * label, its request shape and token ceiling ({@link RequestStyle}), an evaluation strategy,
     * its price (a {@link PricingTier} whose rates already exist; a new price needs a new tier and
     * rates in the cost configuration) and, in an existing local H2 file, a widened column. Ask
     * keeps its own, narrower model list, and a model id the SDK has no constant for needs an SDK
     * upgrade first.
     *
     * <p>The frontend is not automatic. A test fails, naming the constant, until it has the same
     * label in {@code utils/modelLabels.js}, a colour and swatch in {@code utils/skyEval.js}, the
     * colour token in each theme block of {@code index.css}, and a speed and batch description in
     * {@code ModelSelectionView}. The backend tests' per-model tables need a row too.
     *
     * @return the selectable models as an unmodifiable list
     */
    public static List<EvaluationModel> selectable() {
        return Arrays.stream(values()).filter(EvaluationModel::isSelectable).toList();
    }

    /**
     * Returns the model family version (e.g. "4.5", "4.6"), or null for non-Claude models.
     *
     * @return version string, or null
     */
    public String getVersion() {
        return version;
    }

    /**
     * The billing tier a model is priced at. Several models share a tier (the extended-thinking
     * variants bill at their base model's rates), and WILDLIFE makes no API call at all.
     */
    public enum PricingTier {
        /** Haiku rates. */
        HAIKU,
        /** Sonnet rates — also used by SONNET_ET. */
        SONNET,
        /** Sonnet 5.5 rates — also used by SONNET_56. */
        SONNET_55,
        /** Haiku 5.5 rates. */
        HAIKU_55,
        /** Opus rates — also used by OPUS_ET. */
        OPUS,
        /** No API call, so no cost. */
        FREE
    }

    /**
     * How a request for a model has to be shaped. The styles other than {@link #PLAIN} send an
     * explicit effort and differ on whether thinking is left on. A model in any of them rejects a
     * non-default temperature, top-p, top-k, a {@code budget_tokens} thinking config and an
     * assistant prefill, and no path sends one.
     */
    public enum RequestStyle {
        /** No effort and no thinking setting: the request is exactly as the prompt builder built it. */
        PLAIN,
        /**
         * Thinking disabled plus effort low, for a model that thinks by default but accepts
         * {@code thinking: disabled} (at effort low, medium or high). It behaves like Haiku 4.5:
         * no thinking tokens against the ceiling, so the answer budget is unchanged.
         */
        LOW_EFFORT_NO_THINKING,
        /**
         * Effort low with thinking left at the model's adaptive default, for a model that rejects
         * {@code thinking: disabled}. Thinking tokens count against {@code max_tokens}, so the
         * ceiling is larger.
         */
        LOW_EFFORT_ADAPTIVE,
        /**
         * Effort medium with thinking left at the model's adaptive default (no {@code thinking}
         * field). Thinking tokens count against {@code max_tokens}, so the ceiling is larger.
         */
        MEDIUM_EFFORT_ADAPTIVE;

        /**
         * Whether a request of this style leaves the model thinking adaptively.
         *
         * @return true for the two adaptive styles
         */
        public boolean thinksAdaptively() {
            return this == LOW_EFFORT_ADAPTIVE || this == MEDIUM_EFFORT_ADAPTIVE;
        }
    }

    /**
     * Returns the billing tier this model is priced at — the single source of truth for the
     * model-to-rate mapping, which {@code CostCalculator} previously repeated once per rate kind.
     *
     * @return the pricing tier
     */
    public PricingTier pricingTier() {
        return pricingTier;
    }

    /**
     * Returns the Anthropic API model identifier (e.g. "claude-haiku-4-5-20251001"), or null for WILDLIFE.
     *
     * @return model identifier string, or null
     */
    public String getModelId() {
        return modelId;
    }

    /**
     * Resolves a model by its exact Anthropic model id, in declaration order, with no substring or prefix
     * fallback. Several constants share an id ({@code SONNET_ET} with {@code SONNET}, {@code OPUS_ET} with
     * {@code OPUS}); the first declared wins, which is the base model. {@code WILDLIFE} has no id and never matches.
     *
     * @param modelId the id exactly as {@link #getModelId()} returns it, or null
     * @return the first constant with that id, or empty when none has it
     */
    public static Optional<EvaluationModel> fromModelId(String modelId) {
        if (modelId == null) {
            return Optional.empty();
        }
        return Arrays.stream(values()).filter(m -> modelId.equals(m.getModelId())).findFirst();
    }

    /**
     * Returns {@code true} if this variant uses extended thinking (budget-based thinking mode).
     *
     * @return true for SONNET_ET and OPUS_ET
     */
    public boolean isExtendedThinking() {
        return this == SONNET_ET || this == OPUS_ET;
    }

    /**
     * Returns the recommended max output tokens for this model.
     *
     * <p>Sonnet tends to produce chain-of-thought reasoning in its output, so it needs
     * a larger token budget to complete the full JSON schema. Haiku and Opus are terser.
     * An adaptively thinking model ({@link RequestStyle#thinksAdaptively()}) gets 4096, because
     * thinking tokens count against the limit.
     *
     * @return max output tokens
     */
    public int getMaxTokens() {
        if (requestStyle.thinksAdaptively()) {
            return ADAPTIVE_THINKING_MAX_TOKENS;
        }
        return (this == SONNET || this == SONNET_ET) ? 1024 : 512;
    }
}
