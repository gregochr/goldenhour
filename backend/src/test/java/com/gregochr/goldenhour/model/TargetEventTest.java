package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.TargetType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link TargetEvent}.
 */
class TargetEventTest {

    @Test
    @DisplayName("NONE has neither a date nor a type")
    void none() {
        assertThat(TargetEvent.NONE.date()).isNull();
        assertThat(TargetEvent.NONE.type()).isNull();
        assertThat(TargetEvent.NONE).isEqualTo(new TargetEvent(null, null));
    }

    @Test
    @DisplayName("a target event carries its date and type")
    void carriesDateAndType() {
        TargetEvent event = new TargetEvent(LocalDate.of(2026, 3, 2), TargetType.SUNSET);

        assertThat(event.date()).isEqualTo(LocalDate.of(2026, 3, 2));
        assertThat(event.type()).isEqualTo(TargetType.SUNSET);
    }
}
