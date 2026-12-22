# Multi-stage build for Spring Boot application
FROM eclipse-temurin:25-jdk-alpine AS builder
RUN apk add --no-cache maven git
WORKDIR /app

# Layer 1: Copy POM + settings
COPY backend/pom.xml pom.xml
COPY backend/.m2/settings.xml /root/.m2/settings.xml
# Stage solar-utils to a temp path so it can be installed into the cache-mounted .m2
COPY backend/.m2/repository/com/gregochr/solar-utils /tmp/solar-utils-repo/com/gregochr/solar-utils

# Maven Central can answer 429 to the cold-cache download. Maven's default retries give up after 30 s
# (3 retries, 5+10+15 s), which failed a release; these wait about six minutes per file when there is no
# Retry-After. Left unquoted at each use so it splits into separate arguments.
ARG MAVEN_RETRY="-Daether.connector.http.retryHandler.count=8 -Daether.connector.http.retryHandler.interval=10000 -Daether.connector.http.retryHandler.intervalMax=600000"

# Install solar-utils into the BuildKit cache volume and resolve all dependencies.
# The cache mount persists across builds on this host — dependency download is a one-time cost.
RUN --mount=type=cache,target=/root/.m2 \
    cp -r /tmp/solar-utils-repo/com /root/.m2/repository/ && \
    mvn dependency:go-offline -B $MAVEN_RETRY

# Layer 2: Copy config files and source code, then build
COPY backend/checkstyle.xml backend/checkstyle-suppressions.xml backend/checkstyle-metrics.xml backend/checkstyle-metrics-suppressions.xml backend/spotbugs-exclude.xml backend/dependency-check-suppressions.xml ./
COPY backend/src src
# Note: not using -o (offline). dependency:go-offline above misses some transitives
# (e.g. org.jetbrains:annotations:13.0 via anthropic-java → kotlin-stdlib), which
# breaks strict-offline package on a cold cache. The cache mount still gives the
# perf benefit; we just allow online fallback for missed transitives.
RUN --mount=type=cache,target=/root/.m2 \
    mvn package -DskipTests -Dspring-boot.run.profiles=prod $MAVEN_RETRY

# Runtime image
FROM eclipse-temurin:25-jre-alpine
RUN apk add --no-cache curl

# Create non-root user for security
RUN addgroup -g 1001 appgroup && \
    adduser -D -u 1001 -G appgroup appuser

WORKDIR /app
COPY --from=builder /app/target/*.jar app.jar
RUN mkdir -p /app/logs && chown appuser:appgroup /app/logs

# Health check: the db-only `container` group, so an Open-Meteo/Claude/WorldTides outage never marks
# the container unhealthy. Images from before that group existed answer 404 there, so fall back to the
# aggregate; a current image only reaches the fallback if the group itself fails, and then the
# aggregate is DOWN too, so behaviour is unchanged.
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD curl -f http://localhost:8082/actuator/health/container || curl -f http://localhost:8082/actuator/health || exit 1

USER appuser
EXPOSE 8082

ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}

# The commit this image was built from (deploy.yml passes them; the image has no .git, so git.properties
# holds no commit: only the plugin's comment line). GitInfoService falls back to these, so every Sky Eval run
# records its version and /actuator/info and the status panel can name the running build.
ARG GIT_COMMIT_SHA=
ARG GIT_COMMIT_TIME=
ARG GIT_COMMIT_MESSAGE=
ENV GIT_COMMIT_SHA=${GIT_COMMIT_SHA}
ENV GIT_COMMIT_TIME=${GIT_COMMIT_TIME}
ENV GIT_COMMIT_MESSAGE=${GIT_COMMIT_MESSAGE}

# Compact object headers (JEP 519): smaller object headers, so a smaller heap. In the ENTRYPOINT, not in compose's
# JAVA_TOOL_OPTIONS (which replaces any image ENV of the same name), so the image carries it wherever it runs. There is no
# AppCDS or AOT cache here; one would have to be created with the same flag.
ENTRYPOINT ["java", "-XX:+UseCompactObjectHeaders", "-jar", "/app/app.jar", "--spring.profiles.active=prod"]
