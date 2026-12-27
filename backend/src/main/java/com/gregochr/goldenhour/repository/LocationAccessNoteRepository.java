package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.LocationAccessNoteEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

/**
 * Access notes, keyed by location id (V243).
 */
@Repository
public interface LocationAccessNoteRepository extends JpaRepository<LocationAccessNoteEntity, Long> {
}
