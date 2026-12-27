package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.UserSubRegionSummary;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for the named steps {@link UserController} splits its create and summary logic into.
 */
class UserControllerStepsTest {

    private static AppUserEntity user() {
        return AppUserEntity.builder()
                .id(7L)
                .username("alice")
                .password("hashed")
                .role(UserRole.PRO_USER)
                .enabled(true)
                .build();
    }

    @Test
    @DisplayName("anyBlank is false when every field holds text")
    void anyBlank_allFilled_isFalse() {
        assertThat(UserController.anyBlank("a", "b", "c", "d")).isFalse();
    }

    @Test
    @DisplayName("anyBlank is true when the second field is null")
    void anyBlank_nullField_isTrue() {
        assertThat(UserController.anyBlank("a", null, "c")).isTrue();
    }

    @Test
    @DisplayName("anyBlank is true when the first field is null")
    void anyBlank_firstFieldNull_isTrue() {
        assertThat(UserController.anyBlank(null, "b", "c")).isTrue();
    }

    @Test
    @DisplayName("anyBlank is true when a field is only whitespace")
    void anyBlank_whitespaceField_isTrue() {
        assertThat(UserController.anyBlank("a", "b", "   ")).isTrue();
    }

    @Test
    @DisplayName("anyBlank is true when a field is the empty string")
    void anyBlank_emptyField_isTrue() {
        assertThat(UserController.anyBlank("", "b")).isTrue();
    }

    @Test
    @DisplayName("anyBlank is false for no fields at all")
    void anyBlank_noFields_isFalse() {
        assertThat(UserController.anyBlank()).isFalse();
    }

    @Test
    @DisplayName("parseRole reads an exact role name")
    void parseRole_exactName() {
        assertThat(UserController.parseRole("ADMIN")).isEqualTo(UserRole.ADMIN);
    }

    @Test
    @DisplayName("parseRole reads a lower-case role name")
    void parseRole_lowerCase() {
        assertThat(UserController.parseRole("pro_user")).isEqualTo(UserRole.PRO_USER);
    }

    @Test
    @DisplayName("parseRole reads a mixed-case role name")
    void parseRole_mixedCase() {
        assertThat(UserController.parseRole("Pro_User")).isEqualTo(UserRole.PRO_USER);
    }

    @Test
    @DisplayName("parseRole returns null for the empty string")
    void parseRole_empty_isNull() {
        assertThat(UserController.parseRole("")).isNull();
    }

    @Test
    @DisplayName("parseRole returns null for an unknown name")
    void parseRole_unknown_isNull() {
        assertThat(UserController.parseRole("SUPERUSER")).isNull();
    }

    @Test
    @DisplayName("putAccountFields writes the account columns, with blanks for null email and dates")
    void putAccountFields_nullableColumnsBlank() {
        Map<String, Object> summary = new HashMap<>();

        UserController.putAccountFields(summary, user());

        Map<String, Object> expected = new HashMap<>();
        expected.put("id", 7L);
        expected.put("username", "alice");
        expected.put("email", "");
        expected.put("role", "PRO_USER");
        expected.put("enabled", true);
        expected.put("createdAt", "");
        expected.put("lastActiveAt", "");
        expected.put("termsAcceptedAt", null);
        expected.put("termsVersion", null);
        expected.put("homePostcode", null);
        expected.put("marketingEmailOptIn", false);
        assertThat(summary).isEqualTo(expected);
    }

    @Test
    @DisplayName("putAccountFields writes every populated column as text")
    void putAccountFields_populatedColumns() {
        AppUserEntity user = user();
        user.setEmail("a@example.com");
        user.setCreatedAt(LocalDateTime.of(2026, 2, 1, 9, 0));
        user.setLastActiveAt(LocalDateTime.of(2026, 3, 4, 5, 6));
        user.setTermsAcceptedAt(Instant.parse("2026-01-02T03:04:05Z"));
        user.setTermsVersion("v3");
        user.setHomePostcode("DL8 3HA");
        user.setMarketingEmailOptIn(true);
        user.setEnabled(false);
        Map<String, Object> summary = new HashMap<>();

        UserController.putAccountFields(summary, user);

        Map<String, Object> expected = new HashMap<>();
        expected.put("id", 7L);
        expected.put("username", "alice");
        expected.put("email", "a@example.com");
        expected.put("role", "PRO_USER");
        expected.put("enabled", false);
        expected.put("createdAt", "2026-02-01T09:00");
        expected.put("lastActiveAt", "2026-03-04T05:06");
        expected.put("termsAcceptedAt", "2026-01-02T03:04:05Z");
        expected.put("termsVersion", "v3");
        expected.put("homePostcode", "DL8 3HA");
        expected.put("marketingEmailOptIn", true);
        assertThat(summary).isEqualTo(expected);
    }

    @Test
    @DisplayName("putSubRegionFields with no standing writes empty names and nulls, not over the limit")
    void putSubRegionFields_noStanding() {
        Map<String, Object> summary = new HashMap<>();

        UserController.putSubRegionFields(summary, null);

        Map<String, Object> expected = new HashMap<>();
        expected.put("subRegions", List.of());
        expected.put("subRegionStatus", null);
        expected.put("freeUntil", null);
        expected.put("nextChangeOn", null);
        expected.put("overLimit", false);
        assertThat(summary).isEqualTo(expected);
    }

