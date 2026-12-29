package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.exception.TripPlanLimitException;
import com.gregochr.goldenhour.model.ForecastHistory;
import com.gregochr.goldenhour.model.TripPlanList;
import com.gregochr.goldenhour.model.TripPlanUpdate;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.NoSuchElementException;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Controller tests for {@code /api/user/plans}: the role gate, the wire shape P2 is built against, the status
 * codes and that nothing is cacheable.
 */
class TripPlanControllerTest extends AbstractControllerTest {

    private static final String BASE = "/api/user/plans";
    private static final String WINDOW = BASE + "/2026-12-28/SUNRISE";
    private static final LocalDate DATE = LocalDate.of(2026, 12, 28);

    @Autowired
    private MockMvc mockMvc;

    private ResultActions call(MockHttpServletRequestBuilder request, String role) throws Exception {
        return mockMvc.perform(request.with(user("pat").roles(role)));
    }

    private static MockHttpServletRequestBuilder request(String which) {
        return switch (which) {
            case "list" -> get(BASE);
            case "add" -> put(WINDOW + "/places/7");
            case "remove" -> delete(WINDOW + "/places/7");
            case "update" -> get(WINDOW + "/update");
            case "opened" -> post(WINDOW + "/opened");
            default -> post(WINDOW + "/outcome-done");
        };
    }

    private static TripPlanList list() {
        return new TripPlanList(List.of(new TripPlanList.Plan(DATE, TargetType.SUNRISE, List.of(7L, 4L),
                null, Instant.parse("2026-12-28T10:00:00Z"))));
    }

    private static final String LIST_BODY = """
            {"plans":[{"date":"2026-12-28","type":"SUNRISE","locationIds":[7,4],"openedAt":null,
            "outcomeDoneAt":"2026-12-28T10:00:00Z"}]}""";

    @ParameterizedTest
    @ValueSource(strings = {"list", "add", "remove", "update", "opened", "outcome"})
    @DisplayName("Lite is refused everywhere and nothing is read")
    void liteRefused(String which) throws Exception {
        call(request(which), "LITE_USER").andExpect(status().isForbidden());

        verifyNoInteractions(tripPlanService, tripPlanUpdateService);
    }

    @ParameterizedTest
    @ValueSource(strings = {"list", "add", "remove", "update", "opened", "outcome"})
    @DisplayName("a signed-out caller is refused")
    void anonymousRefused(String which) throws Exception {
        mockMvc.perform(request(which)).andExpect(status().isUnauthorized());

        verifyNoInteractions(tripPlanService, tripPlanUpdateService);
    }

    @ParameterizedTest
    @ValueSource(strings = {"PRO_USER", "ADMIN"})
    @DisplayName("GET, PUT and DELETE answer the same list, uncached and with no ETag")
    void listShape(String role) throws Exception {
        when(tripPlanService.list("pat")).thenReturn(list());
        when(tripPlanService.add("pat", DATE, TargetType.SUNRISE, 7L)).thenReturn(list());
        when(tripPlanService.remove("pat", DATE, TargetType.SUNRISE, 7L)).thenReturn(list());

        for (String which : List.of("list", "add", "remove")) {
            call(request(which), role)
                    .andExpect(status().isOk())
                    .andExpect(content().json(LIST_BODY, JsonCompareMode.STRICT))
                    .andExpect(header().string("Cache-Control", containsString("no-store")))
                    .andExpect(header().doesNotExist("ETag"));
        }
    }

