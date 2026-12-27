package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.config.AskAdmissionInterceptor;
import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.repository.RegionRepository;
import com.gregochr.goldenhour.service.ask.AskErrorCode;
import com.gregochr.goldenhour.service.ask.AskReadyOpenStore;
import com.gregochr.goldenhour.service.ask.AskReadyServing;
import com.gregochr.goldenhour.service.ask.AskRefusal;
import com.gregochr.goldenhour.service.ask.AskRequest;
import com.gregochr.goldenhour.service.ask.AskScope;
import com.gregochr.goldenhour.service.ask.AskScopes;
import com.gregochr.goldenhour.service.ask.AskService;
import com.gregochr.goldenhour.service.ask.ReadyQuestion;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;
import java.util.Optional;

/**
 * Ask PhotoCast's reader-facing endpoints (plan §2.9): {@code GET /api/ask/ready}, the press counter
 * {@code POST /api/ask/ready/{id}/opened} and the typed {@code POST /api/ask}.
 *
 * <p>Bearer, <b>PRO_USER and ADMIN only</b> (Ask is a Pro feature). The real gate is
 * {@code SecurityConfig}'s {@code /api/ask/**} matcher, which runs in the security chain ahead of
 * {@code AskBodyLimitFilter}, {@code AskFlagInterceptor} and {@code AskAdmissionInterceptor}, so a
 * LITE caller is refused 403 {@code NOT_ENTITLED} before the body is read, anything is counted, or the
 * flag is consulted. The class-level {@code @PreAuthorize} is a second layer and the visible marker.
 * While {@code photocast.ask.enabled} is false every endpoint here is 404 for an entitled caller,
 * answered by {@code AskFlagInterceptor} before the request reaches this class, so a switched-off
 * feature has no surface and this class never checks the flag.
 */
@PreAuthorize("hasAnyRole('PRO_USER','ADMIN')")
@RestController
@RequestMapping("/api/ask")
public class AskController {

    private static final Logger LOG = LoggerFactory.getLogger(AskController.class);

    private final AskReadyServing readyServing;
    private final RegionRepository regionRepository;
    private final AskService askService;
    private final AskReadyOpenStore readyOpenStore;

    /**
     * Constructs the controller.
     *
     * @param readyServing     serves the Ready answers
     * @param regionRepository validates a region scope
     * @param askService       answers typed questions
     * @param readyOpenStore   counts the Ready answers that are opened
     */
    public AskController(AskReadyServing readyServing, RegionRepository regionRepository,
            AskService askService, AskReadyOpenStore readyOpenStore) {
        this.readyServing = readyServing;
        this.regionRepository = regionRepository;
        this.askService = askService;
        this.readyOpenStore = readyOpenStore;
    }

    /**
     * A typed question. Runs the guards in the plan's order ({@link AskService}); every refusal is
     * {@code {"error","code"}} (plan §2.9's table), rendered by the shared {@code AskRefusal} handler.
     * Never ETag-filtered: a POST is not a revalidatable read, and the answer is personal.
     *
     * <p>The per-user rate limit has already been applied by {@code AskAdmissionInterceptor}, before
     * the body was converted, and left the admitted user on a request attribute. Only if that attribute
     * is absent (the interceptor did not run) does this call {@code admit} itself, so a request is
     * counted exactly once either way.
     *
     * @param request the question, optional window, regions and view
     * @param auth    the asker
     * @param http    the request, carrying the user the interceptor admitted
     * @return 200 with the answer; 404 while Ask is switched off; the error table's 400, 429, 502 or
     *         503 otherwise
     */
    @PostMapping
    public ResponseEntity<?> ask(@RequestBody(required = false) AskRequest request,
            Authentication auth, HttpServletRequest http) {
        AppUserEntity user = http.getAttribute(AskAdmissionInterceptor.ADMITTED_USER_ATTRIBUTE)
                instanceof AppUserEntity admitted ? admitted : askService.admit(auth);
        return ResponseEntity.ok(askService.ask(user, request));
    }

    /**
     * A body that cannot be read (malformed JSON, a wrong type) is the same {@code INVALID} refusal as
     * any other bad question, so the one error shape holds. Controller-local, so it wins over the
     * application-wide handler, which has no {@code code}. The message is fixed: Jackson's own names
     * internal types and echoes caller-supplied values.
     *
     * @param ex the unreadable-body exception
     * @return 400 {@code {"error","code":"INVALID"}}
     */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<?> unreadableBody(HttpMessageNotReadableException ex) {
        // The type only: Jackson's message names internal types and echoes caller-supplied values.
        LOG.debug("[ASK] Unreadable request body: {}", ex.getClass().getSimpleName());
        AskRefusal refusal = new AskRefusal(AskErrorCode.INVALID, "The request body could not be read.");
        return ResponseEntity.status(refusal.code().status()).body(refusal.body());
    }

    /**
     * The Ready questions of a scope that are still true against live data, each with its answer
     * (plan §2.4). A question whose stored answer no longer agrees with the live forecast is left
     * out whole, never served with stale prose.
     *
     * <p>User-independent, so it is ETag-revalidated ({@code HttpCachingConfig}); the query string
     * does not affect the match, since the filter reads the request URI.
     *
     * @param scope {@code all} (the default), or the id of an enabled region
     * @return 200 with the questions; 400 for a scope that is neither {@code all} nor an enabled
     *         region's id; 404 while Ask is switched off
     */
    @GetMapping("/ready")
    public ResponseEntity<?> getReady(@RequestParam(name = "scope", defaultValue = "all") String scope) {
        Optional<AskScope> resolved = AskScopes.fromParameter(regionRepository, scope);
        if (resolved.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error",
                    "The scope must be 'all' or the id of an enabled region."));
        }
        return ResponseEntity.ok(readyServing.serve(resolved.get()));
    }

    /**
     * Counts that a Ready answer was opened. No body, and no user recorded, only the caller's role. The
     * allowance, the rate limit and Claude are not touched, and a count that fails is still 204.
     *
     * @param id   a {@link ReadyQuestion} name
     * @param auth the caller, whose role is counted
     * @return 204; 400 {@code INVALID} for any other name; 404 while Ask is switched off
     */
    @PostMapping("/ready/{id}/opened")
    public ResponseEntity<Void> opened(@PathVariable("id") String id, Authentication auth) {
        ReadyQuestion question = ReadyQuestion.fromName(id).orElseThrow(
                () -> new AskRefusal(AskErrorCode.INVALID, "That is not a ready question."));
        readyOpenStore.record(question, auth);
        return ResponseEntity.noContent().build();
    }
}
