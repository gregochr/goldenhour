package com.gregochr.goldenhour.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.ClassPathBeanDefinitionScanner;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;

/** That the application itself, scanning for components, tells the scheduler which jobs are paid. */
class PaidJobsTest {

    @Test
    @DisplayName("a component scan registers a claim for exactly the five paid jobs")
    @SuppressWarnings("unchecked")
    void componentScan_registersThePaidJobs() {
        DynamicSchedulerService scheduler = mock(DynamicSchedulerService.class);
        PaidWork gate = new PaidWorkRows().gate(Clock.fixed(Instant.parse("2031-06-12T14:05:00Z"), ZoneOffset.UTC));
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.registerBean(DynamicSchedulerService.class, () -> scheduler);
            context.registerBean(PaidWork.class, () -> gate);
            ClassPathBeanDefinitionScanner scanner = new ClassPathBeanDefinitionScanner(context);
            scanner.addExcludeFilter((reader, factory) ->
                    !PaidJobs.class.getName().equals(reader.getClassMetadata().getClassName()));
            scanner.scan(PaidJobs.class.getPackageName());
            context.refresh();
        }

        ArgumentCaptor<Supplier<Runnable>> claim = ArgumentCaptor.forClass(Supplier.class);
        for (String jobKey : new String[] {"near_term_batch_evaluation", "intraday_forecast_refresh",
                "evening_sunrise_refresh", "aurora_batch_evaluation", "sky_rating_eval"}) {
            verify(scheduler).requirePaidClaim(eq(jobKey), claim.capture());
        }
        verifyNoMoreInteractions(scheduler);
        assertThat(claim.getValue().get()).isNotNull();
    }
}
