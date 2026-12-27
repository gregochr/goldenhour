package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.model.AccessNoteDto;
import com.gregochr.goldenhour.model.AccessNoteRequest;
import com.gregochr.goldenhour.service.LocationAccessNoteService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Admin-only access notes (access-notes-plan D1): how to get to a location and what could stop you. Under
 * {@code /api/admin}, which {@code SecurityConfig} gates and {@code HttpCachingConfig} never revalidates, so
 * every body is served {@code no-store}. No other payload carries a note.
 */
@RestController
@RequestMapping("/api/admin/location-notes")
@PreAuthorize("hasRole('ADMIN')")
@RequiredArgsConstructor
public class AdminLocationNotesController {

    private final LocationAccessNoteService noteService;

    /**
     * Reads one location's note.
     *
     * @param locationId the location's primary key
     * @return 200 with the note; 204 when there is none; 404 for an unknown location; 403 for a non-admin
     */
    @GetMapping("/{locationId}")
    public ResponseEntity<AccessNoteDto> get(@PathVariable Long locationId) {
        return noteService.find(locationId)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    /**
     * Creates or replaces the whole note.
     *
     * @param locationId the location's primary key
     * @param request    the note
     * @return 200 with it as stored; 400 naming the field; 404 for an unknown location; 403 for a non-admin
     */
    @PutMapping("/{locationId}")
    public ResponseEntity<AccessNoteDto> put(@PathVariable Long locationId, @RequestBody AccessNoteRequest request) {
        return ResponseEntity.ok(noteService.save(locationId, request));
    }

    /**
     * Removes the note.
     *
     * @param locationId the location's primary key
     * @return 204, also when there was no note; 404 for an unknown location; 403 for a non-admin
     */
    @DeleteMapping("/{locationId}")
    public ResponseEntity<Void> delete(@PathVariable Long locationId) {
        noteService.delete(locationId);
        return ResponseEntity.noContent().build();
    }
}
