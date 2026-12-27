package com.gregochr.goldenhour.client;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.model.AuroraViewlineResponse;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;

/** What tests outside and inside the client package need of {@link NoaaSwpcClient}. */
public final class NoaaSwpcTestClients {

    private NoaaSwpcTestClients() {
    }

    /**
     * A client whose requests run on the calling thread, so every count is exact.
     *
     * @param restClient shared HTTP client
     * @param properties aurora configuration
     * @param clock      clock backing the age checks
     * @return the client
     */
    public static NoaaSwpcClient inline(RestClient restClient, AuroraProperties properties, Clock clock) {
        return new NoaaSwpcClient(restClient, properties, new ObjectMapper(), clock, Runnable::run,
                System::nanoTime);
    }

    /**
     * The line a reader gets once the poller has had its turn at the grid.
     *
     * @param client the client
     * @return the viewline
     */
    public static AuroraViewlineResponse viewline(NoaaSwpcClient client) {
        client.fetchOvation();
        return client.getOrRefreshAsyncViewline();
    }
}
