package com.gregochr.goldenhour.entity;

import com.gregochr.goldenhour.util.Authorities;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

/**
 * JPA entity representing an application user.
 *
 * <p>Implements {@link UserDetails} so Spring Security can load and authenticate users
 * directly from the database. Passwords are stored as BCrypt hashes.
 *
 * <p><strong>The eleven settings columns are {@code updatable = false}, deliberately.</strong> The
 * home postcode and coordinates, the local radius, the drive-time stamp, the
 * map tide mode, the Coming-up last-seen instant, the postcode-prompt dismissal, the places-hint
 * dismissal, the two interests and the interests-asked instant are written only
 * by the column-scoped updates on {@link com.gregochr.goldenhour.repository.AppUserRepository},
 * never by {@code save()} on this entity. It carries neither {@code @Version} nor
 * {@code @DynamicUpdate}, so a whole-entity save writes every updatable column from whatever copy
 * it holds, and several callers hold a copy across
 * a gap: the JWT filter's hourly last-active write, login's (a BCrypt check wide), a password
 * change, the marketing opt-in and the admin paths. Any of them could write back a home or
 * a stamp read before a concurrent settings save committed, and silently undo it. Taking the
 * settings columns out of every entity UPDATE means no such save can reach them.
 * {@code @DynamicUpdate} would not have been enough: a detached copy merged back counts its stale
 * values as changes, and writes them.
 *
 * <p>⚠️ The consequence to know: setting one of these fields on an existing row and calling
 * {@code save()} writes nothing to that column. Inserts are unaffected, and so is reading.
 *
 * <p><strong>So are the two sub-region change columns</strong> ({@code subRegionsGraceUntil},
 * {@code subRegionsChangedAt}, V192): the lock check and its stamp are one conditional scoped update, and a
 * stale whole-entity save must never write an old stamp back over a newer one.
 *
 * <p><strong>The credential and authority columns follow the same rule</strong> (login-registration
 * plan §2 #13): {@code password}, {@code enabled}, {@code passwordChangeRequired}, {@code role},
 * {@code credentialsChangedAt} and {@code credentialsVersion} are {@code updatable = false} too. The
 * first three and the two credential columns are written only by
 * {@link com.gregochr.goldenhour.service.CredentialChangeWriter} (and {@code updateEnabled} for a
 * re-enable), the role only by {@code AppUserRepository#updateRole}. A stale entity saved after a
 * credential change or a demotion committed would otherwise write the old hash, the old enabled flag or
 * the old role back over it — and a filter that trusts the row would then keep an old token alive.
 */
