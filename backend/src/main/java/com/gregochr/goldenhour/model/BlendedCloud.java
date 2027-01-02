package com.gregochr.goldenhour.model;

/**
 * The blended readings for one slot: every low-cloud figure taken from the sun's side, after its
 * frozen table (low-cloud-blend-rescue-plan.md §3).
 *
 * @param cone   the solar-horizon cone (113 km), cone table
 * @param far    the far point (226 km), far table
 * @param trend  the hours before the event: low cloud from the blend with the cone table, mid and
 *               high as today
 * @param upwind the upwind point, now and at the event (far table), or {@code null} when there is
 *               none or a model is missing there
 */
public record BlendedCloud(int cone, int far, SolarCloudTrend trend, UpwindCloudSample upwind) {
}
