package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.client.PostcodeLookupException;
import com.gregochr.goldenhour.client.PostcodeLookupUnavailableException;
import com.gregochr.goldenhour.exception.AreaConflictException;
import com.gregochr.goldenhour.exception.FavouritesLimitException;
import com.gregochr.goldenhour.exception.InvalidParkingSpotException;
import com.gregochr.goldenhour.exception.JobDisabledByConfigException;
import com.gregochr.goldenhour.exception.NameClashException;
import com.gregochr.goldenhour.exception.NoRoadRouteException;
import com.gregochr.goldenhour.exception.RegionStateConflictException;
import com.gregochr.goldenhour.exception.RegistrationClosedException;
import com.gregochr.goldenhour.exception.RunInProgressException;
import com.gregochr.goldenhour.exception.StaleCredentialsException;
import com.gregochr.goldenhour.exception.UpstreamLookupException;
import com.gregochr.goldenhour.exception.SubRegionsLockedException;
import com.gregochr.goldenhour.exception.TripPlanLimitException;
import com.gregochr.goldenhour.service.ask.AskRefusal;
import com.gregochr.goldenhour.service.batch.OrphanedBatchException;
import org.apache.tomcat.util.http.InvalidParameterException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.NoSuchElementException;

/**
 * Translates well-known exception types to JSON error responses.
 *
 * <p>All error responses carry an {@link ErrorResponse} body with a human-readable
 * {@code error} message.
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger LOG = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    /**
     * JSON body returned for all error responses.
     *
     * @param error human-readable description of the error
     */
    public record ErrorResponse(String error) {
    }

    /**
     * Maps {@link NoSuchElementException} to HTTP 404.
     *
     * @param ex the exception
     * @return an error response body
     */
    @ExceptionHandler(NoSuchElementException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    public ErrorResponse handleNotFound(NoSuchElementException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Renders an Ask refusal in the one shape every Ask error shares, {@code {"error","code"}}, with
     * the status its code fixes (plan §2.9's table). The only place an {@link AskRefusal} becomes a
     * response.
     *
     * @param ex the refusal
     * @return the status and body its code defines
     */
    @ExceptionHandler(AskRefusal.class)
    public ResponseEntity<Map<String, String>> handleAskRefusal(AskRefusal ex) {
        return ResponseEntity.status(ex.code().status()).body(ex.body());
    }

    /**
     * Maps {@link NameClashException} to HTTP 409: the admin's area or alias name clashes with another name.
     *
     * @param ex the exception, whose message names the clash
     * @return an error response body
     */
    @ExceptionHandler(NameClashException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleNameClash(NameClashException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link JobDisabledByConfigException} to HTTP 409: the scheduled job's feature flag is off, so it
     * cannot be paused, resumed or triggered.
     *
     * @param ex the exception, whose message names the job and the config key
     * @return the error body
     */
    @ExceptionHandler(JobDisabledByConfigException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleJobDisabledByConfig(JobDisabledByConfigException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link RunInProgressException} to HTTP 409: the same paid run is still going, so it is not started again.
     *
     * @param ex the exception, whose message names what is running
     * @return an error response body
     */
    @ExceptionHandler(RunInProgressException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleRunInProgress(RunInProgressException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link OrphanedBatchException} to HTTP 409 with a sentence the admin screen shows: the batch was sent and
     * paid for but no row records it, so nothing would refuse a second press.
     *
     * @param ex the exception, carrying the Anthropic batch id
     * @return an error response body
     */
    @ExceptionHandler(OrphanedBatchException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleOrphanedBatch(OrphanedBatchException ex) {
        LOG.error("Batch {} was sent but not recorded", ex.getAnthropicBatchId(), ex);
        return new ErrorResponse("Batch " + ex.getAnthropicBatchId() + " was sent to Anthropic but could not be "
                + "saved, so its results will not arrive by themselves. Do not submit again; check the logs first.");
    }

    /**
     * Maps {@link AreaConflictException} to HTTP 409: an admin change to an area or to sub-region membership
     * that the current state forbids (a sub-region that still has members, a lost race).
     *
     * @param ex the exception, whose message says what to do instead
     * @return an error response body
     */
    @ExceptionHandler(AreaConflictException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleAreaConflict(AreaConflictException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link FavouritesLimitException} to HTTP 409: the reader already holds the most favourites allowed.
     *
     * @param ex the exception, whose message is shown to the reader
     * @return an error response body
     */
    @ExceptionHandler(FavouritesLimitException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleFavouritesLimit(FavouritesLimitException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link TripPlanLimitException} to HTTP 409: the plan already holds the most places allowed.
     *
     * @param ex the exception, whose message is shown to the reader
     * @return an error response body
     */
    @ExceptionHandler(TripPlanLimitException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleTripPlanLimit(TripPlanLimitException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link RegionStateConflictException} to HTTP 409: the change would leave a switched-on location in a
     * switched-off region.
     *
     * @param ex the exception, whose message says what to turn on or off first
     * @return an error response body
     */
    @ExceptionHandler(RegionStateConflictException.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    public ErrorResponse handleRegionStateConflict(RegionStateConflictException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link SubRegionsLockedException} to HTTP 409 {@code {error, code: SUB_REGIONS_LOCKED,
     * nextChangeOn}}: a reader's sub-region change is inside the lock (sub-regions-plan §4.3).
     *
     * @param ex the exception, carrying the first date the change is allowed
     * @return the 409 response
     */
    @ExceptionHandler(SubRegionsLockedException.class)
    public ResponseEntity<Map<String, String>> handleSubRegionsLocked(SubRegionsLockedException ex) {
        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of(
                "error", ex.getMessage(),
                "code", SubRegionsLockedException.CODE,
                "nextChangeOn", ex.getNextChangeOn().toString()));
    }

    /**
     * Maps {@link NoRoadRouteException} to HTTP 422 {@code {error, code: NO_ROAD_ROUTE, field: drivePoint}}: the
     * save would leave a location with a point no road route reaches (reach-scoped-card-plan R1c). The form reads
     * {@code code} to show its drive-point field as required. A refused parking spot answers
     * {@code field: parkingSpot} with its {@code spotIndex} instead (parking-spots-plan).
     *
     * @param ex the exception, whose message is a plain sentence for the admin
     * @return the 422 response
     */
    @ExceptionHandler(NoRoadRouteException.class)
    public ResponseEntity<Map<String, Object>> handleNoRoadRoute(NoRoadRouteException ex) {
        Integer spot = ex.spotIndex();
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("error", ex.getMessage());
        body.put("code", NoRoadRouteException.CODE);
        body.put("field", spot == null ? NoRoadRouteException.FIELD : InvalidParkingSpotException.FIELD);
        if (spot != null) {
            body.put("spotIndex", spot);
        }
        return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY).body(body);
    }

    /**
     * Maps {@link InvalidParkingSpotException} to HTTP 400 {@code {error, field: parkingSpot, spotIndex}}, so the
     * form can put the sentence on the spot's row.
     *
     * @param ex the exception, whose message names the spot
     * @return the 400 response
     */
    @ExceptionHandler(InvalidParkingSpotException.class)
    public ResponseEntity<Map<String, Object>> handleInvalidParkingSpot(InvalidParkingSpotException ex) {
        return ResponseEntity.badRequest().body(Map.of(
                "error", ex.getMessage(),
                "field", InvalidParkingSpotException.FIELD,
                "spotIndex", ex.spotIndex()));
    }

    /**
     * Maps {@link RegistrationClosedException} to HTTP 403 when the early-access cap is reached.
     *
     * @param ex the exception
     * @return an error response body
     */
    @ExceptionHandler(RegistrationClosedException.class)
    @ResponseStatus(HttpStatus.FORBIDDEN)
    public ErrorResponse handleRegistrationClosed(RegistrationClosedException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link StaleCredentialsException} to HTTP 401: the caller's session was superseded by a
     * credential change, so the client's existing session-expired path signs the reader out.
     *
     * @param ex the exception
     * @return an error response body carrying "Your session has changed. Sign in again."
     */
    @ExceptionHandler(StaleCredentialsException.class)
    @ResponseStatus(HttpStatus.UNAUTHORIZED)
    public ErrorResponse handleStaleCredentials(StaleCredentialsException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link PostcodeLookupException} — the postcode lookup worked and found nothing — to
     * HTTP 400. Until the login-registration series this fell into the catch-all and answered 500.
     *
     * @param ex the exception, whose message is fixed text by contract
     * @return an error response body
     */
    @ExceptionHandler(PostcodeLookupException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public ErrorResponse handlePostcodeNotFound(PostcodeLookupException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link PostcodeLookupUnavailableException} — the postcode service failed or could not be
     * reached — to HTTP 502 with a fixed message. The upstream's own message is never echoed.
     *
     * @param ex the exception
     * @return an error response body
     */
    @ExceptionHandler(PostcodeLookupUnavailableException.class)
    @ResponseStatus(HttpStatus.BAD_GATEWAY)
    public ErrorResponse handlePostcodeUnavailable(PostcodeLookupUnavailableException ex) {
        // The exception's message is the fixed text above by contract, so logging it carries no upstream text.
        LOG.debug("Postcode lookup unavailable: {}", ex.getMessage());
        return new ErrorResponse(PostcodeLookupUnavailableException.MESSAGE);
    }

    /**
     * Maps {@link IllegalArgumentException} to HTTP 400.
     *
     * @param ex the exception
     * @return an error response body
     */
    @ExceptionHandler(IllegalArgumentException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public ErrorResponse handleBadRequest(IllegalArgumentException ex) {
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link HttpMessageNotReadableException} to HTTP 400.
     *
     * <p>A request body that cannot be read — malformed JSON, or an enum value the server no longer
     * recognises — is the caller's error. Without this handler the catch-all below intercepts it and
     * returns 500, the same gap {@link #handleMissingParam} closed for missing parameters. It is reachable
     * whenever an enum loses a value: a stale client naming the retired value sends a well-formed body
     * that cannot be deserialised.
     *
     * <p>⚠️ The message is generic on purpose, and nothing is logged. Jackson's own message names
     * internal types and echoes caller-supplied values, so returning it would leak the one and
     * logging it would write the other into the logs unsanitised.
     *
     * @param ex the exception
     * @return a 400 response with a fixed message
     */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public ErrorResponse handleUnreadableBody(HttpMessageNotReadableException ex) {
        return new ErrorResponse("Request body could not be read");
    }

    /**
     * Maps {@link MissingServletRequestParameterException} to HTTP 400.
     *
     * <p>Without this handler the catch-all below would intercept it and return 500.
     *
     * @param ex the exception
     * @return a 400 response with the missing parameter name
     */
    @ExceptionHandler(MissingServletRequestParameterException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public ErrorResponse handleMissingParam(MissingServletRequestParameterException ex) {
        return new ErrorResponse("Missing required parameter: " + ex.getParameterName());
    }

    /**
     * Maps {@link MethodArgumentTypeMismatchException} to HTTP 400.
     *
     * <p>A query or path parameter that cannot be converted to its declared type (a non-date for a
     * {@code LocalDate}, text for a number, an unknown enum constant, an over-long string) is the caller's
     * error. Without this handler the catch-all below turns it into a 500 and logs it at ERROR.
     *
     * <p>The message is generic on purpose: the supplied value and the target type are never echoed or
     * logged. Only the parameter's name, which is declared by the server, is logged at DEBUG.
     *
     * @param ex the exception
     * @return a 400 response with a fixed message
     */
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public ErrorResponse handleParameterTypeMismatch(MethodArgumentTypeMismatchException ex) {
        LOG.debug("Rejected malformed request parameter '{}'", ex.getName());
        return new ErrorResponse("Invalid request parameter");
    }

    /**
     * Maps Tomcat's {@link InvalidParameterException} to HTTP 400.
     *
     * <p>Tomcat parses the query string lazily and, when a chunk cannot be parsed (an empty parameter
     * name such as {@code ?=} or {@code ?a=1&=2}, or a bad percent-escape), remembers the failure and
     * throws this {@link IllegalStateException} from every later {@code getParameter*} call. Spring MVC
     * makes that call while resolving a {@code @RequestParam} and while matching handlers, so without this
     * handler the catch-all below turned a malformed query string into a 500 and logged it at ERROR with
     * a stack trace. The request line is the caller's error. The message is fixed; the offending chunk
     * (which Tomcat's own message quotes) is neither echoed nor logged.
     *
     * @return a 400 response with a fixed message
     */
    @ExceptionHandler(InvalidParameterException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public ErrorResponse handleInvalidQueryString() {
        return new ErrorResponse("Invalid request parameter");
    }

    /**
     * Maps {@link HttpRequestMethodNotSupportedException} to HTTP 405 with an {@code Allow} header.
     *
     * <p>A path that exists but is not mapped for the verb used (a GET to a PUT-only path) is the
     * caller's error. Without this handler the catch-all below turned it into a 500. The message is
     * fixed; the supplied method is not echoed.
     *
     * @param ex the exception, which carries the verbs the path does accept
     * @return a 405 response with a fixed message
     */
    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ErrorResponse> handleMethodNotSupported(HttpRequestMethodNotSupportedException ex) {
        LOG.debug("Rejected unsupported request method");
        ResponseEntity.BodyBuilder response = ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED);
        HttpHeaders headers = new HttpHeaders();
        if (ex.getSupportedHttpMethods() != null && !ex.getSupportedHttpMethods().isEmpty()) {
            headers.setAllow(ex.getSupportedHttpMethods());
        }
        return response.headers(headers).body(new ErrorResponse("Request method not supported"));
    }

    /**
     * Maps {@link HttpMediaTypeNotSupportedException} to HTTP 415.
     *
     * <p>A request body sent with a content type the endpoint does not read is the caller's error.
     * The message is fixed; the supplied content type is not echoed.
     *
     * @return a 415 response with a fixed message
     */
    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    @ResponseStatus(HttpStatus.UNSUPPORTED_MEDIA_TYPE)
    public ErrorResponse handleMediaTypeNotSupported() {
        LOG.debug("Rejected unsupported request content type");
        return new ErrorResponse("Unsupported content type");
    }

    /**
     * Maps {@link MethodArgumentNotValidException} and {@link HandlerMethodValidationException} to HTTP 400.
     *
     * <p>A request body or parameter that fails its bean-validation constraints (for example a value
     * longer than the column that stores it) is the caller's error. The message is generic on purpose:
     * the rejected value is never echoed or logged.
     *
     * @return a 400 response with a fixed message
     */
    @ExceptionHandler({MethodArgumentNotValidException.class, HandlerMethodValidationException.class})
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public ErrorResponse handleValidationFailure() {
        LOG.debug("Rejected request that failed validation");
        return new ErrorResponse("Invalid request");
    }

    /**
     * Silently ignores client-disconnect notifications on async/SSE responses.
     *
     * <p>These fire when the browser closes the connection before the response is complete
     * (tab closed, navigation, network drop). There is no meaningful action to take and
     * no HTTP response can be sent, so logging at ERROR would be misleading noise.
     *
     * @param ex the disconnect exception
     */
    @ExceptionHandler(AsyncRequestNotUsableException.class)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void handleClientDisconnect(AsyncRequestNotUsableException ex) {
        LOG.debug("Client disconnected during async response: {}", ex.getMessage());
    }

    /**
     * Preserves the HTTP status from {@link ResponseStatusException}.
     *
     * @param ex the exception
     * @return a response with the exception's status code and reason
     */
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<ErrorResponse> handleResponseStatus(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(new ErrorResponse(ex.getReason()));
    }

    /**
     * Maps {@link NoResourceFoundException} to HTTP 404.
     *
     * <p>A request for a path nothing is mapped to (a stale client calling an endpoint that has been
     * retired, or a typo) is the caller's error. Without this handler the catch-all below turns it into
     * a 500 and logs it at ERROR with a stack trace. It is logged at DEBUG, without the stack.
     *
     * @param ex the exception
     * @return a 404 response with a fixed message
     */
    @ExceptionHandler(NoResourceFoundException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    public ErrorResponse handleNoResource(NoResourceFoundException ex) {
        LOG.debug("No handler for {} {}", ex.getHttpMethod(), ex.getResourcePath());
        return new ErrorResponse("Not found");
    }

    /**
     * Catch-all for unhandled runtime exceptions — logs the full stack trace and returns 500.
     *
     * <p>{@link AccessDeniedException} is re-thrown so Spring Security's filter chain
     * can convert it to a 403 response.
     *
     * @param ex the exception
     * @return a 500 response with a structured error body
     * @throws AccessDeniedException if the exception is a security authorisation failure
     */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleUnexpected(Exception ex) throws AccessDeniedException {
        if (ex instanceof AccessDeniedException ade) {
            throw ade;
        }
        LOG.error("Unhandled exception", ex);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(new ErrorResponse("An unexpected error occurred"));
    }

    /**
     * Maps {@link UpstreamLookupException} to HTTP 502 Bad Gateway: an admin-initiated lookup failed.
     *
     * @param ex the exception, whose message is safe to show
     * @return a 502 response with a structured error body
     */
    @ExceptionHandler(UpstreamLookupException.class)
    @ResponseStatus(HttpStatus.BAD_GATEWAY)
    public ErrorResponse handleUpstreamLookup(UpstreamLookupException ex) {
        LOG.warn("Upstream lookup failed: {}", ex.getMessage());
        return new ErrorResponse(ex.getMessage());
    }

    /**
     * Maps {@link RestClientResponseException} to HTTP 502 Bad Gateway.
     *
     * <p>Wraps upstream API failures (Open-Meteo, WorldTides, etc.) so callers receive a
     * consistent error shape instead of a raw 500. The upstream status code is included
     * in the message to aid diagnostics.
     *
     * @param ex the exception thrown by RestClient
     * @return a 502 response with a structured error body
     */
    @ExceptionHandler(RestClientResponseException.class)
    public ResponseEntity<ErrorResponse> handleUpstreamError(RestClientResponseException ex) {
        LOG.error("Upstream API error: status={}", ex.getStatusCode().value(), ex);
        String message = "Upstream API error: " + ex.getStatusCode().value();
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY).body(new ErrorResponse(message));
    }
}
