package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TokenUsage;

/**
 * One scored reply of the sky-rating eval, from a live call or from a batch.
 *
 * @param eval       the parsed evaluation (rating may be null)
 * @param usage      token usage for this call
 * @param durationMs wall-clock duration for the call, or {@code null} for batch rows
 * @param isBatch    whether this was a Batch API call (50% cost discount)
 */
record SkyEvalReply(SunsetEvaluation eval, TokenUsage usage, Long durationMs, boolean isBatch) {
}
