package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.gregochr.goldenhour.entity.AskReadyAnswerEntity;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.repository.AskReadyAnswerRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Reads and writes the {@code ask_ready_answer} table (V165): an idempotent upsert on {@code
 * (scope_key, question_id)} and the JSON codec of a stored answer.
 *
 * <p>The codec is this class's own mapper rather than the application's: the stored form must not
 * move if the application mapper's configuration does (dates are ISO text, and a pick keeps its
 * {@code ratingAtAnswer} and {@code verdictAtAnswer}, which the serve-time freshness check needs).
 *
 * <p>The Claude model that wrote each answer is the {@code evaluation_model} column (V219); it is kept for the
 * operator and is never part of what a reader is served.
 *
 * <p>A night-bound answer ({@code NIGHT_SKY}) also keeps the night version it was written under, as
 * one more property of the same JSON object, {@value #ASTRO_VERSION}: no column, so no migration. It is
 * stripped before the answer is decoded, and a row without it (every row written before the property
 * existed, and every question that is not night-bound) reads as a null version.
 */
@Service
public class AskReadyStore {

    /** The property of {@code answer_json} that carries a night-bound answer's night version. */
    static final String ASTRO_VERSION = "astroVersion";

    /**
     * The property of {@code answer_json} that carries the windows a solar pick question COVERED when its
     * answer was written ({@link ReadyQuestion.Offer#coveredWindowIds}): stripped before the answer is
     * decoded, like {@link #ASTRO_VERSION}, and absent on a row written before it existed.
     */
    static final String COVERED_WINDOW_IDS = "coveredWindowIds";

    private static final String WINDOW_SEPARATOR = ",";

    private final AskReadyAnswerRepository repository;
    private final Clock clock;
    private final ObjectMapper mapper = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    /**
     * Creates the store.
     *
     * @param repository the table
     * @param clock      the application clock, for {@code created_at}
     */
    public AskReadyStore(AskReadyAnswerRepository repository, Clock clock) {
        this.repository = repository;
        this.clock = clock;
    }

    /**
     * A stored answer, decoded.
     *
     * @param scopeKey            {@code ALL} or a region id as text
     * @param questionId          the Ready question's name
     * @param questionText        the text the answer was written for
     * @param windowIds           the windows the question was asked about
     * @param briefingGeneratedAt when the briefing it was built from was generated (UTC)
     * @param answer              the answer, each pick carrying its rating and verdict at answer time
     * @param astroVersion        the night version ({@link AskNightVersion}) a night-bound answer was
     *                            written under, or null for any other answer
     * @param coveredWindowIds    the windows the question covered when the answer was written, or null on
     *                            a row that records none (an older row, or a question with no solar
     *                            windows); the freshness check compares it to the live offer's
     * @param evaluationModel     the Claude model that wrote the answer, or null on a row that records none
     *                            (a hand-built value); never served to readers, only for the operator
     */
    public record Stored(String scopeKey, String questionId, String questionText,
            List<String> windowIds, LocalDateTime briefingGeneratedAt, AskAnswer answer,
            String astroVersion, List<String> coveredWindowIds, EvaluationModel evaluationModel) {

        /**
         * A stored answer that records no model.
         *
         * @param scopeKey            {@code ALL} or a region id as text
         * @param questionId          the Ready question's name
         * @param questionText        the text the answer was written for
         * @param windowIds           the windows the question was asked about
         * @param briefingGeneratedAt when the briefing it was built from was generated (UTC)
         * @param answer              the answer
         * @param astroVersion        the night version, or null
         * @param coveredWindowIds    the covered windows, or null
         */
        public Stored(String scopeKey, String questionId, String questionText, List<String> windowIds,
                LocalDateTime briefingGeneratedAt, AskAnswer answer, String astroVersion,
                List<String> coveredWindowIds) {
            this(scopeKey, questionId, questionText, windowIds, briefingGeneratedAt, answer, astroVersion,
                    coveredWindowIds, null);
        }

        /**
         * A stored answer that records no covered windows.
         *
         * @param scopeKey            {@code ALL} or a region id as text
         * @param questionId          the Ready question's name
         * @param questionText        the text the answer was written for
         * @param windowIds           the windows the question was asked about
         * @param briefingGeneratedAt when the briefing it was built from was generated (UTC)
         * @param answer              the answer
         * @param astroVersion        the night version, or null
         */
        public Stored(String scopeKey, String questionId, String questionText, List<String> windowIds,
                LocalDateTime briefingGeneratedAt, AskAnswer answer, String astroVersion) {
            this(scopeKey, questionId, questionText, windowIds, briefingGeneratedAt, answer, astroVersion,
                    null);
        }

        /**
         * A stored answer that is not night-bound.
         *
         * @param scopeKey            {@code ALL} or a region id as text
         * @param questionId          the Ready question's name
         * @param questionText        the text the answer was written for
         * @param windowIds           the windows the question was asked about
         * @param briefingGeneratedAt when the briefing it was built from was generated (UTC)
         * @param answer              the answer
         */
        public Stored(String scopeKey, String questionId, String questionText, List<String> windowIds,
                LocalDateTime briefingGeneratedAt, AskAnswer answer) {
            this(scopeKey, questionId, questionText, windowIds, briefingGeneratedAt, answer, null);
        }
    }

    /**
     * One answer to write. A Ready answer is read by every visitor, so nothing about a user belongs here.
     *
     * @param scopeKey            {@code ALL} or a region id as text
     * @param question            the Ready question
     * @param offer               what it was asked under (its text and windows are stored)
     * @param answer              the validated answer
     * @param briefingGeneratedAt when the briefing was generated (UTC)
     * @param pipelineRunId       the triggering pipeline run, or null for an on-demand precompute
     * @param astroVersion        the night version a night-bound answer was written under
     *                            ({@link ReadyQuestion#nightVersion}), or null for any other answer
     * @param model               the Claude model that wrote the answer (the run's pinned model); an update
     *                            of an existing row overwrites the model along with the answer
     */
    record Write(String scopeKey, ReadyQuestion question, ReadyQuestion.Offer offer, AskAnswer answer,
            LocalDateTime briefingGeneratedAt, Long pipelineRunId, String astroVersion, EvaluationModel model) {
    }

    /**
     * Writes an answer that is not night-bound, replacing the scope's row for that question if there
     * is one.
     *
     * @param scopeKey            {@code ALL} or a region id as text
     * @param question            the Ready question
     * @param offer               what it was asked under (its text and windows are stored)
     * @param answer              the validated answer
     * @param briefingGeneratedAt when the briefing was generated (UTC)
     * @param pipelineRunId       the triggering pipeline run, or null for an on-demand precompute
     * @param model               the Claude model that wrote the answer (the run's pinned model)
     * @throws IllegalStateException if the answer cannot be serialised
     */
    @Transactional
    public void upsert(String scopeKey, ReadyQuestion question, ReadyQuestion.Offer offer,
            AskAnswer answer, LocalDateTime briefingGeneratedAt, Long pipelineRunId, EvaluationModel model) {
        upsert(new Write(scopeKey, question, offer, answer, briefingGeneratedAt, pipelineRunId, null, model));
    }

    /**
     * Writes an answer, replacing the scope's row for that question if there is one.
     *
     * @param write what to store
     * @throws IllegalStateException if the answer cannot be serialised
     */
    @Transactional
    public void upsert(Write write) {
        AskReadyAnswerEntity row = repository
                .findByScopeKeyAndQuestionId(write.scopeKey(), write.question().name())
                .orElseGet(AskReadyAnswerEntity::new);
        row.setScopeKey(write.scopeKey());
        row.setQuestionId(write.question().name());
        row.setQuestionText(write.offer().text());
        row.setWindowIds(String.join(WINDOW_SEPARATOR, write.offer().windowIds()));
        row.setBriefingGeneratedAt(write.briefingGeneratedAt());
        row.setPipelineRunId(write.pipelineRunId());
        row.setAnswerJson(toJson(write.answer(), write.astroVersion(), write.question(), write.offer()));
        row.setEvaluationModel(write.model());
        row.setCreatedAt(clock.instant());
        repository.save(row);
    }

    /**
     * Every stored answer of a scope. A row that cannot be decoded (an unknown question id, or JSON
     * that no longer reads) is dropped, never served and never thrown: a serve must not fail
     * because one row is bad.
     *
     * @param scopeKey {@code ALL} or a region id as text
     * @return the decoded rows
     */
    @Transactional(readOnly = true)
    public List<Stored> findScope(String scopeKey) {
        return repository.findByScopeKey(scopeKey).stream()
                .map(this::decode)
                .flatMap(Optional::stream)
                .toList();
    }

    private Optional<Stored> decode(AskReadyAnswerEntity row) {
        try {
            JsonNode tree = mapper.readTree(row.getAnswerJson());
            String astroVersion = tree.hasNonNull(ASTRO_VERSION) ? tree.get(ASTRO_VERSION).asText() : null;
            List<String> covered = null;
            if (tree.hasNonNull(COVERED_WINDOW_IDS)) {
                covered = new ArrayList<>();
                for (JsonNode id : tree.get(COVERED_WINDOW_IDS)) {
                    covered.add(id.asText());
                }
            }
            ((ObjectNode) tree).remove(ASTRO_VERSION);
            ((ObjectNode) tree).remove(COVERED_WINDOW_IDS);
            AskAnswer answer = mapper.treeToValue(tree, AskAnswer.class);
            List<String> windows = row.getWindowIds() == null || row.getWindowIds().isBlank()
                    ? List.of() : List.of(row.getWindowIds().split(WINDOW_SEPARATOR));
            return Optional.of(new Stored(row.getScopeKey(), row.getQuestionId(),
                    row.getQuestionText(), windows, row.getBriefingGeneratedAt(), answer, astroVersion, covered,
                    row.getEvaluationModel()));
        } catch (JsonProcessingException | RuntimeException e) {
            return Optional.empty();
        }
    }

    private String toJson(AskAnswer answer, String astroVersion, ReadyQuestion question,
            ReadyQuestion.Offer offer) {
        try {
            ObjectNode tree = mapper.valueToTree(answer);
            if (astroVersion != null) {
                tree.put(ASTRO_VERSION, astroVersion);
            }
            // Only a solar pick question has covered windows to compare at serve time; a night-bound
            // question is judged on its night version and an events question names no window.
            if (question.picks() && !question.nightBound()) {
                offer.coveredWindowIds().forEach(id -> tree.withArray(COVERED_WINDOW_IDS).add(id));
            }
            return mapper.writeValueAsString(tree);
        } catch (JsonProcessingException | IllegalArgumentException e) {
            throw new IllegalStateException("A Ready answer could not be serialised", e);
        }
    }
}
