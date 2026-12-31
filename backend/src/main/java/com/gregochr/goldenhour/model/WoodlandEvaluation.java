package com.gregochr.goldenhour.model;

/**
 * A woodland-prompt evaluation: the year-round conditions score for a location under canopy.
 *
 * <p>Deliberately a type of its own, separate from the sky evaluation: woodland is a different
 * <em>subject</em>, and a shared carrier would let a woodland response be recorded as a sky
 * component.
 *
 * @param rating   1–5 woodland conditions rating, or null when the response omitted it
 * @param summary  one-sentence user-facing summary
 * @param headline optional short card header in Claude's voice
 */
public record WoodlandEvaluation(Integer rating, String summary, String headline) {
}
