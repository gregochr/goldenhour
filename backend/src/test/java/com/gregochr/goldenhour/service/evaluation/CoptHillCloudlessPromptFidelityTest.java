package com.gregochr.goldenhour.service.evaluation;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * Pins the Copt Hill cloudless-sunset fixture to the exact user message production sent for
 * {@code forecast_evaluation} id 199369. No API call is made, so this runs in the ordinary build: it
 * fails if either the fixture or the prompt builder drifts.
 */
class CoptHillCloudlessPromptFidelityTest {

    @Test
    void fixtureProducesTheStoredProductionPromptExactly() {
        String built = CoptHillCloudlessFixture.userMessage(CoptHillCloudlessFixture.atmosphericData());

        assertEquals(CoptHillCloudlessFixture.storedProductionPrompt(), built);
    }

    @Test
    void fixtureCarriesNoTideSoTheInlandBuilderIsSelected() {
        assertNull(CoptHillCloudlessFixture.atmosphericData().tide(),
                "Copt Hill is inland: production's row carried no tide, so the plain system prompt was used");
    }
}
