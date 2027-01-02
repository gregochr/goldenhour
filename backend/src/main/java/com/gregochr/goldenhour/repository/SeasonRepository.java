package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.SeasonEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

/**
 * Spring Data repository for {@link SeasonEntity}.
 */
public interface SeasonRepository extends JpaRepository<SeasonEntity, Long> {

    /**
     * Finds a season by its code.
     *
     * @param code the code
     * @return the season, if any
     */
    Optional<SeasonEntity> findByCode(String code);

    /**
     * Whether a code is taken.
     *
     * @param code the code
     * @return true if a season has it
     */
    boolean existsByCode(String code);

    /**
     * Whether a label is taken, ignoring case.
     *
     * @param label the label
     * @return true if a season has it
     */
    boolean existsByLabelIgnoreCase(String label);
}
