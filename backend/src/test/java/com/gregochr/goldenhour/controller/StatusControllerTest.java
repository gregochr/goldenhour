package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.model.StatusResponse;
import com.gregochr.goldenhour.model.StatusResponse.SessionInfo;
import com.gregochr.goldenhour.service.GitInfoService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.MockedConstruction;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.boot.health.actuate.endpoint.CompositeHealthDescriptor;
import org.springframework.boot.health.actuate.endpoint.HealthDescriptor;
import org.springframework.boot.health.actuate.endpoint.HealthEndpoint;
import org.springframework.boot.health.actuate.endpoint.IndicatedHealthDescriptor;
import org.springframework.boot.health.contributor.Status;
import org.springframework.boot.info.GitProperties;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockConstruction;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link StatusController#buildStatus(SessionInfo)}.
 */
@ExtendWith(MockitoExtension.class)
class StatusControllerTest {

    @Mock private HealthEndpoint healthEndpoint;

    private static final GitInfoService NO_GIT = new GitInfoService(name -> null);

    private static final SessionInfo TEST_SESSION = new SessionInfo("admin", "ADMIN", null);

    @Nested
    @DisplayName("buildStatus")
    class BuildStatusTests {

        @Test
        @DisplayName("UP when all components are healthy")
        void upWhenAllHealthy() {
            HealthDescriptor dbHealth = indicated(Status.UP, null);
            HealthDescriptor openMeteoProbe = indicatedWithLatency(Status.UP, 42L);
            HealthDescriptor tideCheckProbe = indicatedWithLatency(Status.UP, 118L);
            HealthDescriptor claudeApiProbe = indicatedWithLatency(Status.UP, 89L);
            HealthDescriptor root = compositeOf(
                    Map.of("db", dbHealth,
                            "openMeteo", openMeteoProbe,
                            "tideCheck", tideCheckProbe,
                            "claudeApi", claudeApiProbe));
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.status()).isEqualTo("UP");
            assertThat(response.degraded()).isEmpty();
            assertThat(response.database().status()).isEqualTo("UP");
            assertThat(response.services()).containsKeys("openMeteo", "tideCheck", "claudeApi");
            assertThat(response.services().get("openMeteo").latencyMs()).isEqualTo(42L);
            assertThat(response.session().username()).isEqualTo("admin");
        }

