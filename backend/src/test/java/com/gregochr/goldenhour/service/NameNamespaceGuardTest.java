package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.AreaEntity;
import com.gregochr.goldenhour.entity.LocationAliasEntity;
import com.gregochr.goldenhour.model.LocationNameRow;
import com.gregochr.goldenhour.repository.AreaRepository;
import com.gregochr.goldenhour.repository.LocationAliasRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.RegionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * {@link NameNamespaceGuard#areaNameClash}: which clash is reported when a name clashes more than once, and
 * which tables are read before the answer is known.
 */
@ExtendWith(MockitoExtension.class)
class NameNamespaceGuardTest {

    @Mock
    private LocationRepository locationRepository;
    @Mock
    private LocationAliasRepository locationAliasRepository;
    @Mock
    private AreaRepository areaRepository;
    @Mock
    private RegionRepository regionRepository;

    private NameNamespaceGuard guard;

    @BeforeEach
    void setUp() {
        guard = new NameNamespaceGuard(locationRepository, locationAliasRepository, areaRepository,
                regionRepository);
    }

    private static AreaEntity area(long id, String name, String... aliases) {
        AreaEntity area = new AreaEntity();
        area.setId(id);
        area.setName(name);
        area.setAliases(Set.of(aliases));
        return area;
    }

    private void areas(AreaEntity... areas) {
        when(areaRepository.findAll()).thenReturn(List.of(areas));
    }

    private void locations(String... names) {
        List<LocationNameRow> rows = new java.util.ArrayList<>();
        for (int i = 0; i < names.length; i++) {
            rows.add(new LocationNameRow((long) i + 1, names[i]));
        }
        when(locationRepository.findAllNames()).thenReturn(rows);
    }

    private void locationAliases(String... aliases) {
        List<LocationAliasEntity> rows = new java.util.ArrayList<>();
        for (int i = 0; i < aliases.length; i++) {
            rows.add(new LocationAliasEntity((long) i + 1, aliases[i]));
        }
        when(locationAliasRepository.findAll()).thenReturn(rows);
    }

    @Test
    @DisplayName("an area's own name wins over a location name and a location alias, and neither is read")
    void areaNameIsReportedFirst() {
        areas(area(1, "Simonside"));

        assertThat(guard.areaNameClash("simonside", null))
                .contains("'simonside' is already the named area 'Simonside'");
        verifyNoInteractions(locationRepository, locationAliasRepository, regionRepository);
    }

    @Test
    @DisplayName("an area's alias wins over a location name, and no location is read")
    void areaAliasIsReportedBeforeLocations() {
        areas(area(1, "Cheviot Hills", "The Cheviots"));

        assertThat(guard.areaNameClash("the cheviots", null))
                .contains("'the cheviots' is already a name for the named area 'Cheviot Hills'");
        verifyNoInteractions(locationRepository, locationAliasRepository);
    }

    @Test
    @DisplayName("within one area the name is checked before its aliases")
    void areaNameBeforeItsOwnAlias() {
        areas(area(1, "Steel Rigg", "steel-rigg"));

        assertThat(guard.areaNameClash("Steel Rigg", null))
                .contains("'Steel Rigg' is already the named area 'Steel Rigg'");
    }

    @Test
    @DisplayName("areas are taken in the order read: an earlier area's alias beats a later area's name")
    void earlierAreaWins() {
        areas(area(1, "First", "Whin Sill"), area(2, "Whin Sill"));

        assertThat(guard.areaNameClash("Whin Sill", null))
                .contains("'Whin Sill' is already a name for the named area 'First'");
    }

    @Test
    @DisplayName("the area being edited is skipped, names and aliases, and the next area still counts")
    void editedAreaIsNotAClash() {
        areas(area(1, "Whin Sill", "Whin Sill"), area(2, "Other", "Whin Sill"));

        assertThat(guard.areaNameClash("Whin Sill", 1L))
                .contains("'Whin Sill' is already a name for the named area 'Other'");
    }

    @Test
    @DisplayName("a location name is reported before a location alias, and the first location listed wins")
    void locationNameBeforeAlias() {
        areas();
        locations("Elsewhere", "Steel Rigg Car Park", "Steel Rigg");

        assertThat(guard.areaNameClash("Steel Rigg", null))
                .contains("'Steel Rigg' is part of the location name 'Steel Rigg Car Park'");
        verifyNoInteractions(locationAliasRepository);
    }

    @Test
    @DisplayName("with no area or location name, the first matching location alias is reported; "
            + "areas, then names, then aliases are read")
    void aliasIsReportedLast() {
        areas(area(1, "Cheviot Hills"));
        locations("Elsewhere");
        locationAliases("Nowhere", "Old Steel Rigg", "Steel Rigg");

        assertThat(guard.areaNameClash("Steel Rigg", null))
                .contains("'Steel Rigg' is part of the location's other name 'Old Steel Rigg'");
        InOrder order = inOrder(areaRepository, locationRepository, locationAliasRepository);
        order.verify(areaRepository).findAll();
        order.verify(locationRepository).findAllNames();
        order.verify(locationAliasRepository).findAll();
        order.verifyNoMoreInteractions();
    }

    @Test
    @DisplayName("a free name is empty after all three reads")
    void freeName() {
        areas(area(1, "Cheviot Hills"));
        locations("Elsewhere");
        locationAliases("Nowhere");

        assertThat(guard.areaNameClash("Steel Rigg", null)).isEmpty();
    }

    @Test
    @DisplayName("a name with no words is free without reading anything")
    void noWords() {
        assertThat(guard.areaNameClash("!!", null)).isEmpty();
        verifyNoInteractions(areaRepository, locationRepository, locationAliasRepository);
    }
}
