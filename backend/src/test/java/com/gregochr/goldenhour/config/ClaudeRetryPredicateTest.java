package com.gregochr.goldenhour.config;

import com.anthropic.errors.AnthropicServiceException;
import com.anthropic.errors.BadRequestException;
import com.gregochr.goldenhour.AnthropicErrorFixtures;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link ClaudeRetryPredicate}.
 */
class ClaudeRetryPredicateTest {

    private final ClaudeRetryPredicate predicate = new ClaudeRetryPredicate();

    @Test
    @DisplayName("Returns true for 500 internal server error")
    void test_500_returnsTrue() {
        AnthropicServiceException ex = buildException(500, "Internal server error");

        assertThat(predicate.test(ex)).isTrue();
    }

    @Test
    @DisplayName("Returns true for 529 overloaded error")
    void test_529_returnsTrue() {
        AnthropicServiceException ex = buildException(529, "overloaded");

        assertThat(predicate.test(ex)).isTrue();
    }

    @Test
    @DisplayName("Returns true for 400 content filtering error")
    void test_400_contentFiltering_returnsTrue() {
        AnthropicServiceException ex = buildException(400,
                "Output blocked by content filtering policy");

        assertThat(predicate.test(ex)).isTrue();
    }

    @Test
    @DisplayName("Returns false for 400 non-content-filter error")
    void test_400_otherError_returnsFalse() {
        AnthropicServiceException ex = buildException(400,
                "invalid_request_error: max_tokens must be positive");

        assertThat(predicate.test(ex)).isFalse();
    }

    @Test
    @DisplayName("Returns false for 429 rate limit error")
    void test_429_returnsFalse() {
        AnthropicServiceException ex = buildException(429, "rate_limit_exceeded");

        assertThat(predicate.test(ex)).isFalse();
    }

    @Test
    @DisplayName("Returns false for 401 (rejected key) and 403: retrying cannot fix them")
    void test_401and403_returnFalse() {
        assertThat(predicate.test(buildException(401, "invalid x-api-key"))).isFalse();
        assertThat(predicate.test(buildException(403, "permission denied"))).isFalse();
    }

    @Test
    @DisplayName("isContentFilter is true only for a 400 naming content filtering")
    void isContentFilter_only400WithMessage() {
        assertThat(ClaudeRetryPredicate.isContentFilter(buildException(400, "blocked by content filtering")))
                .isTrue();
        assertThat(ClaudeRetryPredicate.isContentFilter(buildException(400, "bad request"))).isFalse();
        assertThat(ClaudeRetryPredicate.isContentFilter(buildException(500, "content filtering"))).isFalse();
    }

    @Test
    @DisplayName("isContentFilter reads the API's error.message from a real exception body")
    void isContentFilter_apiMessage_isDetected() {
        BadRequestException ex = AnthropicErrorFixtures.badRequest("Output blocked by content filtering policy", null);

        assertThat(ClaudeRetryPredicate.isContentFilter(ex)).isTrue();
        assertThat(predicate.test(ex)).isTrue();
    }

    @Test
    @DisplayName("isContentFilter is false for a real 400 whose body does not name content filtering")
    void isContentFilter_realBodyWithoutPhrase_isFalse() {
        BadRequestException ex =
                AnthropicErrorFixtures.badRequest("max_tokens must be positive", "contract_spend_limit_reached");

        assertThat(ClaudeRetryPredicate.isContentFilter(ex)).isFalse();
        assertThat(predicate.test(ex)).isFalse();
    }

    @Test
    @DisplayName("isContentFilter falls back to getMessage() when the API message is absent")
    void isContentFilter_getMessageOnly_isDetected() {
        AnthropicServiceException ex = buildException(400, "400: blocked by content filtering");
        when(ex.apiMessage()).thenReturn(Optional.empty());

        assertThat(ClaudeRetryPredicate.isContentFilter(ex)).isTrue();
    }

    @Test
    @DisplayName("Returns false for non-AnthropicServiceException")
    void test_otherException_returnsFalse() {
        assertThat(predicate.test(new RuntimeException("timeout"))).isFalse();
    }

    @Test
    @DisplayName("Returns false for 400 with null message")
    void test_400_nullMessage_returnsFalse() {
        AnthropicServiceException ex = buildException(400, null);

        assertThat(predicate.test(ex)).isFalse();
    }

    private AnthropicServiceException buildException(int statusCode, String message) {
        AnthropicServiceException ex = mock(AnthropicServiceException.class);
        when(ex.statusCode()).thenReturn(statusCode);
        when(ex.getMessage()).thenReturn(message);
        return ex;
    }
}
