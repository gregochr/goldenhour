package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.JobRunService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;

import static org.mockito.Mockito.verifyNoInteractions;

/**
 * The one {@link BatchResultRouter} path no batch can reach through the processor. Everything else
 * is covered by {@code BatchResultProcessorTest}.
 */
@ExtendWith(MockitoExtension.class)
class BatchResultRouterTest {

    @Mock
    private JobRunService jobRunService;
    @Mock
    private LocationRepository locationRepository;

    @Test
    @DisplayName("an inline failure with no result context writes no api_call_log row and does not throw")
    void inlineFailureLog_withoutContext_writesNoRow() {
        BatchResultRouter router = new BatchResultRouter(jobRunService, locationRepository);

        router.inlineFailureLog(null, "fc-42-2026-04-07-SUNRISE", "lookup_error",
                "location 42 not found", LocalDate.of(2026, 4, 7), TargetType.SUNRISE);

        verifyNoInteractions(jobRunService);
    }
}
