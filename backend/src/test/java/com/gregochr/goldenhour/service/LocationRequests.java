package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.AddLocationRequest;
import com.gregochr.goldenhour.model.ParkingSpot;
import com.gregochr.goldenhour.model.PlaceSeason;
import com.gregochr.goldenhour.model.UpdateLocationRequest;

import java.util.List;
import java.util.Set;

/** Builders for the location requests, so that a test names only what it sets. */
final class LocationRequests {

    private LocationRequests() {
    }

    static Add add(String name, double lat, double lon) {
        return new Add(name, lat, lon);
    }

    static Update update() {
        return new Update();
    }

    /** An add request: everything but the name and pin is absent until set. */
    static final class Add {
        private final String name;
        private final double lat;
        private final double lon;
        private Set<SolarEventType> solar;
        private Set<LocationType> types;
        private Set<TideType> tides;
        private Long regionId;
        private Long subRegionId;
        private String driveName;
        private Double driveLat;
        private Double driveLon;
        private Integer elevation;
        private List<ParkingSpot> spots;
        private Integer walk;
        private List<PlaceSeason> seasons;
        private String knownFor;

        private Add(String name, double lat, double lon) {
            this.name = name;
            this.lat = lat;
            this.lon = lon;
        }

        Add solar(Set<SolarEventType> value) {
            solar = value;
            return this;
        }

        Add types(Set<LocationType> value) {
            types = value;
            return this;
        }

        Add tides(Set<TideType> value) {
            tides = value;
            return this;
        }

        Add region(Long value) {
            regionId = value;
            return this;
        }

        Add subRegion(Long value) {
            subRegionId = value;
            return this;
        }

        Add drivePoint(String pointName, Double pointLat, Double pointLon) {
            driveName = pointName;
            driveLat = pointLat;
            driveLon = pointLon;
            return this;
        }

        Add elevation(Integer value) {
            elevation = value;
            return this;
        }

        Add spots(List<ParkingSpot> value) {
            spots = value;
            return this;
        }

        Add walk(Integer value) {
            walk = value;
            return this;
        }

        Add seasons(List<PlaceSeason> value) {
            seasons = value;
            return this;
        }

        Add knownFor(String value) {
            knownFor = value;
            return this;
        }

        AddLocationRequest build() {
            return new AddLocationRequest(name, lat, lon, solar, types, tides, regionId, null, null, elevation, null,
                    null, null, null, null, subRegionId, driveName, driveLat, driveLon, walk, spots, seasons, knownFor);
        }
    }

    /** An update request: everything is absent ("don't change") until set. */
    static final class Update {
        private String name;
        private Double lat;
        private Double lon;
        private Set<SolarEventType> solar;
        private Set<LocationType> types;
        private Set<TideType> tides;
        private Long regionId;
        private Boolean mistProne;
        private Long subRegionId;
        private Integer elevation;
        private Integer floorMetres;
        private Double floorLat;
        private Double floorLng;
        private Boolean clearFloor;
        private Double tideLat;
        private Double tideLng;
        private Boolean clearTide;
        private String driveName;
        private Double driveLat;
        private Double driveLon;
        private Boolean clearDrive;
        private Integer walk;
        private Boolean clearWalk;
        private List<ParkingSpot> spots;
        private List<PlaceSeason> seasons;
        private String knownFor;

        private Update() {
        }

        Update name(String value) {
            name = value;
            return this;
        }

        Update lat(Double value) {
            lat = value;
            return this;
        }

        Update lon(Double value) {
            lon = value;
            return this;
        }

        Update solar(Set<SolarEventType> value) {
            solar = value;
            return this;
        }

        Update types(Set<LocationType> value) {
            types = value;
            return this;
        }

        Update tides(Set<TideType> value) {
            tides = value;
            return this;
        }

        Update region(Long value) {
            regionId = value;
            return this;
        }

        Update mistProne(Boolean value) {
            mistProne = value;
            return this;
        }

        Update subRegion(Long value) {
            subRegionId = value;
            return this;
        }

        Update elevation(Integer value) {
            elevation = value;
            return this;
        }

        Update floor(Integer metres, Double atLat, Double atLng) {
            floorMetres = metres;
            floorLat = atLat;
            floorLng = atLng;
            return this;
        }

        Update clearFloor(Boolean value) {
            clearFloor = value;
            return this;
        }

        Update tidePoint(Double atLat, Double atLng) {
            tideLat = atLat;
            tideLng = atLng;
            return this;
        }

        Update clearTide(Boolean value) {
            clearTide = value;
            return this;
        }

        Update drivePoint(String pointName, Double pointLat, Double pointLon) {
            driveName = pointName;
            driveLat = pointLat;
            driveLon = pointLon;
            return this;
        }

        Update clearDrive(Boolean value) {
            clearDrive = value;
            return this;
        }

        Update walk(Integer value) {
            walk = value;
            return this;
        }

        Update clearWalk(Boolean value) {
            clearWalk = value;
            return this;
        }

        Update seasons(List<PlaceSeason> value) {
            seasons = value;
            return this;
        }

        Update knownFor(String value) {
            knownFor = value;
            return this;
        }

        Update spots(List<ParkingSpot> value) {
            spots = value;
            return this;
        }

        UpdateLocationRequest build() {
            return new UpdateLocationRequest(name, lat, lon, solar, types, tides, regionId, mistProne, subRegionId,
                    elevation, floorMetres, floorLat, floorLng, clearFloor, tideLat, tideLng, clearTide, driveName,
                    driveLat, driveLon, clearDrive, walk, clearWalk, spots, seasons, knownFor);
        }
    }
}
