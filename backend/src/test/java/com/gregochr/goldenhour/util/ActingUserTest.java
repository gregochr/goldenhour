package com.gregochr.goldenhour.util;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * Who {@link ActingUser} names, with and without an authenticated caller.
 */
class ActingUserTest {

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("names the authenticated caller")
    void namesTheCaller() {
        SecurityContextHolder.getContext().setAuthentication(new TestingAuthenticationToken("ada", "x"));

        assertThat(ActingUser.name()).isEqualTo("ada");
    }

    @Test
    @DisplayName("says unknown when nobody is authenticated")
    void unknownWithoutACaller() {
        assertThat(ActingUser.name()).isEqualTo("unknown");
    }

    @Test
    @DisplayName("says unknown for an authentication with no name")
    void unknownWithoutAName() {
        SecurityContextHolder.getContext().setAuthentication(mock(Authentication.class));

        assertThat(ActingUser.name()).isEqualTo("unknown");
    }
}
