package com.gregochr.goldenhour.service;

import jakarta.annotation.PostConstruct;
import org.springframework.stereotype.Component;

/** Tells the scheduler which jobs' "Run now" costs money, so a second press is refused. See {@link PaidWork}. */
@Component
class PaidJobs {

    private final DynamicSchedulerService scheduler;
    private final PaidWork paidWork;

    PaidJobs(DynamicSchedulerService scheduler, PaidWork paidWork) {
        this.scheduler = scheduler;
        this.paidWork = paidWork;
    }

    @PostConstruct
    void register() {
        for (PaidWork.Kind kind : PaidWork.Kind.values()) {
            for (String jobKey : kind.jobKeys()) {
                scheduler.requirePaidClaim(jobKey, () -> paidWork.begin(kind)::close);
            }
        }
    }
}
