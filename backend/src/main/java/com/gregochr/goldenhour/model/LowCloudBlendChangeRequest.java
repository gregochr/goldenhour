package com.gregochr.goldenhour.model;

/**
 * The body of {@code PUT /api/models/low-cloud-blend}. Text, so that an unknown name is answered with a
 * sentence of its own.
 *
 * @param scope   {@code NEAR} or {@code FURTHER}
 * @param setting one of that scope's settings
 */
public record LowCloudBlendChangeRequest(String scope, String setting) {
}
