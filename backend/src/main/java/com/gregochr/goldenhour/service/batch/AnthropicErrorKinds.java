package com.gregochr.goldenhour.service.batch;

import com.anthropic.models.ErrorObject;

import java.util.List;
import java.util.function.Function;
import java.util.function.Predicate;

/**
 * The nine Anthropic error variants a batch result can carry, in the order they are tested: each
 * pairs the SDK's {@code isXError()} predicate with the wire type string and the variant's message.
 */
final class AnthropicErrorKinds {

    /** Type string returned when no variant matches. */
    private static final String UNKNOWN_TYPE = "unknown";

    /**
     * One error variant.
     *
     * @param matches the SDK predicate that recognises the variant
     * @param type    the wire type string
     * @param message reads the variant's message
     */
    private record Kind(Predicate<ErrorObject> matches, String type, Function<ErrorObject, String> message) { }

    private static final List<Kind> KINDS = List.of(
            new Kind(ErrorObject::isOverloadedError, "overloaded_error",
                    e -> e.asOverloadedError().message()),
            new Kind(ErrorObject::isInvalidRequestError, "invalid_request_error",
                    e -> e.asInvalidRequestError().message()),
            new Kind(ErrorObject::isRateLimitError, "rate_limit_error",
                    e -> e.asRateLimitError().message()),
            new Kind(ErrorObject::isAuthenticationError, "authentication_error",
                    e -> e.asAuthenticationError().message()),
            new Kind(ErrorObject::isBillingError, "billing_error",
                    e -> e.asBillingError().message()),
            new Kind(ErrorObject::isPermissionError, "permission_error",
                    e -> e.asPermissionError().message()),
            new Kind(ErrorObject::isNotFoundError, "not_found_error",
                    e -> e.asNotFoundError().message()),
            new Kind(ErrorObject::isTimeoutError, "timeout_error",
                    e -> e.asTimeoutError().message()),
            new Kind(ErrorObject::isApiError, "api_error",
                    e -> e.asApiError().message()));

    private AnthropicErrorKinds() {
    }

    /**
     * Resolves the Anthropic error type string.
     *
     * @param err the error object
     * @return the wire type, or {@code "unknown"}
     */
    static String type(ErrorObject err) {
        return KINDS.stream().filter(kind -> kind.matches().test(err)).findFirst()
                .map(Kind::type).orElse(UNKNOWN_TYPE);
    }

    /**
     * Extracts the error message.
     *
     * @param err the error object
     * @return the variant's message, or {@code err.toString()} when no variant matches
     */
    static String message(ErrorObject err) {
        return KINDS.stream().filter(kind -> kind.matches().test(err)).findFirst()
                .map(kind -> kind.message().apply(err)).orElseGet(err::toString);
    }
}
