-- V244: what the snowpack was when the row was written (snow-possible-plan).
--
-- snow_water_now_mm is the modelled snow water at the last whole hour at or before the snow run, the same value on
-- every row of a point that the run updates. It says whether a place has snow now, which snow still to fall does not.
-- Written (null included) for an event still ahead; left alone once the event has passed. Null means unknown.
ALTER TABLE snow_state ADD COLUMN snow_water_now_mm DOUBLE PRECISION;