    @Test
    @DisplayName("putSubRegionFields with a standing that has no dates writes null dates")
    void putSubRegionFields_standingWithoutDates() {
        Map<String, Object> summary = new HashMap<>();

        UserController.putSubRegionFields(summary,
                new UserSubRegionSummary(List.of("Swaledale"), "FIRST_CHOICE", null, null, false));

        Map<String, Object> expected = new HashMap<>();
        expected.put("subRegions", List.of("Swaledale"));
        expected.put("subRegionStatus", "FIRST_CHOICE");
        expected.put("freeUntil", null);
        expected.put("nextChangeOn", null);
        expected.put("overLimit", false);
        assertThat(summary).isEqualTo(expected);
    }

    @Test
    @DisplayName("putSubRegionFields with a full standing writes both dates as text and the over-limit flag")
    void putSubRegionFields_fullStanding() {
        Map<String, Object> summary = new HashMap<>();

        UserController.putSubRegionFields(summary, new UserSubRegionSummary(List.of("A", "B"), "LOCKED",
                LocalDate.of(2026, 11, 20), LocalDate.of(2026, 11, 25), true));

        Map<String, Object> expected = new HashMap<>();
        expected.put("subRegions", List.of("A", "B"));
        expected.put("subRegionStatus", "LOCKED");
        expected.put("freeUntil", "2026-11-20");
        expected.put("nextChangeOn", "2026-11-25");
        expected.put("overLimit", true);
        assertThat(summary).isEqualTo(expected);
    }

    @Test
    @DisplayName("putSubRegionFields writes only the free-until date when the next-change date is null")
    void putSubRegionFields_onlyFreeUntil() {
        Map<String, Object> summary = new HashMap<>();

        UserController.putSubRegionFields(summary, new UserSubRegionSummary(List.of(), "X",
                LocalDate.of(2026, 1, 2), null, false));

        assertThat(summary.get("freeUntil")).isEqualTo("2026-01-02");
        assertThat(summary.get("nextChangeOn")).isNull();
    }

    @Test
    @DisplayName("putVerificationFields marks a disabled empty-password account as awaiting, dated by the link")
    void putVerificationFields_pendingWithLink() {
        AppUserEntity pending = user();
        pending.setEnabled(false);
        pending.setPassword("");
        Map<String, Object> summary = new HashMap<>();

        UserController.putVerificationFields(summary, pending, Instant.parse("2026-05-06T07:08:09Z"));

        Map<String, Object> expected = new HashMap<>();
        expected.put("awaitingVerification", true);
        expected.put("verificationSentAt", "2026-05-06T07:08:09Z");
        assertThat(summary).isEqualTo(expected);
    }

    @Test
    @DisplayName("putVerificationFields leaves the sent date null for a pending account with no link")
    void putVerificationFields_pendingWithoutLink() {
        AppUserEntity pending = user();
        pending.setEnabled(false);
        pending.setPassword("");
        Map<String, Object> summary = new HashMap<>();

        UserController.putVerificationFields(summary, pending, null);

        Map<String, Object> expected = new HashMap<>();
        expected.put("awaitingVerification", true);
        expected.put("verificationSentAt", null);
        assertThat(summary).isEqualTo(expected);
    }

    @Test
    @DisplayName("putVerificationFields does not call an admin-disabled account (hashed password) pending")
    void putVerificationFields_disabledWithHash() {
        AppUserEntity disabled = user();
        disabled.setEnabled(false);
        Map<String, Object> summary = new HashMap<>();

        UserController.putVerificationFields(summary, disabled, Instant.parse("2026-05-06T07:08:09Z"));

        Map<String, Object> expected = new HashMap<>();
        expected.put("awaitingVerification", false);
        expected.put("verificationSentAt", null);
        assertThat(summary).isEqualTo(expected);
    }

    @Test
    @DisplayName("putVerificationFields does not call a disabled account with a null password pending")
    void putVerificationFields_disabledNullPassword() {
        AppUserEntity disabled = user();
        disabled.setEnabled(false);
        disabled.setPassword(null);
        Map<String, Object> summary = new HashMap<>();

        UserController.putVerificationFields(summary, disabled, Instant.parse("2026-05-06T07:08:09Z"));

        assertThat(summary.get("awaitingVerification")).isEqualTo(false);
        assertThat(summary.get("verificationSentAt")).isNull();
    }

    @Test
    @DisplayName("putVerificationFields does not call an enabled account with an empty password pending")
    void putVerificationFields_enabledEmptyPassword() {
        AppUserEntity enabled = user();
        enabled.setPassword("");
        Map<String, Object> summary = new HashMap<>();

        UserController.putVerificationFields(summary, enabled, Instant.parse("2026-05-06T07:08:09Z"));

        assertThat(summary.get("awaitingVerification")).isEqualTo(false);
        assertThat(summary.get("verificationSentAt")).isNull();
    }
}
