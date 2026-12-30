-- V249: the Open-Meteo day count, kept (docs/engineering/open-meteo-savings-plan.md, U1).
--
--   open_meteo_usage        weighted calls per UTC day and source. source is a plain string (no CHECK), so a
--                           new source needs no migration. About 10 rows a day, kept for ever.
--   open_meteo_daily_limit  the first time each UTC day that Open-Meteo refused for the daily limit.

CREATE TABLE open_meteo_usage (
    id             BIGSERIAL PRIMARY KEY,
    usage_date     DATE          NOT NULL,
    source         VARCHAR(40)   NOT NULL,
    weighted_calls NUMERIC(10,1) NOT NULL,
    CONSTRAINT uq_open_meteo_usage_date_source UNIQUE (usage_date, source)
);

CREATE TABLE open_meteo_daily_limit (
    usage_date       DATE      PRIMARY KEY,
    first_refused_at TIMESTAMP NOT NULL
);
