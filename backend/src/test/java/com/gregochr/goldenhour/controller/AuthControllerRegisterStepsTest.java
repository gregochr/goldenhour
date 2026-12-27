package com.gregochr.goldenhour.controller;

import java.util.HashMap;
import java.util.Map;

import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.service.AuthAttemptLimiter;
import com.gregochr.goldenhour.service.AuthenticationService;
import com.gregochr.goldenhour.service.JwtService;
import com.gregochr.goldenhour.service.PasswordResetService;
import com.gregochr.goldenhour.service.RegistrationService;
import com.gregochr.goldenhour.service.TurnstileGate;
import com.gregochr.goldenhour.service.TurnstileService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.ResponseEntity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * The two refusal steps {@link AuthController#register} runs before it registers anyone: the shape of the
 * username and email, then the CAPTCHA and the terms. Each branch is driven through the endpoint method with exact
 * status and body, and with the collaborators' calls (or the absence of them) checked.
 */
class AuthControllerRegisterStepsTest {

    private static final String TERMS_ERROR =
            "You must accept the Terms & Conditions and Privacy Policy to register.";

    private final RegistrationService registrationService = mock(RegistrationService.class);
    private final TurnstileService turnstileService = mock(TurnstileService.class);
    private final AuthController controller = new AuthController(mock(AuthenticationService.class),
            mock(AppUserRepository.class), registrationService, turnstileService, mock(TurnstileGate.class),
            mock(AuthAttemptLimiter.class), mock(JwtService.class), mock(PasswordResetService.class));

    private static Map<String, String> body(String username, String email) {
        Map<String, String> body = new HashMap<>();
        body.put("username", username);
        body.put("email", email);
        body.put("turnstileToken", "cf-token");
        body.put("termsAccepted", "true");
        return body;
    }

    private void assertRefused(ResponseEntity<Map<String, Object>> response, int status, String error) {
        assertThat(response.getStatusCode().value()).isEqualTo(status);
        assertThat(response.getBody()).isEqualTo(Map.of("error", error));
        verifyNoInteractions(registrationService);
    }

    @Test
    @DisplayName("a null username is a 400 and the CAPTCHA is never consulted")
    void register_nullUsername_is400AndNoCaptchaCall() {
        assertRefused(controller.register(body(null, "a@b.co")), 400, "Username and email are required");
        verifyNoInteractions(turnstileService);
    }

    @Test
    @DisplayName("a blank username is a 400")
    void register_blankUsername_is400() {
        assertRefused(controller.register(body("   ", "a@b.co")), 400, "Username and email are required");
    }

    @Test
    @DisplayName("a null email is a 400")
    void register_nullEmail_is400() {
        assertRefused(controller.register(body("alice", null)), 400, "Username and email are required");
    }

    @Test
    @DisplayName("a blank email is a 400")
    void register_blankEmail_is400() {
        assertRefused(controller.register(body("alice", " ")), 400, "Username and email are required");
    }

    @Test
    @DisplayName("a username that breaks the pattern is a 400 naming the rule")
    void register_badUsernamePattern_is400() {
        assertRefused(controller.register(body("ab", "a@b.co")), 400,
                "Username must be 3-30 characters: letters, numbers, hyphens, or underscores");
    }

    @Test
    @DisplayName("the anonymous principal's name is a 409 whatever its case, and the CAPTCHA is not consulted")
    void register_anonymousUserName_is409() {
        assertRefused(controller.register(body("AnonymousUser", "a@b.co")), 409, "Username already exists");
        verifyNoInteractions(turnstileService);
    }

    @Test
    @DisplayName("an email without a domain dot is a 400")
    void register_invalidEmail_is400() {
        assertRefused(controller.register(body("alice", "alice@localhost")), 400, "Invalid email address");
    }

    @Test
    @DisplayName("a valid-shaped email with a non-ASCII character is a 400 with the ASCII sentence")
    void register_nonAsciiEmail_is400() {
        assertRefused(controller.register(body("alice", "josé@example.com")), 400,
                "Please use an email address without accented or non-Latin characters");
        verifyNoInteractions(turnstileService);
    }

    @Test
    @DisplayName("a failed CAPTCHA is a 400, is checked with the supplied token, and beats the terms check")
    void register_captchaFails_is400BeforeTerms() {
        Map<String, String> body = body("alice", "a@b.co");
        body.put("termsAccepted", "false");
        when(turnstileService.verify("cf-token")).thenReturn(false);

        assertRefused(controller.register(body), 400, "CAPTCHA verification failed. Please try again.");
    }

    @Test
    @DisplayName("a missing CAPTCHA token is passed on as null")
    void register_noCaptchaToken_verifiesNull() {
        Map<String, String> body = body("alice", "a@b.co");
        body.remove("turnstileToken");
        when(turnstileService.verify(null)).thenReturn(false);

        assertRefused(controller.register(body), 400, "CAPTCHA verification failed. Please try again.");
        verify(turnstileService).verify(null);
    }

    @Test
    @DisplayName("terms not accepted (absent) is a 400 after the CAPTCHA passes")
    void register_termsAbsent_is400() {
        Map<String, String> body = body("alice", "a@b.co");
        body.remove("termsAccepted");
        when(turnstileService.verify("cf-token")).thenReturn(true);

        assertRefused(controller.register(body), 400, TERMS_ERROR);
        verify(turnstileService).verify("cf-token");
    }

    @Test
    @DisplayName("terms not accepted (an unrecognised value) is a 400")
    void register_termsNotTrue_is400() {
        Map<String, String> body = body("alice", "a@b.co");
        body.put("termsAccepted", "yes");
        when(turnstileService.verify("cf-token")).thenReturn(true);

        assertRefused(controller.register(body), 400, TERMS_ERROR);
    }

    @Test
    @DisplayName("every step passing registers the trimmed email, and an absent opt-in is not consent")
    void register_allStepsPass_registersTrimmedEmailWithoutOptIn() {
        Map<String, String> body = body("alice", "  a@b.co ");
        body.put("termsAccepted", "TRUE");
        body.put("inviteToken", "invite-1");
        when(turnstileService.verify("cf-token")).thenReturn(true);

        ResponseEntity<Map<String, Object>> response = controller.register(body);

        assertThat(response.getStatusCode().value()).isEqualTo(200);
        assertThat(response.getBody()).isEqualTo(Map.of("message", "Verification email sent", "email", "a@b.co"));
        verify(registrationService).register("alice", "a@b.co", false, "invite-1");
    }

    @Test
    @DisplayName("an explicit true opt-in is passed on as consent")
    void register_optInTrue_passesConsent() {
        Map<String, String> body = body("alice", "a@b.co");
        body.put("marketingEmailOptIn", "True");
        when(turnstileService.verify("cf-token")).thenReturn(true);

        controller.register(body);

        verify(registrationService).register("alice", "a@b.co", true, null);
    }
}