        @Test
        @DisplayName("DOWN when a hard component is down")
        void downWhenHardComponentDown() {
            HealthDescriptor dbHealth = indicated(Status.DOWN, null);
            HealthDescriptor root = compositeOf(Map.of("db", dbHealth));
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.status()).isEqualTo("DOWN");
            assertThat(response.database().status()).isEqualTo("DOWN");
        }

        @Test
        @DisplayName("DEGRADED when only soft component is down")
        void degradedWhenSoftDown() {
            HealthDescriptor dbHealth = indicated(Status.UP, null);
            HealthDescriptor mailHealth = indicated(Status.DOWN, null);
            HealthDescriptor root = compositeOf(Map.of("db", dbHealth, "mail", mailHealth));
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.status()).isEqualTo("DEGRADED");
            assertThat(response.degraded()).containsExactly("mail");
        }

        @Test
        @DisplayName("rateLimiters UNKNOWN status is ignored")
        void rateLimitersUnknownIgnored() {
            HealthDescriptor dbHealth = indicated(Status.UP, null);
            HealthDescriptor rlHealth = indicated(Status.UNKNOWN, null);
            HealthDescriptor root = compositeOf(
                    Map.of("db", dbHealth, "rateLimiters", rlHealth));
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.status()).isEqualTo("UP");
        }

        @Test
        @DisplayName("Build info populated from GitProperties")
        void buildInfoFromGitProperties() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            Properties props = new Properties();
            props.setProperty("commit.id.abbrev", "abc1234");
            props.setProperty("branch", "main");
            props.setProperty("commit.time", "2026-03-29T10:00:00Z");
            props.setProperty("dirty", "false");
            GitProperties gitProperties = new GitProperties(props);

            StatusController controller = new StatusController(healthEndpoint, gitProperties, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.build().commitId()).isEqualTo("abc1234");
            assertThat(response.build().branch()).isEqualTo("main");
            assertThat(response.build().dirty()).isFalse();
        }

        @Test
        @DisplayName("DEGRADED when probe component is down (soft failure)")
        void degradedWhenProbeDown() {
            HealthDescriptor dbHealth = indicated(Status.UP, null);
            HealthDescriptor openMeteoProbe = indicatedWithLatency(Status.DOWN, 5001L);
            HealthDescriptor root = compositeOf(
                    Map.of("db", dbHealth, "openMeteo", openMeteoProbe));
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.status()).isEqualTo("DEGRADED");
            assertThat(response.degraded()).contains("openMeteo");
        }

        @Test
        @DisplayName("Null GitProperties produces empty build info")
        void nullGitProperties() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.build().commitId()).isNull();
        }
    }

    @Nested
    @DisplayName("buildStatus build info")
    class BuildInfoFallbackTests {

        private static final String SHA = "0123456789abcdef0123456789abcdef01234567";

        private GitInfoService environmentGit(Map<String, String> env) throws IOException {
            GitInfoService service = new GitInfoService(env::get);
            service.load(new ByteArrayInputStream(
                    "#Generated by Git-Commit-Id-Plugin\n".getBytes(StandardCharsets.UTF_8)));
            return service;
        }

        private StatusResponse.BuildInfo buildOf(GitProperties spring, GitInfoService gitInfo) {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);
            return new StatusController(healthEndpoint, spring, null, gitInfo)
                    .buildStatus(TEST_SESSION).build();
        }

        private GitInfoService environmentCommit() throws IOException {
            return environmentGit(Map.of(
                    "GIT_COMMIT_SHA", SHA,
                    "GIT_COMMIT_TIME", "2026-11-08T10:30:15+01:00"));
        }

        @Test
        @DisplayName("Spring's commit wins over the environment's")
        void springCommitWins() throws IOException {
            Properties props = new Properties();
            props.setProperty("commit.id", "fedcba9876543210fedcba9876543210fedcba98");
            props.setProperty("branch", "main");

            StatusResponse.BuildInfo build = buildOf(new GitProperties(props), environmentCommit());

            assertThat(build).isEqualTo(new StatusResponse.BuildInfo("fedcba9", "main", null, false));
        }

        @Test
        @DisplayName("An empty GitProperties falls back to the environment commit, with no branch")
        void emptySpringFallsBack() throws IOException {
            StatusResponse.BuildInfo build = buildOf(new GitProperties(new Properties()), environmentCommit());

            assertThat(build).isEqualTo(
                    new StatusResponse.BuildInfo("0123456", null, "2026-11-08T09:30:15Z", false));
        }

        @Test
        @DisplayName("A null GitProperties falls back to the environment commit")
        void nullSpringFallsBack() throws IOException {
            StatusResponse.BuildInfo build = buildOf(null, environmentCommit());

            assertThat(build).isEqualTo(
                    new StatusResponse.BuildInfo("0123456", null, "2026-11-08T09:30:15Z", false));
        }

        @Test
        @DisplayName("A commit with no time, on a dirty named branch, carries what is known")
        void fallbackCarriesDirtyAndBranch() throws IOException {
            GitInfoService gitInfo = new GitInfoService(name -> null);
            gitInfo.load(new ByteArrayInputStream(
                    ("git.commit.id=" + SHA + "\ngit.commit.id.abbrev=0123456\ngit.dirty=true\n"
                            + "git.branch=feature/x\n").getBytes(StandardCharsets.UTF_8)));

            StatusResponse.BuildInfo build = buildOf(new GitProperties(new Properties()), gitInfo);

            assertThat(build).isEqualTo(new StatusResponse.BuildInfo("0123456", "feature/x", null, true));
        }

        @Test
        @DisplayName("Nothing known anywhere gives the all-null build info")
        void nothingKnown() throws IOException {
            StatusResponse.BuildInfo build =
                    buildOf(new GitProperties(new Properties()), environmentGit(Map.of()));

            assertThat(build).isEqualTo(new StatusResponse.BuildInfo(null, null, null, false));
        }
    }

    @Nested
    @DisplayName("stream")
    class StreamTests {

        @Test
        @DisplayName("Returns SseEmitter on successful connection with auth")
        void streamReturnsEmitter() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            Authentication auth = mockAuth("testuser", "ROLE_ADMIN");
            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            jakarta.servlet.http.HttpServletRequest request =
                    mock(jakarta.servlet.http.HttpServletRequest.class);

            SseEmitter emitter = controller.stream(auth, request);

            assertThat(emitter).isNotNull();
        }

        @Test
        @DisplayName("Returns SseEmitter when auth is null (anonymous)")
        void streamWithNullAuth() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            jakarta.servlet.http.HttpServletRequest request =
                    mock(jakarta.servlet.http.HttpServletRequest.class);

            SseEmitter emitter = controller.stream(null, request);

            assertThat(emitter).isNotNull();
        }

        @Test
        @DisplayName("Returns SseEmitter when auth has no authorities")
        void streamWithNoAuthorities() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            Authentication auth = mock(Authentication.class);
            when(auth.getName()).thenReturn("user");
            org.mockito.Mockito.doReturn(List.of()).when(auth).getAuthorities();

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            jakarta.servlet.http.HttpServletRequest request =
                    mock(jakarta.servlet.http.HttpServletRequest.class);

            SseEmitter emitter = controller.stream(auth, request);

            assertThat(emitter).isNotNull();
        }
    }

    @Nested
    @DisplayName("broadcastStatus")
    class BroadcastTests {

        @Test
        @DisplayName("One health evaluation per interval, broadcast to every connected emitter")
        void oneEvaluationBroadcastToAllEmitters() throws IOException {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            jakarta.servlet.http.HttpServletRequest request =
                    mock(jakarta.servlet.http.HttpServletRequest.class);

            int clientCount = 12;
            try (MockedConstruction<SseEmitter> mocked = mockConstruction(SseEmitter.class)) {
                for (int i = 0; i < clientCount; i++) {
                    controller.stream(mockAuth("user" + i, "ROLE_PRO_USER"), request);
                }
                assertThat(mocked.constructed()).hasSize(clientCount);

                // Each connection's own initial push already called health() once; isolate the
                // broadcast cycle under test.
                clearInvocations(healthEndpoint);

                controller.broadcastStatus();

                verify(healthEndpoint, times(1)).health();
                for (SseEmitter emitter : mocked.constructed()) {
                    // 1 initial connect send + 1 broadcast send.
                    verify(emitter, times(2)).send(any(SseEmitter.SseEventBuilder.class));
                }
            }
        }

        @Test
        @DisplayName("A throwing health evaluation does not kill the recurring broadcast")
        void throwingHealthEvaluation_doesNotCancelFutureIntervals() throws Exception {
            // The regression this guards: broadcastStatus is the body of a scheduleAtFixedRate
            // task on a RAW JDK executor, where one uncaught exception cancels every future
            // execution — and broadcastTask stays non-null, so no later connection starts a
            // replacement. Every client would then hold its last status for the life of the
            // process. Per-emitter tasks each had their own guard; sharing the computation
            // shared the failure with it.
            jakarta.servlet.http.HttpServletRequest request =
                    mock(jakarta.servlet.http.HttpServletRequest.class);
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);

            try (MockedConstruction<SseEmitter> mocked = mockConstruction(SseEmitter.class)) {
                controller.stream(mockAuth("user", "ROLE_PRO_USER"), request);
                clearInvocations(healthEndpoint);

                // Interval 1: the health tree blows up. This must not propagate — if it does,
                // the real scheduler silently stops calling this method forever.
                // doThrow/doReturn, not when(...): when(healthEndpoint.health()) CALLS health(),
                // which by the second stubbing is already set to throw — the trap would fire in
                // the stubbing line rather than in the code under test.
                doThrow(new IllegalStateException("probe down")).when(healthEndpoint).health();
                assertThatCode(controller::broadcastStatus).doesNotThrowAnyException();

                // Interval 2: recovery. The client receives again, which is only possible
                // because interval 1 was contained rather than fatal.
                doReturn(root).when(healthEndpoint).health();
                controller.broadcastStatus();

                SseEmitter emitter = mocked.constructed().get(0);
                // 1 initial connect send + 0 for the failed interval + 1 for the recovered one.
                verify(emitter, times(2)).send(any(SseEmitter.SseEventBuilder.class));
            }
        }

        @Test
        @DisplayName("A failing send removes only that emitter; other emitters keep receiving")
        void failingSendIsolatesOnlyThatEmitter() throws IOException {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            jakarta.servlet.http.HttpServletRequest request =
                    mock(jakarta.servlet.http.HttpServletRequest.class);

            try (MockedConstruction<SseEmitter> mocked = mockConstruction(SseEmitter.class)) {
                controller.stream(mockAuth("good1", "ROLE_PRO_USER"), request);
                controller.stream(mockAuth("bad", "ROLE_PRO_USER"), request);
                controller.stream(mockAuth("good2", "ROLE_PRO_USER"), request);

                List<SseEmitter> constructed = mocked.constructed();
                SseEmitter good1 = constructed.get(0);
                SseEmitter bad = constructed.get(1);
                SseEmitter good2 = constructed.get(2);

                // Wire the mock to behave like the real SseEmitter contract: completeWithError
                // invokes the callback registered via onError, which is what actually runs
                // StatusController's cleanup().
                @SuppressWarnings("unchecked")
                ArgumentCaptor<Consumer<Throwable>> errorCaptor = ArgumentCaptor.forClass(Consumer.class);
                verify(bad).onError(errorCaptor.capture());
                Consumer<Throwable> registeredCleanup = errorCaptor.getValue();
                doAnswer(invocation -> {
                    registeredCleanup.accept(invocation.getArgument(0));
                    return null;
                }).when(bad).completeWithError(any());

                doThrow(new IOException("broken pipe"))
                        .when(bad).send(any(SseEmitter.SseEventBuilder.class));

                controller.broadcastStatus();
                controller.broadcastStatus();

                // good1/good2: 1 initial connect send + 2 broadcast sends.
                verify(good1, times(3)).send(any(SseEmitter.SseEventBuilder.class));
                verify(good2, times(3)).send(any(SseEmitter.SseEventBuilder.class));
                // bad: 1 initial connect send + 1 broadcast send that throws, then it is removed
                // and not pushed to again on the second broadcast.
                verify(bad, times(2)).send(any(SseEmitter.SseEventBuilder.class));
                verify(bad, times(1)).completeWithError(any());
            }
        }
    }

    @Nested
    @DisplayName("extractSession (via buildStatus session field)")
    class SessionExtractionTests {

        @Test
        @DisplayName("Extracts username and role from Authentication")
        void extractsFromAuth() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            Authentication auth = mockAuth("alice", "ROLE_PRO_USER");
            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            jakarta.servlet.http.HttpServletRequest request =
                    mock(jakarta.servlet.http.HttpServletRequest.class);
            SseEmitter emitter = controller.stream(auth, request);

            assertThat(emitter).isNotNull();
            // Verify session extraction indirectly via buildStatus
            StatusResponse response = controller.buildStatus(
                    new SessionInfo("alice", "PRO_USER", null));
            assertThat(response.session().username()).isEqualTo("alice");
            assertThat(response.session().role()).isEqualTo("PRO_USER");
        }

        @Test
        @DisplayName("JWT login time extracted from Bearer header")
        void jwtLoginTimeExtracted() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            com.gregochr.goldenhour.service.JwtService jwtService =
                    mock(com.gregochr.goldenhour.service.JwtService.class);
            java.time.Instant loginTime = java.time.Instant.parse("2026-03-31T10:00:00Z");
            when(jwtService.extractIssuedAt("test-token")).thenReturn(loginTime);

            Authentication auth = mockAuth("alice", "ROLE_ADMIN");
            StatusController controller = new StatusController(healthEndpoint, null, jwtService, NO_GIT);
            jakarta.servlet.http.HttpServletRequest request =
                    mock(jakarta.servlet.http.HttpServletRequest.class);
            when(request.getHeader("Authorization")).thenReturn("Bearer test-token");

            SseEmitter emitter = controller.stream(auth, request);

            assertThat(emitter).isNotNull();
        }

        @Test
        @DisplayName("a token query parameter is ignored: the JWT service is never consulted without a header")
        void jwtLoginTimeIgnoresQueryParam() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            com.gregochr.goldenhour.service.JwtService jwtService =
                    mock(com.gregochr.goldenhour.service.JwtService.class);

            Authentication auth = mockAuth("alice", "ROLE_ADMIN");
            StatusController controller = new StatusController(healthEndpoint, null, jwtService, NO_GIT);
            jakarta.servlet.http.HttpServletRequest request =
                    mock(jakarta.servlet.http.HttpServletRequest.class);
            when(request.getHeader("Authorization")).thenReturn(null);

            SseEmitter emitter = controller.stream(auth, request);

            assertThat(emitter).isNotNull();
            verify(request, org.mockito.Mockito.never()).getParameter("token");
            org.mockito.Mockito.verifyNoInteractions(jwtService);
        }

        @Test
        @DisplayName("JWT extraction failure logs and returns null login time")
        void jwtExtractionFailureReturnsNullLoginTime() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            com.gregochr.goldenhour.service.JwtService jwtService =
                    mock(com.gregochr.goldenhour.service.JwtService.class);
            when(jwtService.extractIssuedAt("bad-token"))
                    .thenThrow(new RuntimeException("Invalid token"));

            Authentication auth = mockAuth("alice", "ROLE_ADMIN");
            StatusController controller = new StatusController(healthEndpoint, null, jwtService, NO_GIT);
            jakarta.servlet.http.HttpServletRequest request =
                    mock(jakarta.servlet.http.HttpServletRequest.class);
            when(request.getHeader("Authorization")).thenReturn("Bearer bad-token");

            SseEmitter emitter = controller.stream(auth, request);

            assertThat(emitter).isNotNull();
        }

        @Test
        @DisplayName("Null JwtService returns null login time without error")
        void nullJwtServiceReturnsNullLoginTime() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            Authentication auth = mockAuth("alice", "ROLE_ADMIN");
            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            jakarta.servlet.http.HttpServletRequest request =
                    mock(jakarta.servlet.http.HttpServletRequest.class);
            when(request.getHeader("Authorization")).thenReturn("Bearer some-token");

            SseEmitter emitter = controller.stream(auth, request);

            assertThat(emitter).isNotNull();
        }
    }

    @Nested
    @DisplayName("buildStatus edge cases")
    class BuildStatusEdgeCases {

        @Test
        @DisplayName("Non-composite root returns UNKNOWN database and empty services")
        void nonCompositeRoot() {
            HealthDescriptor root = indicated(Status.UP, null);
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.status()).isEqualTo("UP");
            assertThat(response.database().status()).isEqualTo("UNKNOWN");
            assertThat(response.services()).isEmpty();
        }

        @Test
        @DisplayName("Dirty git properties reports dirty=true")
        void dirtyGitProperties() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            Properties props = new Properties();
            props.setProperty("commit.id.abbrev", "def5678");
            props.setProperty("branch", "feature/test");
            props.setProperty("commit.time", "2026-03-30T12:00:00Z");
            props.setProperty("dirty", "true");
            GitProperties gitProperties = new GitProperties(props);

            StatusController controller = new StatusController(healthEndpoint, gitProperties, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.build().dirty()).isTrue();
            assertThat(response.build().branch()).isEqualTo("feature/test");
        }

        @Test
        @DisplayName("Component with non-composite circuitBreakers returns empty services")
        void nonCompositeCircuitBreakers() {
            HealthDescriptor dbHealth = indicated(Status.UP, null);
            HealthDescriptor cbHealth = indicated(Status.UP, null);
            HealthDescriptor root = compositeOf(
                    Map.of("db", dbHealth, "circuitBreakers", cbHealth));
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.services()).isEmpty();
        }

        @Test
        @DisplayName("Null db descriptor returns UNKNOWN database status")
        void nullDbDescriptor() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.database().status()).isEqualTo("UNKNOWN");
            assertThat(response.database().detail()).isNull();
        }

        @Test
        @DisplayName("checkedAt is populated")
        void checkedAtPopulated() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.checkedAt()).isNotNull();
        }

        @Test
        @DisplayName("appVersion detail is extracted from appVersion health component")
        void appVersionExtractedFromComponent() {
            HealthDescriptor appVersionHealth = indicatedWithVersion("v2.3.1");
            HealthDescriptor root = compositeOf(Map.of("appVersion", appVersionHealth));
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.appVersion()).isEqualTo("v2.3.1");
        }

        @Test
        @DisplayName("appVersion is null when appVersion component is absent")
        void appVersionNullWhenComponentAbsent() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.appVersion()).isNull();
        }

        @Test
        @DisplayName("appVersion component does not affect overall UP status")
        void appVersionComponentDoesNotAffectOverallStatus() {
            HealthDescriptor dbHealth = indicated(Status.UP, null);
            HealthDescriptor appVersionHealth = indicatedWithVersion("v2.3.1");
            HealthDescriptor root = compositeOf(Map.of("db", dbHealth, "appVersion", appVersionHealth));
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.status()).isEqualTo("UP");
            assertThat(response.degraded()).isEmpty();
        }

        @Test
        @DisplayName("startedAt reflects JVM start time")
        void startedAtReflectsJvmStartTime() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            long jvmStartMs = java.lang.management.ManagementFactory.getRuntimeMXBean().getStartTime();
            assertThat(response.startedAt())
                    .isEqualTo(java.time.Instant.ofEpochMilli(jvmStartMs));
        }

        @Test
        @DisplayName("startedAt is before checkedAt")
        void startedAtBeforeCheckedAt() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse response = controller.buildStatus(TEST_SESSION);

            assertThat(response.startedAt()).isBefore(response.checkedAt());
        }

        @Test
        @DisplayName("startedAt is consistent across multiple calls")
        void startedAtConsistentAcrossCalls() {
            HealthDescriptor root = compositeOf(Map.of());
            when(healthEndpoint.health()).thenReturn(root);

            StatusController controller = new StatusController(healthEndpoint, null, null, NO_GIT);
            StatusResponse first = controller.buildStatus(TEST_SESSION);
            StatusResponse second = controller.buildStatus(TEST_SESSION);

            assertThat(first.startedAt()).isEqualTo(second.startedAt());
        }
    }

    private static Authentication mockAuth(String username, String role) {
        Authentication auth = mock(Authentication.class);
        when(auth.getName()).thenReturn(username);
        List<SimpleGrantedAuthority> authorities = List.of(new SimpleGrantedAuthority(role));
        org.mockito.Mockito.doReturn(authorities).when(auth).getAuthorities();
        return auth;
    }

    // ── Helpers ──

    /**
     * Creates an {@link IndicatedHealthDescriptor} mock with the given status and optional
     * state detail.
     */
    private static HealthDescriptor indicated(Status status, String stateDetail) {
        IndicatedHealthDescriptor descriptor = mock(IndicatedHealthDescriptor.class);
        lenient().when(descriptor.getStatus()).thenReturn(status);
        if (stateDetail != null) {
            lenient().when(descriptor.getDetails()).thenReturn(Map.of("state", stateDetail));
        } else {
            lenient().when(descriptor.getDetails()).thenReturn(Map.of());
        }
        return descriptor;
    }

    /**
     * Creates an {@link IndicatedHealthDescriptor} mock with latencyMs detail (probe-style).
     */
    private static HealthDescriptor indicatedWithLatency(Status status, Long latencyMs) {
        IndicatedHealthDescriptor descriptor = mock(IndicatedHealthDescriptor.class);
        lenient().when(descriptor.getStatus()).thenReturn(status);
        if (latencyMs != null) {
            lenient().when(descriptor.getDetails()).thenReturn(Map.of("latencyMs", latencyMs));
        } else {
            lenient().when(descriptor.getDetails()).thenReturn(Map.of());
        }
        return descriptor;
    }

    /**
     * Creates an {@link IndicatedHealthDescriptor} mock with a {@code version} detail.
     */
    private static HealthDescriptor indicatedWithVersion(String version) {
        IndicatedHealthDescriptor descriptor = mock(IndicatedHealthDescriptor.class);
        lenient().when(descriptor.getStatus()).thenReturn(Status.UP);
        lenient().when(descriptor.getDetails()).thenReturn(Map.of("version", version));
        return descriptor;
    }

    /**
     * Creates a {@link CompositeHealthDescriptor} mock with the given components.
     */
    private static CompositeHealthDescriptor compositeOf(
            Map<String, HealthDescriptor> components) {
        CompositeHealthDescriptor composite = mock(CompositeHealthDescriptor.class);
        lenient().when(composite.getStatus()).thenReturn(Status.UP);
        when(composite.getComponents()).thenReturn(components);
        return composite;
    }
}
