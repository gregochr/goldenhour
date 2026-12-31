package com.gregochr.goldenhour.model;

/**
 * A night's answer within one drive tier. Both fields are null when no place is in reach.
 *
 * @param verdict the verdict over the places in reach, or null
 * @param best    the best place in reach, or null
 */
public record NightTier(DisplayVerdict verdict, NightBest best) {
}
