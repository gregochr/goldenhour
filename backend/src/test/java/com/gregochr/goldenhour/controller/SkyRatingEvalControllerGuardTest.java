package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.service.SkyRatingEvalOverviewService;
import com.gregochr.goldenhour.service.SkyRatingEvalService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verifyNoInteractions;

/**
 * The null-body guards of {@link SkyRatingEvalController}: a request body the framework hands over as {@code null}
 * is a 400-mapped {@link IllegalArgumentException} and reaches no service.
 */
class SkyRatingEvalControllerGuardTest {

    private static final List<EvaluationModel> PAIR = List.of(EvaluationModel.SONNET, EvaluationModel.HAIKU);

    private final SkyRatingEvalService service = mock(SkyRatingEvalService.class);
    private final SkyRatingEvalController controller =
            new SkyRatingEvalController(service, mock(SkyRatingEvalOverviewService.class));

    @Test
    @DisplayName("a null /check body is refused before any run is started")
    void check_nullBody_isRefused() {
        assertThatThrownBy(() -> controller.check(null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Request body is required");
        verifyNoInteractions(service);
    }

    @Test
    @DisplayName("a null /schedule body is refused before any model is toggled")
    void setScheduled_nullBody_isRefused() {
        assertThatThrownBy(() -> controller.setScheduled("SONNET", null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Request body must carry a boolean 'scheduled'");
        verifyNoInteractions(service);
    }

    @Test
    @DisplayName("a run the executor will not take gives up its claim, as do the ones after it")
    void refusedDispatch_releasesTheUnsentRuns() {
        when(service.startChecks(PAIR, 3, null)).thenReturn(List.of(run(1L), run(2L), run(3L)));
        AtomicInteger offered = new AtomicInteger();
        Executor takesOne = task -> {
            if (offered.incrementAndGet() > 1) {
                throw new RejectedExecutionException("shutting down");
            }
        };
        SkyRatingEvalController refusing =
                new SkyRatingEvalController(service, mock(SkyRatingEvalOverviewService.class), takesOne);

        assertThatThrownBy(() -> refusing.check(new SkyRatingEvalController.CheckRequest(PAIR, 3, null)))
                .isInstanceOf(RejectedExecutionException.class);

        verify(service, never()).releaseManualClaim(1L);
        verify(service).releaseManualClaim(2L);
        verify(service).releaseManualClaim(3L);
    }

    @Test
    @DisplayName("a single run the executor refuses gives up its claim")
    void refusedDispatch_releasesTheSingleRun() {
        when(service.startManualRun(EvaluationModel.SONNET, 3)).thenReturn(run(4L));
        Executor refuses = task -> {
            throw new RejectedExecutionException("shutting down");
        };
        SkyRatingEvalController refusing =
                new SkyRatingEvalController(service, mock(SkyRatingEvalOverviewService.class), refuses);

        assertThatThrownBy(() -> refusing.run(EvaluationModel.SONNET, 3))
                .isInstanceOf(RejectedExecutionException.class);

        verify(service).releaseManualClaim(4L);
    }

    private static SkyRatingEvalRunEntity run(long id) {
        return SkyRatingEvalRunEntity.builder().id(id).build();
    }
}
