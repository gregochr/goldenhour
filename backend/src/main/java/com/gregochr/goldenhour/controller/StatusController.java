package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.model.StatusResponse;
import com.gregochr.goldenhour.model.StatusResponse.BuildInfo;
import com.gregochr.goldenhour.model.StatusResponse.ComponentStatus;
import com.gregochr.goldenhour.model.StatusResponse.SessionInfo;
import com.gregochr.goldenhour.service.GitInfoService;
import com.gregochr.goldenhour.service.JwtService;
import com.gregochr.goldenhour.util.Authorities;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.health.actuate.endpoint.CompositeHealthDescriptor;
import org.springframework.boot.health.actuate.endpoint.HealthDescriptor;
import org.springframework.boot.health.actuate.endpoint.HealthEndpoint;
import org.springframework.boot.health.actuate.endpoint.IndicatedHealthDescriptor;
import org.springframework.boot.info.GitProperties;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.lang.management.ManagementFactory;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/**
 * SSE endpoint that pushes enriched application status to connected clients.
 *
 * <p>Each connected client receives a {@link StatusResponse} event immediately on connection
 * and every 30 seconds thereafter. Replaces the previous polling-based
 * {@code /actuator/health} approach with a push model.
 *
 * <p>Health (including live external probes) is evaluated once per interval and broadcast to
 * every connected emitter, rather than once per emitter — see {@link #broadcastStatus()}.
 */
@RestController
@RequestMapping("/api/status")
public class StatusController {

    private static final Logger LOG = LoggerFactory.getLogger(StatusController.class);

    /** Interval between status pushes to each connected client. */
    private static final long PUSH_INTERVAL_SECONDS = 30;

    /** SSE emitter timeout — 0 means no server-side timeout (browser reconnects on drop). */
    private static final long EMITTER_TIMEOUT_MS = 0L;

    /** Components whose failure is a soft warning (DEGRADED), not a hard failure (DOWN). */
    private static final Set<String> SOFT_COMPONENTS = Set.of("mail", "openMeteo", "tideCheck", "claudeApi");

    /**
     * Components to ignore when determining overall status.
     * Rate limiters report UNKNOWN when no calls have been made yet, which is normal.
     * appVersion is purely informational and always UP.
     */
    private static final Set<String> IGNORED_COMPONENTS = Set.of("rateLimiters", "appVersion");

    /** Health indicator component names that represent external service probes. */
    private static final Set<String> PROBE_COMPONENTS = Set.of("openMeteo", "tideCheck", "claudeApi");

    private final HealthEndpoint healthEndpoint;
    private final GitProperties gitProperties;
    private final GitInfoService gitInfoService;
    private final JwtService jwtService;
    private final ScheduledExecutorService scheduler;
    private final List<EmitterEntry> emitters = new CopyOnWriteArrayList<>();
    private final Object broadcastLock = new Object();
    private volatile ScheduledFuture<?> broadcastTask;

