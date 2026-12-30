-- V250: the looked-up surface height of a place with no recorded one, kept across restarts
-- (open-meteo-savings-plan.md S4).
--
-- SnowStateRefreshJob buys a height from Open-Meteo's elevation API for each such place; held only in memory, every
-- restart bought them again. surface_height_lat / surface_height_lon are the coordinates the height was read for, so
-- a place that has since moved is looked up again. All three are set together, by
-- LocationRepository.updateSurfaceHeight alone (updatable = false on the entity). elevation_m is not touched: other
-- calculators read it. Additive, nothing seeded.
ALTER TABLE locations ADD COLUMN surface_height_m DOUBLE PRECISION;
ALTER TABLE locations ADD COLUMN surface_height_lat DOUBLE PRECISION;
ALTER TABLE locations ADD COLUMN surface_height_lon DOUBLE PRECISION;
