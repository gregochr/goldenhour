package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LowCloudBlendSetting;
import com.gregochr.goldenhour.model.LowCloudBlendSettings;

import java.util.Locale;

import static org.mockito.Mockito.mock;

/**
 * A low-cloud blend settings source held at one setting, for tests of what consumes it.
 */
public final class LowCloudBlendSettingsFixtures {

    private LowCloudBlendSettingsFixtures() {
    }

    /**
     * The settings named as the blend plans write them.
     *
     * @param near    {@code off}, {@code record} or {@code rescue}
     * @param further {@code off}, {@code record}, {@code two-days} or {@code two-and-three-days}
     * @return the settings
     */
    public static LowCloudBlendSettings settings(String near, String further) {
        return new LowCloudBlendSettings(setting(near), setting(further));
    }

    /**
     * A source that always answers {@link #settings}.
     *
     * @param near    as {@link #settings}
     * @param further as {@link #settings}
     * @return the source
     */
    public static LowCloudBlendSettingsService fixed(String near, String further) {
        LowCloudBlendSettings settings = settings(near, further);
        return mock(LowCloudBlendSettingsService.class, invocation -> settings);
    }

    /**
     * Both settings off.
     *
     * @return the source
     */
    public static LowCloudBlendSettingsService off() {
        return fixed("off", "off");
    }

    private static LowCloudBlendSetting setting(String name) {
        return LowCloudBlendSetting.valueOf(name.toUpperCase(Locale.ROOT).replace('-', '_'));
    }
}
