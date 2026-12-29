package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.exception.RunInProgressException;
import com.gregochr.goldenhour.model.BatchSubmitRequest;
import com.gregochr.goldenhour.model.RegionSummaryDto;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.LocationService;
import com.gregochr.goldenhour.service.OpenMeteoSource;
import com.gregochr.goldenhour.service.PaidWork;
import com.gregochr.goldenhour.service.batch.ForceSubmitBatchService;
import com.gregochr.goldenhour.service.batch.BatchSubmitResult;
import com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Admin endpoints for monitoring and forcing Anthropic Batch API submissions.
 *
 * <p>All endpoints require the {@code ADMIN} role.
 */
@RestController
@RequestMapping("/api/admin/batches")
public class BatchAdminController {

    private final ForecastBatchRepository batchRepository;
    private final ScheduledBatchEvaluationService batchEvaluationService;
    private final ForceSubmitBatchService forceSubmitBatchService;
    private final LocationService locationService;
    private final PaidWork paidWork;

    /**
     * Constructs the batch admin controller.
     *
     * @param batchRepository         repository for reading batch records
     * @param batchEvaluationService  service exposing the batch guard reset operation
     * @param forceSubmitBatchService service for submitting JFDI batches
     * @param locationService         service for retrieving enabled locations
     * @param paidWork                refuses a submit while a forecast run is unfinished
     */
    public BatchAdminController(ForecastBatchRepository batchRepository,
            ScheduledBatchEvaluationService batchEvaluationService,
            ForceSubmitBatchService forceSubmitBatchService,
            LocationService locationService,
            PaidWork paidWork) {
        this.batchRepository = batchRepository;
        this.batchEvaluationService = batchEvaluationService;
        this.forceSubmitBatchService = forceSubmitBatchService;
        this.locationService = locationService;
        this.paidWork = paidWork;
    }

    /**
     * Returns the 20 most recent batch submissions regardless of status.
     *
     * @return list of batch records, newest first
     */
    @GetMapping("/recent")
    @PreAuthorize("hasRole('ADMIN')")
    public List<ForecastBatchEntity> getRecentBatches() {
        return batchRepository.findTop20ByOrderBySubmittedAtDesc();
    }

    /**
     * Returns a single batch record by its database ID.
     *
     * @param id the batch database ID
     * @return the batch record, or 404 if not found
     */
    @GetMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<ForecastBatchEntity> getBatch(@PathVariable Long id) {
        return batchRepository.findById(id)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    /**
     * Forcibly resets the {@code forecastBatchRunning} and {@code auroraBatchRunning} guards
     * in {@link ScheduledBatchEvaluationService} to {@code false}.
     *
     * <p>This is an emergency escape hatch. Under normal operation the guards are always
     * cleared by the {@code finally} block in each submit method, so this endpoint should
     * never be needed. Call it when a guard appears stuck and new batch submissions are being
     * silently rejected. It also forgets the claims of {@link PaidWork}, so a press is no longer refused
     * because of a submission that hangs; a stored unfinished run or batch still refuses.
     *
     * @return 200 with {@code {"forecastReset": true, "auroraReset": true}}
     */
    @PostMapping("/reset-guards")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, Boolean> resetBatchGuards() {
        batchEvaluationService.resetBatchGuards();
        paidWork.reset();
        return Map.of("forecastReset", true, "auroraReset", true);
    }

    /**
     * Returns all regions with the count of enabled locations in each.
     *
     * @return list of region summaries, sorted alphabetically
     */
    @GetMapping("/regions")
    @PreAuthorize("hasRole('ADMIN')")
    public List<RegionSummaryDto> getRegionsWithCounts() {
        List<LocationEntity> enabled = locationService.findAllEnabled();
        Map<Long, List<LocationEntity>> byRegion = enabled.stream()
                .filter(loc -> loc.getRegion() != null)
                .collect(Collectors.groupingBy(loc -> loc.getRegion().getId()));

        return byRegion.entrySet().stream()
                .map(entry -> {
                    LocationEntity sample = entry.getValue().get(0);
                    return new RegionSummaryDto(
                            entry.getKey(),
                            sample.getRegion().getName(),
                            entry.getValue().size());
                })
                .sorted((a, b) -> a.name().compareToIgnoreCase(b.name()))
                .toList();
    }

    /**
     * Submits a scheduled batch filtered to the given region IDs. Uses the same triage
     * and stability gates as the overnight scheduled job.
     *
     * <p>Returns 409, with a sentence, while a forecast run is unfinished (see {@link PaidWork}).
     *
     * @param request optional region IDs — null or empty means all regions
     * @return submission result with batch ID and request count
     */
    @PostMapping("/submit-scheduled")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<BatchSubmitResult> submitScheduledBatch(
            @RequestBody(required = false) BatchSubmitRequest request) {
        return submitUnlessRunning(request, batchEvaluationService::submitScheduledBatchForRegions);
    }

    /**
     * Submits a JFDI batch — bypasses all triage gates, evaluates all dates T+0 to T+3
     * with both SUNRISE and SUNSET for every location in the selected regions.
     *
     * <p>Returns 409, with a sentence, while a forecast run is unfinished (see {@link PaidWork}).
     *
     * @param request optional region IDs — null or empty means all regions
     * @return submission result with batch ID and request count
     */
    @PostMapping("/submit-jfdi")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<BatchSubmitResult> submitJfdiBatch(
            @RequestBody(required = false) BatchSubmitRequest request) {
        return submitUnlessRunning(request, forceSubmitBatchService::submitJfdiBatch);
    }

    /**
     * Submits under the forecast claim: see {@link PaidWork}.
     *
     * @return 422 when nothing was submitted, else the result
     * @throws RunInProgressException (409, with a sentence) while a forecast run is unfinished
     */
    private ResponseEntity<BatchSubmitResult> submitUnlessRunning(BatchSubmitRequest request,
            Function<List<Long>, BatchSubmitResult> submit) {
        PaidWork.Claim claim = paidWork.begin(PaidWork.Kind.FORECAST);
        try {
            BatchSubmitResult result = OpenMeteoSource.ADMIN_RUN.call(
                    () -> submit.apply(request != null ? request.regionIds() : null));
            if (result == null) {
                return ResponseEntity.unprocessableContent().build();
            }
            return ResponseEntity.ok(result);
        } finally {
            claim.close();
        }
    }
}
