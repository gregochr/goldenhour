package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.CycleType;

import java.util.function.Supplier;

/**
 * Which job made an Open-Meteo call, for the daily count (open-meteo-savings-plan U1).
 *
 * <p>A job binds its source around its whole body with {@link #run} or {@link #call}. The <b>outermost</b>
 * binding wins, so a briefing built inside a cycle counts to the cycle and one built from the admin button
 * counts to the admin run. Anything with no binding (the health probe, adding a place, the grid-cell
 * backfill) is {@link #OTHER}.
 *
 * <p>The binding is a {@link ScopedValue}: it does not follow work onto another thread, so a job that hands
 * work to an executor must bind again on that thread, as a pipeline cycle does for its two halves.
 */
public enum OpenMeteoSource {

    /** The overnight forecast cycle. */
    OVERNIGHT("overnight", "Overnight cycle"),
    /** The afternoon forecast cycle. */
    AFTERNOON("afternoon", "Afternoon cycle"),
    /** The evening refresh cycle. */
    EVENING("evening", "Evening cycle"),
    /** A briefing built outside a cycle. */
    BRIEFING("briefing", "Briefing on its own"),
    /** An administrator's run. */
    ADMIN_RUN("admin_run", "Admin run"),
    /** The astro conditions job. */
    ASTRO("astro", "Astro conditions"),
    /** The snow state job. */
    SNOW("snow", "Snow state"),
    /** The wildlife comfort job. */
    WILDLIFE("wildlife", "Wildlife comfort"),
    /** Aurora polling and scoring. */
    AURORA("aurora", "Aurora"),
    /** Everything else: the health probe, adding a place. */
    OTHER("other", "Other");

    private static final ScopedValue<OpenMeteoSource> CURRENT = ScopedValue.newInstance();

    private final String key;
    private final String label;

    OpenMeteoSource(String key, String label) {
        this.key = key;
        this.label = label;
    }

    /**
     * The string stored in {@code open_meteo_usage.source} and served to the Operations tab.
     *
     * @return the stable key
     */
    public String key() {
        return key;
    }

    /**
     * The name the Operations tab shows.
     *
     * @return the label
     */
    public String label() {
        return label;
    }

    /**
     * The source bound on this thread.
     *
     * @return the outermost bound source, or {@link #OTHER}
     */
    public static OpenMeteoSource current() {
        return CURRENT.isBound() ? CURRENT.get() : OTHER;
    }

    /**
     * The source of a pipeline cycle.
     *
     * @param cycleType the cycle, or null
     * @return the cycle's source, or {@link #OTHER} for null
     */
    public static OpenMeteoSource ofCycle(CycleType cycleType) {
        if (cycleType == null) {
            return OTHER;
        }
        return switch (cycleType) {
            case NIGHTLY -> OVERNIGHT;
            case INTRADAY -> AFTERNOON;
            case EVENING -> EVENING;
        };
    }

    /**
     * Runs a job body under this source, unless an outer source is already bound.
     *
     * @param body the work
     */
    public void run(Runnable body) {
        if (CURRENT.isBound()) {
            body.run();
            return;
        }
        ScopedValue.where(CURRENT, this).run(body);
    }

    /**
     * As {@link #run}, returning the body's result.
     *
     * @param body the work
     * @param <T>  the result type
     * @return the body's result
     */
    public <T> T call(Supplier<T> body) {
        if (CURRENT.isBound()) {
            return body.get();
        }
        return ScopedValue.where(CURRENT, this).call(body::get);
    }
}
