package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.LowCloudBlendChangeEntity;
import com.gregochr.goldenhour.entity.LowCloudBlendScope;
import com.gregochr.goldenhour.entity.LowCloudBlendSetting;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.Collection;
import java.util.Optional;

/**
 * Spring Data repository for the append-only {@link LowCloudBlendChangeEntity} rows.
 */
@Repository
public interface LowCloudBlendChangeRepository extends JpaRepository<LowCloudBlendChangeEntity, Long> {

    /**
     * The change in force for a scope: the one with the highest id, whatever the timestamps say.
     *
     * @param scope the scope
     * @return the latest change, or empty when there has been none
     */
    Optional<LowCloudBlendChangeEntity> findFirstByScopeOrderByIdDesc(LowCloudBlendScope scope);

    /**
     * The earliest time any scope was set to one of these settings.
     *
     * @param settings the settings
     * @return the earliest time, or empty when none was ever saved
     */
    @Query("select min(c.changedAt) from LowCloudBlendChangeEntity c where c.setting in :settings")
    Optional<Instant> findFirstChangedAt(@Param("settings") Collection<LowCloudBlendSetting> settings);
}