    @Test
    @DisplayName("the update is served whole, with null fields present")
    void updateShape() throws Exception {
        Instant at = Instant.parse("2026-12-27T22:00:00Z");
        when(tripPlanUpdateService.update("pat", DATE, TargetType.SUNRISE)).thenReturn(new TripPlanUpdate(DATE,
                TargetType.SUNRISE, at, false, null, List.of(
                        new TripPlanUpdate.Place(7L, null, TripPlanUpdate.State.UNAVAILABLE, null, false, null,
                                null, null, false, ForecastHistory.EMPTY),
                        new TripPlanUpdate.Place(4L, "Example Bay", TripPlanUpdate.State.RATED, 3, false,
                                new TripPlanUpdate.Before(TripPlanUpdate.State.STOOD_DOWN, null), null, at, true,
                                ForecastHistory.EMPTY)),
                List.of(4L), List.of()));

        call(request("update"), "PRO_USER")
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(header().doesNotExist("ETag"))
                .andExpect(content().json("""
                        {"date":"2026-12-28","type":"SUNRISE","baselineAt":"2026-12-27T22:00:00Z",
                        "baselinePassed":false,"latestForecastAt":null,"places":[
                        {"locationId":7,"name":null,"state":"UNAVAILABLE","stars":null,"tooChangeable":false,
                        "before":null,"reason":null,"latestAt":null,"fresh":false,
                        "history":{"points":[],"move":null,"reason":null,"tooChangeable":false}},
                        {"locationId":4,"name":"Example Bay","state":"RATED","stars":3,"tooChangeable":false,
                        "before":{"state":"STOOD_DOWN","stars":null},"reason":null,
                        "latestAt":"2026-12-27T22:00:00Z","fresh":true,
                        "history":{"points":[],"move":null,"reason":null,"tooChangeable":false}}],
                        "best":[4],"bestBefore":[]}""", JsonCompareMode.STRICT));
    }

    @Test
    @DisplayName("the two posts answer 204 with no body")
    void posts() throws Exception {
        call(request("opened"), "PRO_USER").andExpect(status().isNoContent()).andExpect(content().string(""));
        call(request("outcome"), "PRO_USER").andExpect(status().isNoContent()).andExpect(content().string(""));

        verify(tripPlanService).opened("pat", DATE, TargetType.SUNRISE);
        verify(tripPlanService).outcomeDone("pat", DATE, TargetType.SUNRISE);
    }

    @ParameterizedTest
    @ValueSource(strings = {"2026-13-01", "2026-02-30", "+999999999-01-01", "1900-01-01", "tomorrow",
        "2026-1-1"})
    @DisplayName("an absurd or malformed date is a 400 and nothing is read")
    void badDate(String date) throws Exception {
        call(put(BASE + "/{date}/SUNRISE/places/7", date), "PRO_USER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("date must be yyyy-MM-dd"));

        verifyNoInteractions(tripPlanService, tripPlanUpdateService);
    }

    @ParameterizedTest
    @ValueSource(strings = {"HOURLY", "sunrise", "NIGHT"})
    @DisplayName("only SUNRISE and SUNSET are types")
    void badType(String type) throws Exception {
        call(get(BASE + "/2026-12-28/" + type + "/update"), "PRO_USER")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("type must be SUNRISE or SUNSET"));

        verifyNoInteractions(tripPlanService, tripPlanUpdateService);
    }

    @Test
    @DisplayName("a full plan is a 409 with the sentence, a missing plan a 404, a refused add a 400")
    void statuses() throws Exception {
        when(tripPlanService.add("pat", DATE, TargetType.SUNRISE, 7L))
                .thenThrow(new TripPlanLimitException("Four places maximum. Remove one first."));
        when(tripPlanUpdateService.update("pat", DATE, TargetType.SUNRISE))
                .thenThrow(new NoSuchElementException("No plan for that sunrise or sunset"));
        when(tripPlanService.add("pat", DATE, TargetType.SUNSET, 7L))
                .thenThrow(new IllegalArgumentException("That sunset has already happened."));

        call(request("add"), "PRO_USER").andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("Four places maximum. Remove one first."));
        call(request("update"), "PRO_USER").andExpect(status().isNotFound());
        call(put(BASE + "/2026-12-28/SUNSET/places/7"), "PRO_USER").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("That sunset has already happened."));
    }
}