@Entity
@Table(name = "app_user")
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class AppUserEntity implements UserDetails {

    /** Serial version UID for {@link java.io.Serializable} compliance (via {@link UserDetails}). */
    private static final long serialVersionUID = 1L;

    /** Primary key. */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Unique login name. */
    @Column(nullable = false, unique = true, length = 50)
    private String username;

    /** BCrypt-hashed password. */
    @Column(nullable = false, updatable = false)
    private String password;

    /** Application role — ADMIN, PRO_USER, or LITE_USER. */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20, updatable = false)
    private UserRole role;

    /** Whether this account may log in. */
    @Column(nullable = false, updatable = false)
    private boolean enabled;

    /** When the account was created. */
    @Column(nullable = false)
    private LocalDateTime createdAt;

    /** Email address for notifications and identification. */
    @Column(length = 255)
    private String email;

    /** Whether the user must change their password before accessing the app. */
    @Column(nullable = false, updatable = false, columnDefinition = "BOOLEAN NOT NULL DEFAULT FALSE")
    private boolean passwordChangeRequired;

    /**
     * Whether the user has opted in to marketing emails (feature updates, photography tips). Consent is
     * active, so an account nobody ticked the box for (admin-created, seeded) defaults to false. Written
     * only by the scoped {@code AppUserRepository.updateMarketingEmailOptIn}, never by {@code save()}.
     */
    @Builder.Default
    @Column(name = "marketing_email_opt_in", nullable = false, updatable = false)
    private boolean marketingEmailOptIn = false;

    /** Timestamp of the user's most recent activity (updated at most once per hour). */
    @Column(name = "last_active_at")
    private LocalDateTime lastActiveAt;

    /**
     * UK postcode for the user's home location (e.g. "DH1 3LE").
     *
     * <p>Not updatable through the entity — see the class Javadoc. Written by
     * {@code AppUserRepository.updateHome}.
     */
    @Column(name = "home_postcode", length = 10, updatable = false)
    private String homePostcode;

    /**
     * Latitude of the user's home location, resolved from postcode.
     *
     * <p>Not updatable through the entity — see the class Javadoc. Written by
     * {@code AppUserRepository.updateHome}.
     */
    @Column(name = "home_latitude", updatable = false)
    private Double homeLatitude;

    /**
     * Longitude of the user's home location, resolved from postcode.
     *
     * <p>Not updatable through the entity — see the class Javadoc. Written by
     * {@code AppUserRepository.updateHome}.
     */
    @Column(name = "home_longitude", updatable = false)
    private Double homeLongitude;

    /**
     * The caller's "close to home" radius in miles, or {@code null} when never chosen.
     *
     * <p>Null rather than a defaulted 22 so the column distinguishes "left alone" from
     * "deliberately set to 22" — the reader ({@code AskService}) applies the default when reading.
     *
     * <p>Not updatable through the entity — see the class Javadoc. Written by
     * {@code AppUserRepository.updateHome}.
     */
    @Column(name = "local_radius_miles", updatable = false)
    private Integer localRadiusMiles;

    /**
     * When per-user drive times were last calculated from the home location.
     *
     * <p>Not updatable through the entity — see the class Javadoc. Set only by
     * {@code AppUserRepository.stampDriveTimesIfHomeIs}, which stamps only while the home is still
     * the one the drive times were measured from, and cleared by
     * {@code AppUserRepository.clearDriveTimesCalculatedAt} when the home moves.
     */
    @Column(name = "drive_times_calculated_at", updatable = false)
    private Instant driveTimesCalculatedAt;

    /**
     * Whether the Map tab's phone tide cues show — {@code "auto"}, {@code "always"} or
     * {@code "off"}, or {@code null} when never chosen (the client reads null as {@code "auto"}).
     *
     * <p>Null rather than a defaulted {@code "auto"}, so a later stage can change what
     * "never chosen" resolves to without overriding anyone who explicitly picked a mode.
     *
     * <p>Not updatable through the entity — see the class Javadoc. Written by
     * {@code AppUserRepository.updateMapTideModeByUsername}.
     */
    @Column(name = "map_tide_mode", length = 10, updatable = false)
    private String mapTideMode;

    /**
     * When this user last opened the "Coming up" tab, or {@code null} when they never have.
     *
     * <p>The tab badge's only stored state (V152, plan D3): arrivals are computable from the
     * shared almanac payload, so "what is new <em>to you</em>" needs only this one per-user
     * instant. Null renders as no badge and no NEW flags — a brand-new account opens quiet — and
     * the first tab open converts it to now via the client's quiet bootstrap write. Stored as the
     * instant; the Europe/London civil date the client compares against is derived at serve time
     * ({@code ForecastHorizon.civilDate}) so the timezone rule lives in one place.
     *
     * <p>Not updatable through the entity — see the class Javadoc. Written by
     * {@code AppUserRepository.updateComingUpLastSeenAtByUsername}.
     */
    @Column(name = "coming_up_last_seen_at", updatable = false)
    private Instant comingUpLastSeenAt;

    /**
     * When this user dismissed the one-time sign-in postcode prompt ("Not now"), or {@code null}
     * when they never have (V181, login-registration plan §2 #3).
     *
     * <p>The prompt is due while the account has neither a home postcode nor this instant, which
     * {@code UserSettingsService} computes and serves as {@code postcodePromptDue}. Null is "never
     * dismissed" — there is no backfill, so an existing account without a postcode is asked once.
     *
     * <p>Not updatable through the entity — see the class Javadoc. Written by
     * {@code AppUserRepository.updatePostcodePromptDismissedAtByUsername}.
     */
    @Column(name = "postcode_prompt_dismissed_at", updatable = false)
    private Instant postcodePromptDismissedAt;

    /**
     * When this user dismissed the one-time "Bookmark places and watch dates" hint, or made their first
     * favourite of any kind (a place, an area or a date), whichever came first; {@code null} when neither
     * has happened (V230, screen-spec D8).
     *
     * <p>The hint is due while this is null, which {@code UserSettingsService} serves as
     * {@code placesHintDue}. Once set it is never cleared, so removing every favourite does not bring
     * the hint back.
     *
     * <p>Not updatable through the entity - see the class Javadoc. Written by
     * {@code AppUserRepository.updatePlacesHintDismissedAtByUsernameIfNull}.
     */
    @Column(name = "places_hint_dismissed_at", updatable = false)
    private Instant placesHintDismissedAt;

    /**
     * Whether this reader wants night sky events (aurora, meteors, noctilucent cloud), on unless they
     * say otherwise (V253, night-nav plan Contract 3). Sunrise and sunset are always on and not stored.
     *
     * <p>Not updatable through the entity - see the class Javadoc. Written by
     * {@code AppUserRepository.updateInterestsByUsername}.
     */
    @Builder.Default
    @Column(name = "night_sky_events", nullable = false, updatable = false,
            columnDefinition = "BOOLEAN NOT NULL DEFAULT TRUE")
    private boolean nightSkyEvents = true;

    /**
     * Whether this reader wants dark sky nights, off unless they say so (V253).
     *
     * <p>Not updatable through the entity - see the class Javadoc. Written by
     * {@code AppUserRepository.updateInterestsByUsername}.
     */
    @Builder.Default
    @Column(name = "dark_sky_nights", nullable = false, updatable = false,
            columnDefinition = "BOOLEAN NOT NULL DEFAULT FALSE")
    private boolean darkSkyNights = false;

    /**
     * When this reader answered or dismissed the one-time "What do you shoot?" question, or {@code null}
     * when they never have (V253). There is no backfill, so every existing account is asked once. Served as
     * {@code interestsAsked}.
     *
     * <p>Not updatable through the entity - see the class Javadoc. Written by
     * {@code AppUserRepository.updateInterestsByUsername} and {@code updateInterestsAskedAtByUsername}.
     */
    @Column(name = "interests_asked_at", updatable = false)
    private Instant interestsAskedAt;

    /** When the user accepted the Terms &amp; Conditions. */
    @Column(name = "terms_accepted_at")
    private Instant termsAcceptedAt;

    /** The version of the Terms &amp; Conditions the user accepted (e.g. "April 2026"). */
    @Column(name = "terms_version", length = 20)
    private String termsVersion;

    /**
     * When the account's credentials last changed (a password change or reset, an admin temporary
     * password, activation, a disable), or its creation. Null on a row that has never changed since the
     * column existed. Kept beside {@link #credentialsVersion} as the human-readable stamp and as the
     * input of the JWT filter's rule for tokens issued before the counter existed.
     */
    @Column(name = "credentials_changed_at", updatable = false)
    private Instant credentialsChangedAt;

    /**
     * The account's credential version: a monotonic counter bumped by exactly one, in the same
     * statement that stamps {@link #credentialsChangedAt}, by every credential change. The access token
     * carries it as its {@code cv} claim and the JWT filter requires the claim to EQUAL this value.
     * A primitive with a column default, never a boxed {@code Long} whose null would be sent on insert
     * and defeat the database default.
     */
    @Column(name = "credentials_version", nullable = false, updatable = false,
            columnDefinition = "BIGINT NOT NULL DEFAULT 0")
    private long credentialsVersion;

    /**
     * How many reminders the pending-registration sweep has sent this never-verified sign-up (0, 1 or 2).
     * Written only by {@code AppUserRepository#advanceReminderStage} / {@code #revertReminderStage}.
     * A primitive {@code int} (Postgres {@code INTEGER}, which {@code ddl-auto: validate} requires) with a
     * column default, the {@link #credentialsVersion} precedent: local and test H2 build the column from
     * this mapping, and without the default every insert would fail NOT NULL.
     */
    @Column(name = "verification_reminders_sent", nullable = false, updatable = false, insertable = false,
            columnDefinition = "INTEGER NOT NULL DEFAULT 0")
    private int verificationRemindersSent;

    /**
     * When the final reminder was sent (JVM default zone, zone-less like {@code created_at}), or null. The
     * purge waits for it. Written only by the sweep's conditional updates.
     */
    @Column(name = "final_reminder_sent_at", updatable = false, insertable = false)
    private LocalDateTime finalReminderSentAt;

    /**
     * When the dormant-account sweep warned this reader that their account will be deleted (JVM default zone,
     * zone-less like {@code created_at}), or null. Only a warning stamped AFTER the reader's last activity
     * counts: a later sign-in makes it stale. Written only by
     * {@code AppUserRepository#stampDormancyWarning}, after the mail sender accepted the warning.
     */
    @Column(name = "dormancy_warning_sent_at", updatable = false, insertable = false)
    private LocalDateTime dormancyWarningSentAt;

    /**
     * The last day (a UK civil date, inclusive) of this reader's free sub-region changes, or {@code null}
     * before their first choice (V192, sub-regions-plan D4). Set once, by the first choice.
     *
     * <p>Not updatable through the entity — see the class Javadoc. Written only by
     * {@code AppUserRepository.startSubRegionGraceIfUnset}.
     */
    @Column(name = "sub_regions_grace_until", updatable = false)
    private LocalDate subRegionsGraceUntil;

    /**
     * When this reader last made a sub-region change that starts the lock (UTC wall clock, zone-less like
     * {@code created_at}), or {@code null} when nothing is locked (V192, sub-regions-plan D4). Compared only as
     * a UK civil date.
     *
     * <p>Not updatable through the entity — see the class Javadoc. Written only by
     * {@code AppUserRepository.stampSubRegionsChanged}, {@code stampSubRegionsChangedIfUnlocked} and
     * {@code clearSubRegionsChangedAt}.
     */
    @Column(name = "sub_regions_changed_at", updatable = false)
    private LocalDateTime subRegionsChangedAt;

    /**
     * Returns a single {@link GrantedAuthority} derived from {@link #role}.
     * Spring Security requires the {@code ROLE_} prefix for {@code hasRole()} expressions.
     *
     * @return authorities list containing exactly one entry
     */
    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        return List.of(new SimpleGrantedAuthority(Authorities.ROLE_PREFIX + role.name()));
    }

    /**
     * Returns whether this account may log in.
     *
     * <p>Written out by hand — rather than left to {@code @Getter} like every other accessor —
     * because {@link UserDetails#isEnabled()} is a <em>default</em> method returning {@code true}.
     * If Lombok ever stopped generating this accessor under that exact name (the field renamed,
     * or widened from {@code boolean} to {@code Boolean}, which yields {@code getEnabled()}), the
     * class would silently inherit the default and authenticate every disabled account. The
     * {@code @Override} makes that a compile error instead. The two abstract accessors
     * ({@code getUsername}, {@code getPassword}) need no such guard — dropping either fails to
     * compile on its own.
     *
     * @return {@code true} if the account is enabled
     */
    @Override
    public boolean isEnabled() {
        return enabled;
    }

    /** {@inheritDoc} */
    @Override
    public boolean isAccountNonExpired() {
        return true;
    }

    /** {@inheritDoc} */
    @Override
    public boolean isAccountNonLocked() {
        return true;
    }

    /** {@inheritDoc} */
    @Override
    public boolean isCredentialsNonExpired() {
        return true;
    }
}