    /**
     * Constructs a {@code StatusController}.
     *
     * @param healthEndpoint Spring Boot health endpoint bean
     * @param gitProperties  git metadata from git.properties; may hold no commit (a build without .git)
     * @param jwtService     JWT service for parsing issued-at claims
     * @param gitInfoService the commit when {@code gitProperties} has none (the GIT_COMMIT_* environment)
     */
    public StatusController(HealthEndpoint healthEndpoint,
            GitProperties gitProperties,
            JwtService jwtService,
            GitInfoService gitInfoService) {
        this.healthEndpoint = healthEndpoint;
        this.gitProperties = gitProperties;
        this.jwtService = jwtService;
        this.gitInfoService = gitInfoService;
        this.scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "status-sse-push");
            t.setDaemon(true);
            return t;
        });
    }

    /**
     * SSE stream that pushes the full {@link StatusResponse} on connection and every 30 seconds.
     *
     * @param auth    the authenticated principal (captured at connection time for session info)
     * @param request the HTTP request (used to extract JWT issued-at for login time)
     * @return the SSE emitter
     */
    @GetMapping(path = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(Authentication auth, HttpServletRequest request) {
        SessionInfo session = extractSession(auth, request);
        SseEmitter emitter = new SseEmitter(EMITTER_TIMEOUT_MS);

        // Send initial status immediately
        try {
            emitter.send(SseEmitter.event().name("status").data(buildStatus(session)));
        } catch (IOException e) {
            emitter.completeWithError(e);
            return emitter;
        }

        EmitterEntry entry = new EmitterEntry(emitter, session);
        emitters.add(entry);
        ensureBroadcastScheduled();

        emitter.onCompletion(() -> cleanup(entry));
        emitter.onTimeout(() -> cleanup(entry));
        emitter.onError(e -> cleanup(entry));

        LOG.info("SSE status stream opened for {} ({} active)", session.username(), emitters.size());
        return emitter;
    }

    /**
     * Lazily starts the single shared broadcast task on first connection. All connected
     * clients are pushed from one periodic evaluation rather than one task per client.
     */
    private void ensureBroadcastScheduled() {
        if (broadcastTask != null) {
            return;
        }
        synchronized (broadcastLock) {
            if (broadcastTask == null) {
                broadcastTask = scheduler.scheduleAtFixedRate(
                        this::broadcastStatus, PUSH_INTERVAL_SECONDS, PUSH_INTERVAL_SECONDS, TimeUnit.SECONDS);
            }
        }
    }

    /**
     * Computes one shared {@link StatusSnapshot} per invocation and pushes it, merged with
     * each client's own session info, to every connected emitter. Package-private so tests can
     * trigger a push cycle directly instead of waiting on the real scheduler.
     */
    void broadcastStatus() {
        // ⚠️ NOTHING may escape this method. It is the body of a scheduleAtFixedRate task on a
        // raw JDK executor (see the constructor), where a single uncaught exception cancels every
        // FUTURE execution — permanently. And because broadcastTask stays non-null afterwards, no
        // later connection starts a replacement: every connected client would hold its last
        // status for the life of the process, with nothing in the UI to say so.
        //
        // Before the snapshot was shared, each emitter had its own scheduled task and its own
        // guard, so a failing health evaluation cost that one client one interval. Consolidating
        // the computation consolidated the blast radius with it; this catch puts the containment
        // back where the per-task guards used to be.
        try {
            if (emitters.isEmpty()) {
                return;
            }
            StatusSnapshot snapshot = computeSnapshot();
            for (EmitterEntry entry : emitters) {
                pushSafely(entry, snapshot);
            }
        } catch (Exception e) {
            LOG.error("Status broadcast failed for this interval; {} client(s) keep their "
                    + "previous status and the next interval retries: {}",
                    emitters.size(), e.getMessage(), e);
        }
    }

    private void pushSafely(EmitterEntry entry, StatusSnapshot snapshot) {
        try {
            entry.emitter().send(SseEmitter.event().name("status").data(toResponse(snapshot, entry.session())));
        } catch (Exception e) {
            entry.emitter().completeWithError(e);
        }
    }

    private void cleanup(EmitterEntry entry) {
        emitters.remove(entry);
        LOG.debug("SSE status stream closed ({} remaining)", emitters.size());
    }

    /**
     * Assembles the full {@link StatusResponse} from health indicators, git metadata,
     * and session info.
     */
    StatusResponse buildStatus(SessionInfo session) {
        return toResponse(computeSnapshot(), session);
    }

    /**
     * Evaluates health indicators and git metadata once, independent of any client session.
     */
    private StatusSnapshot computeSnapshot() {
        HealthDescriptor root = healthEndpoint.health();
        Map<String, HealthDescriptor> components = Map.of();
        if (root instanceof CompositeHealthDescriptor composite) {
            components = composite.getComponents();
        }

        // Database status
        ComponentStatus database = toComponentStatus(components.get("db"));

        // Circuit breaker sub-components (anthropic, open-meteo)
        Map<String, ComponentStatus> services = extractServices(components);

        // Determine overall status and degraded list
        List<String> degraded = new ArrayList<>();
        boolean hardDown = false;
        for (Map.Entry<String, HealthDescriptor> e : components.entrySet()) {
            String name = e.getKey();
            if (IGNORED_COMPONENTS.contains(name)) {
                continue;
            }
            String status = e.getValue().getStatus().getCode();
            if (!"UP".equals(status) && !"UNKNOWN".equals(status)) {
                if (SOFT_COMPONENTS.contains(name)) {
                    degraded.add(name);
                } else {
                    hardDown = true;
                }
            }
        }

        String overall = hardDown ? "DOWN" : !degraded.isEmpty() ? "DEGRADED" : "UP";

        String appVersion = extractAppVersion(components.get("appVersion"));
        Instant startedAt = Instant.ofEpochMilli(ManagementFactory.getRuntimeMXBean().getStartTime());

        return new StatusSnapshot(overall, List.copyOf(degraded), database,
                services, buildInfo(), Instant.now(), appVersion, startedAt);
    }

    private StatusResponse toResponse(StatusSnapshot snapshot, SessionInfo session) {
        return new StatusResponse(snapshot.status(), snapshot.degraded(), snapshot.database(),
                snapshot.services(), snapshot.build(), session, snapshot.checkedAt(),
                snapshot.appVersion(), snapshot.startedAt());
    }

    private Map<String, ComponentStatus> extractServices(Map<String, HealthDescriptor> components) {
        Map<String, ComponentStatus> services = new LinkedHashMap<>();
        for (String name : PROBE_COMPONENTS) {
            HealthDescriptor descriptor = components.get(name);
            if (descriptor != null) {
                services.put(name, toComponentStatus(descriptor));
            }
        }
        return services;
    }

    private ComponentStatus toComponentStatus(HealthDescriptor descriptor) {
        if (descriptor == null) {
            return new ComponentStatus("UNKNOWN", null, null);
        }
        String detail = null;
        Long latencyMs = null;
        if (descriptor instanceof IndicatedHealthDescriptor indicated) {
            Map<String, Object> details = indicated.getDetails();
            if (details != null) {
                if (details.containsKey("state")) {
                    detail = String.valueOf(details.get("state"));
                }
                if (details.containsKey("latencyMs")) {
                    latencyMs = ((Number) details.get("latencyMs")).longValue();
                }
            }
        }
        return new ComponentStatus(descriptor.getStatus().getCode(), detail, latencyMs);
    }

    private String extractAppVersion(HealthDescriptor descriptor) {
        if (descriptor instanceof IndicatedHealthDescriptor indicated) {
            Map<String, Object> details = indicated.getDetails();
            if (details != null && details.containsKey("version")) {
                return String.valueOf(details.get("version"));
            }
        }
        return null;
    }

    private BuildInfo buildInfo() {
        if (gitProperties == null || !StringUtils.hasText(gitProperties.getShortCommitId())) {
            return fallbackBuildInfo();
        }
        return new BuildInfo(
                gitProperties.getShortCommitId(),
                gitProperties.getBranch(),
                gitProperties.get("commit.time"),
                "true".equals(gitProperties.get("dirty")));
    }

    /** The build as {@link GitInfoService} knows it; all null when it knows no commit. */
    private BuildInfo fallbackBuildInfo() {
        if (!StringUtils.hasText(gitInfoService.getCommitHash())) {
            return new BuildInfo(null, null, null, false);
        }
        LocalDateTime time = gitInfoService.getCommitDate();
        String branch = gitInfoService.getBranch();
        return new BuildInfo(
                gitInfoService.getCommitAbbrev(),
                StringUtils.hasText(branch) ? branch : null,
                time != null ? time.toInstant(ZoneOffset.UTC).toString() : null,
                gitInfoService.isDirty());
    }

    private SessionInfo extractSession(Authentication auth, HttpServletRequest request) {
        String username = auth != null ? auth.getName() : "anonymous";
        String role = auth != null
                ? auth.getAuthorities().stream()
                .findFirst()
                .map(GrantedAuthority::getAuthority)
                .map(a -> a.replace(Authorities.ROLE_PREFIX, ""))
                .orElse("UNKNOWN")
                : "UNKNOWN";
        Instant loginTime = extractLoginTime(request);
        return new SessionInfo(username, role, loginTime);
    }

    /**
     * Extracts the issued-at time from the JWT in the request's {@code Authorization} header.
     * A {@code token} query parameter is never read.
     */
    private Instant extractLoginTime(HttpServletRequest request) {
        try {
            String token = null;
            String authHeader = request.getHeader("Authorization");
            if (authHeader != null && authHeader.startsWith("Bearer ")) {
                token = authHeader.substring(7);
            }
            if (token != null && jwtService != null) {
                return jwtService.extractIssuedAt(token);
            }
        } catch (Exception ex) {
            LOG.debug("Could not extract login time from JWT", ex);
        }
        return null;
    }

    private record EmitterEntry(SseEmitter emitter, SessionInfo session) {
    }

    /** Health/build fields shared by every client in one push cycle; excludes per-session data. */
    private record StatusSnapshot(
            String status,
            List<String> degraded,
            ComponentStatus database,
            Map<String, ComponentStatus> services,
            BuildInfo build,
            Instant checkedAt,
            String appVersion,
            Instant startedAt) {
    }
}
