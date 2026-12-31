package com.gregochr.goldenhour.service.evaluation;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Bound to {@code photocast.weak-scores-cap} (docs/engineering/weak-scores-cap-plan.md §4).
 *
 * <p>{@code enabled} defaults to <b>true</b>. {@code false} is the rollback; it affects new results only.
 */
@Component
@ConfigurationProperties(prefix = "photocast.weak-scores-cap")
@Getter
@Setter
public class WeakScoresCapProperties {

    /** Whether a 4 or 5 star sky with both scores Weak is cut to 3. On by default. */
    private boolean enabled = true;
}
