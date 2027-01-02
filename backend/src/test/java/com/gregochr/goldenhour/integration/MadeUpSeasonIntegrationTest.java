package com.gregochr.goldenhour.integration;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Clock;
import java.time.LocalDateTime;

import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The acceptance test of the season list (place-highlights-plan §8): a season nobody has written code for is created
 * through the admin API, given to a place, and arrives on {@code /api/seasons}, on the place and in Further ahead.
 * CI-only (Testcontainers).
 */
@AutoConfigureMockMvc
class MadeUpSeasonIntegrationTest extends IntegrationTestBase {

    private static final String BLOOM = "$[?(@.code=='example-bloom')]";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private LocationRepository locationRepository;

    @Autowired
    private Clock clock;

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("Example Bloom: created, linked, served, reported out, refused deletion, unlinked and deleted")
    void aMadeUpSeasonReachesTheReaders() throws Exception {
        int year = ForecastHorizon.today(clock).getYear();
        LocationEntity place = locationRepository.save(LocationEntity.builder()
                .name("Example Moor").lat(55.0).lon(-1.5)
                .createdAt(LocalDateTime.of(2026, 1, 1, 0, 0)).build());

        mockMvc.perform(post("/api/admin/seasons").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"label\":\"Example Bloom\",\"icon\":\"sprig\",\"startDay\":\"08-10\","
                                + "\"endDay\":\"09-15\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.code").value("example-bloom"));
        // Read before the link: the season has no place, so it is not served (and the snapshot is now warm).
        mockMvc.perform(get("/api/seasons")).andExpect(jsonPath(BLOOM).isEmpty());

        mockMvc.perform(put("/api/locations/" + place.getId()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"seasons\":[{\"code\":\"example-bloom\",\"note\":\"Above Example Farm\"}],"
                                + "\"knownFor\":\"An old wreck on the sand\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/seasons"))
                .andExpect(jsonPath(BLOOM + ".when").value("Mid-August to mid-September"))
                .andExpect(jsonPath(BLOOM + ".icon").value("sprig"))
                .andExpect(jsonPath(BLOOM + ".windows[0].start").value(year + "-08-10"))
                .andExpect(jsonPath(BLOOM + ".windows[1].end").value((year + 1) + "-09-15"));
        String mine = "$[?(@.name=='Example Moor')]";
        mockMvc.perform(get("/api/locations"))
                .andExpect(jsonPath(mine + ".seasons[0].code").value("example-bloom"))
                .andExpect(jsonPath(mine + ".seasons[0].note").value("Above Example Farm"))
                .andExpect(jsonPath(mine + ".knownFor").value("An old wreck on the sand"));

        mockMvc.perform(put("/api/admin/seasons/example-bloom").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"label\":\"Example Bloom\",\"icon\":\"sprig\",\"startDay\":\"08-10\","
                                + "\"endDay\":\"09-15\",\"outOn\":\"" + year + "-08-04\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.placeCount").value(1));
        mockMvc.perform(get("/api/seasons"))
                .andExpect(jsonPath(BLOOM + ".windows[0].start").value(year + "-08-04"));

        // Further ahead: one row, in its own family, with the report's words.
        String row = "$.entries[?(@.title=='Example Bloom')]";
        mockMvc.perform(get("/api/almanac?days=365"))
                .andExpect(jsonPath(row).value(hasSize(1)))
                .andExpect(jsonPath(row + ".type").value(hasItem("season")))
                .andExpect(jsonPath(row + ".family").value(hasItem("season")))
                .andExpect(jsonPath(row + ".meta.icon").value(hasItem("sprig")))
                .andExpect(jsonPath(row + ".id").value(hasItem(startsWith("season:example-bloom:"))));

        mockMvc.perform(delete("/api/admin/seasons/example-bloom")).andExpect(status().isConflict());

        mockMvc.perform(put("/api/locations/" + place.getId() + "/enabled").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"enabled\":false}"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/seasons")).andExpect(jsonPath(BLOOM).isEmpty());
        mockMvc.perform(get("/api/almanac?days=365")).andExpect(jsonPath(row).isEmpty());

        mockMvc.perform(put("/api/locations/" + place.getId()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"seasons\":[]}"))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/admin/seasons/example-bloom")).andExpect(status().isNoContent());
        mockMvc.perform(get("/api/admin/seasons")).andExpect(jsonPath(BLOOM).isEmpty());
    }
}
