package com.gregochr.goldenhour.service.warnings;

import com.gregochr.goldenhour.util.ForecastHorizon;

import java.time.Instant;
import java.util.Collection;
import java.util.Comparator;
import java.util.Objects;
import java.util.Optional;

/**
 * The attribution line the NSWWS licence requires beside warning text. The year is the UK civil year in which the
 * warning was issued (docs/engineering/weather-warnings-plan.md, section 18.4), so it is built per warning and never
 * configured.
 */
public final class WarningAttribution {

    private static final String PREFIX = "Met Office Weather Warnings \u00a9 Crown Copyright ";

    private WarningAttribution() {
    }

    /**
     * The line for one warning.
     *
     * @param issuedAt   when the warning was first issued, or null
     * @param modifiedAt when it was last modified, used when there is no issue time, or null
     * @param now        the current instant, used when the warning carries neither
     * @return the attribution line with the UK year of the first of those that is present
     */
    public static String line(Instant issuedAt, Instant modifiedAt, Instant now) {
        Instant at = issuedAt != null ? issuedAt : Objects.requireNonNullElse(modifiedAt, now);
        return PREFIX + ForecastHorizon.civilDate(at).getYear();
    }

    /**
     * The line with the latest year among some warnings' own lines. The lines differ only in their four-digit year,
     * so the greatest string is the latest year.
     *
     * @param lines lines built by {@link #line}; nulls are skipped
     * @return the latest line, or empty when there is none
     */
    public static Optional<String> latest(Collection<String> lines) {
        return lines.stream().filter(Objects::nonNull).max(Comparator.naturalOrder());
    }
}
