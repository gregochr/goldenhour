package com.gregochr.goldenhour.entity;

import java.util.EnumSet;
import java.util.Set;

/**
 * Which days a low-cloud blend setting governs, and the settings it may hold.
 */
public enum LowCloudBlendScope {

    /** Today and tomorrow. */
    NEAR(EnumSet.of(LowCloudBlendSetting.OFF, LowCloudBlendSetting.RECORD, LowCloudBlendSetting.RESCUE)),

    /** Two and three days ahead. */
    FURTHER(EnumSet.of(LowCloudBlendSetting.OFF, LowCloudBlendSetting.RECORD, LowCloudBlendSetting.TWO_DAYS,
            LowCloudBlendSetting.TWO_AND_THREE_DAYS));

    private final Set<LowCloudBlendSetting> allowed;

    LowCloudBlendScope(Set<LowCloudBlendSetting> allowed) {
        this.allowed = allowed;
    }

    /**
     * Whether these days may be set to it.
     *
     * @param setting the setting
     * @return true when it is one of this scope's
     */
    public boolean allows(LowCloudBlendSetting setting) {
        return allowed.contains(setting);
    }
}
