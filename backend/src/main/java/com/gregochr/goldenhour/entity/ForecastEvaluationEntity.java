package com.gregochr.goldenhour.entity;

import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import jakarta.persistence.Column;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;

/**
 * JPA entity representing a single forecast evaluation run for one location, date, and target type.
 *
 * <p>Multiple rows per target date are expected — one per scheduled run — enabling accuracy
 * tracking as the forecast horizon narrows from T+7 down to T+0.
 *
 * <p>Feature clusters (tide, directional cloud, cloud approach, storm surge, inversion,
 * triage) live in {@link Embedded} value objects mapping to the same columns — Hibernate
 * materialises a cluster whose columns are all null as a {@code null} embeddable, so readers
 * go through each type's {@code orEmpty} view.
 */
@Entity
@Table(name = "forecast_evaluation")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ForecastEvaluationEntity {

    /** Database primary key. */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Latitude of the forecast location in decimal degrees. */
    @Column(name = "location_lat", nullable = false, precision = 9, scale = 6)
    private BigDecimal locationLat;

    /** Longitude of the forecast location in decimal degrees. */
    @Column(name = "location_lon", nullable = false, precision = 9, scale = 6)
    private BigDecimal locationLon;

    /** The location this forecast was evaluated for. */
    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "location_id", nullable = false)
    private LocationEntity location;

    /** The calendar date this evaluation is forecasting. */
    @Column(name = "target_date", nullable = false)
    private LocalDate targetDate;

    /** Whether this evaluation is for sunrise or sunset. */
    @Enumerated(EnumType.STRING)
    @Column(name = "target_type", nullable = false, length = 10)
    private TargetType targetType;

    /** UTC timestamp when this evaluation was computed. */
    @Column(name = "forecast_run_at", nullable = false)
    private LocalDateTime forecastRunAt;

    /** Number of days between forecast_run_at and target_date. */
    @Column(name = "days_ahead", nullable = false)
    private Integer daysAhead;

    /**
     * Horizon-derived forecast confidence ({@code HIGH}/{@code MEDIUM}/{@code LOW}) for this
     * evaluation, stored as the enum name. A single evaluation has no region spread, so this is
     * the horizon base only (see {@code ConfidenceDeriver.fromHorizon}); the spread-aware region
     * confidence is computed separately at briefing-serve time. Durable per-row record for
     * analytics (e.g. how far-ahead forecasts pan out). Nullable for legacy rows.
     */
    @Column(name = "confidence", length = 20)
    private String confidence;

    /** Low cloud cover percentage (0-100) in the ±30 min window. */
    @Column(name = "low_cloud")
    private Integer lowCloud;

    /** Mid cloud cover percentage (0-100) in the ±30 min window. */
    @Column(name = "mid_cloud")
    private Integer midCloud;

    /** High cloud cover percentage (0-100) in the ±30 min window. */
    @Column(name = "high_cloud")
    private Integer highCloud;

    /** Visibility in metres. */
    @Column(name = "visibility")
    private Integer visibility;

    /** Wind speed in m/s. */
    @Column(name = "wind_speed", precision = 5, scale = 2)
    private BigDecimal windSpeed;

    /** Wind direction in degrees (0-360). */
    @Column(name = "wind_direction")
    private Integer windDirection;

    /** Precipitation in mm. */
    @Column(name = "precipitation", precision = 5, scale = 2)
    private BigDecimal precipitation;

    /** Relative humidity percentage. */
    @Column(name = "humidity")
    private Integer humidity;

    /** WMO weather condition code. */
    @Column(name = "weather_code")
    private Integer weatherCode;

    /** Atmospheric boundary layer height in metres. */
    @Column(name = "boundary_layer_height")
    private Integer boundaryLayerHeight;

    /** Incoming shortwave solar radiation in W/m². */
    @Column(name = "shortwave_radiation", precision = 7, scale = 2)
    private BigDecimal shortwaveRadiation;

    /** Fine particulate matter concentration in µg/m³. */
    @Column(name = "pm2_5", precision = 7, scale = 2)
    private BigDecimal pm25;

    /** Dust concentration in µg/m³. */
    @Column(name = "dust", precision = 7, scale = 2)
    private BigDecimal dust;

    /** Aerosol optical depth (dimensionless). */
    @Column(name = "aerosol_optical_depth", precision = 5, scale = 3)
    private BigDecimal aerosolOpticalDepth;

    /** Air temperature at 2 m above ground in °C. Populated for all evaluation models. */
    @Column(name = "temperature_celsius")
    private Double temperatureCelsius;

    /** Dew point at 2 m above ground in °C. Null for historical rows. */
    @Column(name = "dew_point_celsius")
    private Double dewPointCelsius;

    /** Apparent (feels-like) temperature at 2 m above ground in °C. Populated for all models. */
    @Column(name = "apparent_temperature_celsius")
    private Double apparentTemperatureCelsius;

    /** Probability of precipitation in percent (0–100). Populated for all evaluation models. */
    @Column(name = "precipitation_probability_percent")
    private Integer precipitationProbabilityPercent;

    /** Which evaluation path produced this row — HAIKU, SONNET, or WILDLIFE (comfort-only). */
    @Enumerated(EnumType.STRING)
    @Column(name = "evaluation_model", length = 10)
    private EvaluationModel evaluationModel;

    /** Colour potential rating assigned by Claude (1 = poor, 5 = exceptional). Populated by Haiku only. */
    @Column(name = "rating")
    private Integer rating;

    /**
     * Claude's own sky rating (1-5) before the tide score is averaged in; {@link #rating} is the
     * combined star. Written by the batch result handler only; null for the sky-not-forecast
     * substitution, triage rows, rows scored before V164 and the synchronous engine. Read on the
     * serve path by {@code EvaluationViewService} so a row-served slot carries it as a
     * cache-served one does, but never serialised from the entity to any API response directly.
     */
    @Column(name = "sky_rating")
    private Integer skyRating;

    /**
     * Claude's sky rating (4 or 5) when {@code WeakScoresCap} cut it to 3, otherwise null (V252). Never
     * served: it exists so a capped 3 can be told from a real one and the cap measured.
     */
    @Column(name = "sky_rating_uncapped")
    private Integer skyRatingUncapped;

    /** Dramatic colour potential score (0–100). Requires clouds to catch and reflect light. */
    @Column(name = "fiery_sky_potential")
    private Integer fierySkyPotential;

    /** Overall light quality score (0–100). Can score well with a clear sky. */
    @Column(name = "golden_hour_potential")
    private Integer goldenHourPotential;

    /** Claude's plain English explanation of the evaluation. */
    @Column(name = "summary", columnDefinition = "TEXT")
    private String summary;

    /** Claude-authored short headline (4–9 words). Null for historical rows or when Claude omitted it. */
    @Column(name = "headline", length = 255)
    private String headline;

    /** UTC time of the solar event (sunrise or sunset). */
    @Column(name = "solar_event_time")
    private LocalDateTime solarEventTime;

    /** Compass azimuth in degrees (clockwise from North) of the solar event. */
    @Column(name = "azimuth_deg")
    private Integer azimuthDeg;

    /** Tide context at the solar event, or null for inland locations. */
    @Embedded
    private TideDetails tide;

    /** Directional cloud sampling (solar/antisolar/far-field), or null if unavailable. */
    @Embedded
    private DirectionalCloudDetails directionalCloud;

    /** What the low-cloud blend said (V258, V260, V261), or {@code null} when not recorded. Never served. */
    @Embedded
    private LowCloudBlendDetails lowCloudBlend;

    /** No longer written (basic-tier-removal-plan.md); kept for history. */
    @Column(name = "basic_fiery_sky_potential")
    private Integer basicFierySkyPotential;

    /** No longer written (basic-tier-removal-plan.md); kept for history. */
    @Column(name = "basic_golden_hour_potential")
    private Integer basicGoldenHourPotential;

    /** No longer written (basic-tier-removal-plan.md); kept for history. */
    @Column(name = "basic_summary", columnDefinition = "TEXT")
    private String basicSummary;

    /** Cloud approach risk (solar-horizon trend + upwind sample), or null if unavailable. */
    @Embedded
    private CloudApproachDetails cloudApproach;

    /** Storm surge components and adjusted range, or null for inland locations. */
    @Embedded
    private StormSurgeDetails surge;

    /** Cloud inversion likelihood, or null for ineligible locations. */
    @Embedded
    private InversionDetails inversion;

    /**
     * Claude's own reading of valley mist at a {@code mist_prone} site (a {@code MistPotential}
     * name), or null for every other site and every row before V186. A plain String like the
     * inversion's {@code potential}, not {@code @Enumerated}. Drives the map badge alone: the
     * hot topic reads the calculator, and this echo only stands in for it (valley-mist-plan M2).
     */
    @Column(name = "mist_potential", length = 10)
    private String mistPotential;

    /** Triage stand-down details, or null if the row was scored by Claude. */
    @Embedded
    private TriageDetails triage;

    /**
     * Batch submission lifecycle for a row inserted at {@code fc-} (sky lane) batch submit time.
     * Null for every sync-engine and triage row, and for every row inserted before this column
     * existed — never a fourth state, just "not part of the batch pending/scored/abandoned
     * lifecycle". See {@link BatchState}.
     */
    @Enumerated(EnumType.STRING)
    @Column(name = "batch_state", length = 20)
    private BatchState batchState;

    /**
     * When this row GOT its rating or triage reason — its <em>availability</em> instant (V178).
     *
     * <p>Stamped from the clock wherever a row acquires something to say: {@code
     * ForecastService} for a row inserted with a rating or a triage reason (the synchronous engine,
     * a triage or sentinel row), and {@code ForecastResultHandler#scoreEvaluationRow} for a batch's
     * {@code PENDING} row scored in place. A row still {@code PENDING} or {@code ABANDONED}, an
     * {@code HOURLY} comfort row keep {@code null}, and so does a row written before V178 that had
     * nothing to say; one that had a rating or a triage reason was stamped once, with its
     * {@link #forecastRunAt}, by V183 (a deliberate, bounded backfill, outcome-rating plan §0 O7).
     *
     * <p>⚠️ <b>Not {@link #forecastRunAt}.</b> That is a SUBMISSION instant (a batch row is stamped
     * when built, before its batch's own submit time is known, and the Batch API may land the result
     * a day later), so it cannot say what existed at a given moment. {@code AsOfEventResolver} uses
     * this column as the availability bound alone and {@code forecastRunAt} as the retraction
     * comparison, exactly as {@code EvaluationViewService} compares a stability skip with the
     * submission instant. A {@code null} here is never a candidate for the as-of-event resolution.
     */
    @Column(name = "scored_at")
    private Instant scoredAt;

    /**
     * The release ({@code APP_VERSION}, V182) running when this row got its rating or triage reason,
     * stamped beside {@link #scoredAt} at the same two seams. {@code null} for a row not yet scored
     * and for every row written before V182. The calibration report buckets by it.
     */
    @Column(name = "app_build", length = 40)
    private String appBuild;

    /**
     * SHA-256 (hex) of the SKY system prompt this row's batch request carried (V182), stamped when
     * the batch is submitted. The system prompt rather than the whole user message, because the user
     * message embeds the slot's own weather and would differ on every row. {@code null} for a row
     * with no batch request behind it (the synchronous engine, a triage row, a comfort row), for a
     * woodland request and for every row written before V182.
     */
    @Column(name = "prompt_hash", length = 64)
    private String promptHash;

    /**
     * Convenience accessor for the owning location's name.
     *
     * @return the location name, or {@code null} if the location is not set
     */
    public String getLocationName() {
        return location != null ? location.getName() : null;
    }

    /**
     * Whether this row's low-cloud readings are the blend's
     * ({@link com.gregochr.goldenhour.model.LowCloudBlendRecord#usedBlend}).
     *
     * @return true for a row whose sun-side low cloud is the blend's
     */
    public boolean usedLowCloudBlend() {
        return lowCloudBlend != null && LowCloudBlendRecord.usedBlend(lowCloudBlend.getUsed(),
                lowCloudBlend.getRescue(), directionalCloud == null ? null : directionalCloud.getSolarLow(),
                lowCloudBlend.getMetSolarLowCloud());
    }
}
