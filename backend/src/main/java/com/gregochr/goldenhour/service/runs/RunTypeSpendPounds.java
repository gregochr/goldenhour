package com.gregochr.goldenhour.service.runs;

import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.repository.ApiCallLogRepository;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * The logged cost of one run type in pounds, converted as the Runs cost table converts it: run by run,
 * with each run's own recorded rate, else the stored rates ({@link RunFx}). Reads stored rows only; it
 * never fetches a rate.
 */
@Component
public class RunTypeSpendPounds {

    private final ApiCallLogRepository apiCallLogRepository;
    private final RunFxLoader fxLoader;

    /**
     * Creates the converter.
     *
     * @param apiCallLogRepository the recorded cost of every call
     * @param fxLoader             reads stored exchange rates
     */
    RunTypeSpendPounds(ApiCallLogRepository apiCallLogRepository, RunFxLoader fxLoader) {
        this.apiCallLogRepository = apiCallLogRepository;
        this.fxLoader = fxLoader;
    }

    /**
     * The spend of a run type since an instant.
     *
     * @param runType the run type
     * @param since   the earliest run start, inclusive (UTC)
     * @return pounds to the penny; zero when nothing was logged
     */
    public BigDecimal since(RunType runType, LocalDateTime since) {
        RunFx fx = fxLoader.load();
        return RunFx.pence(apiCallLogRepository.spendPerRunByRunTypeStartedSince(runType, since).stream()
                .mapToDouble(run -> RunFx.gbp(run.getMicro(),
                        fx.rateFor(run.getRate(), run.getStartedAt().toLocalDate())))
                .sum());
    }
}
