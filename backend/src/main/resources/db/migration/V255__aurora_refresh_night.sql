-- V255: the night whose refresh before dark has been paid for (docs/engineering/aurora-dark-hours-cloud-plan.md
-- Phase 2). Set by its own UPDATE before the Claude call, so a restart during the call cannot pay twice. Null
-- until a refresh has been attempted; a row rebuilt by a save carries it over.
ALTER TABLE aurora_alert_snapshot ADD COLUMN refresh_night DATE;
