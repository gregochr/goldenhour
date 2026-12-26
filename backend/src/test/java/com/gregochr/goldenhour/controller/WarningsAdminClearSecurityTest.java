package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.service.ServedBriefingEpoch;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** The role gate on {@code DELETE /api/admin/warnings/simulated}, through the real security chain. */
class WarningsAdminClearSecurityTest extends AbstractControllerTest {

    private static final String PATH = "/api/admin/warnings/simulated";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ServedBriefingEpoch epoch;

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = {"ROLE_PRO_USER", "ROLE_LITE_USER"})
    @DisplayName("a signed-in non-admin gets 403 and nothing runs")
    void nonAdminForbidden(String role) throws Exception {
        long before = epoch.current();

        mockMvc.perform(delete(PATH).with(user("reader").authorities(new SimpleGrantedAuthority(role))))
                .andExpect(status().isForbidden());

        assertThat(epoch.current()).isEqualTo(before);
    }

    @Test
    @DisplayName("an anonymous caller gets 401")
    void anonymousUnauthorised() throws Exception {
        mockMvc.perform(delete(PATH)).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("an admin gets 204")
    void adminCleared() throws Exception {
        mockMvc.perform(delete(PATH).with(user("boss").authorities(new SimpleGrantedAuthority("ROLE_ADMIN"))))
                .andExpect(status().isNoContent());
    }
}
