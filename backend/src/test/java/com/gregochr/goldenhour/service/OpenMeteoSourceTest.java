package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.CycleType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** Which source a call counts to. */
class OpenMeteoSourceTest {

    @Test
    @DisplayName("nothing bound is other")
    void unboundIsOther() {
        assertThat(OpenMeteoSource.current()).isEqualTo(OpenMeteoSource.OTHER);
    }

    @Test
    @DisplayName("the outermost binding wins, through run and call, and ends with the body")
    void outermostWins() {
        OpenMeteoSource.ADMIN_RUN.run(() -> OpenMeteoSource.BRIEFING.run(() ->
                assertThat(OpenMeteoSource.current()).isEqualTo(OpenMeteoSource.ADMIN_RUN)));
        OpenMeteoSource seen = OpenMeteoSource.OVERNIGHT.call(() ->
                OpenMeteoSource.AURORA.call(OpenMeteoSource::current));

        assertThat(seen).isEqualTo(OpenMeteoSource.OVERNIGHT);
        assertThat(OpenMeteoSource.current()).isEqualTo(OpenMeteoSource.OTHER);
    }

    @Test
    @DisplayName("each cycle type has its own source, and none is other")
    void cycleSources() {
        assertThat(OpenMeteoSource.ofCycle(CycleType.NIGHTLY)).isEqualTo(OpenMeteoSource.OVERNIGHT);
        assertThat(OpenMeteoSource.ofCycle(CycleType.INTRADAY)).isEqualTo(OpenMeteoSource.AFTERNOON);
        assertThat(OpenMeteoSource.ofCycle(CycleType.EVENING)).isEqualTo(OpenMeteoSource.EVENING);
        assertThat(OpenMeteoSource.ofCycle(null)).isEqualTo(OpenMeteoSource.OTHER);
    }
}
