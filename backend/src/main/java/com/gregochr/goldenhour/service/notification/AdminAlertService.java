package com.gregochr.goldenhour.service.notification;

import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.TideSourceChange;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.util.LogSanitizer;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.function.Supplier;

/**
 * Emails every enabled ADMIN account when the pipeline orchestrator marks a cycle
 * {@code DEGRADED} — the one admin-alert channel this app has, born from the
 * 2026-09-29 incident where a fully-failed forecast batch submission left the
 * cycle {@code COMPLETED}, silently serving ratings a day stale, with nobody told.
 *
 * <p>The same channel also carries the two alerts of the location auto-disable rule
 * ({@code LocationFailureService}): one when a cycle disables places, one when more places qualify
 * than the per-cycle cap allows and none is disabled.
 *
 * <p><b>Why a new, dedicated service rather than the existing notification
 * machinery.</b> The forecast-result notification channels
 * (email/Pushover/macOS toast, {@code NotificationChannel}/{@code NotificationDispatcher}) were
 * disabled in production and have since been deleted; an operational alert never belonged on a
 * user-facing feature flag or on a notification budget meant for forecast results.
 * {@link UserEmailService} is the right sibling to imitate instead: it already
 * sends transactional mail successfully in production (registration, password
 * reset) via the same {@link JavaMailSender} bean and the same {@code
 * noreply@photocast.online} from-address — this class reuses exactly that
 * infrastructure, for a different audience and a different trigger.
 *
 * <p>Recipients are every {@link AppUserEntity} with {@link UserRole#ADMIN} whose
 * {@code enabled} flag is true AND whose {@code email} is non-blank — an admin
 * account created without an email (the seeded default admin, for instance) is
 * silently skipped rather than causing a send failure, since it was never
 * reachable by mail in the first place.
 *
 * <p><b>Best-effort by design.</b> {@link #sendPipelineDegradedAlert} is
 * {@link Async} and every failure inside it — no mail sender configured, no
 * enabled admin with an email, or the send itself throwing — is caught and logged
 * at WARN. It must never throw into the orchestrator's thread and must never
 * change a pipeline run's status; the run is already DEGRADED by the time this is
 * called, and a failed alert does not make it any more or less degraded.
 */
@Service
public class AdminAlertService {

    private static final Logger LOG = LoggerFactory.getLogger(AdminAlertService.class);

    /** Matches {@link UserEmailService}'s own from-address exactly — one sender identity. */
    private static final String FROM_ADDRESS = "noreply@photocast.online";

    private static final DateTimeFormatter TRIGGER_TIME_FORMAT =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm 'UTC'").withZone(ZoneOffset.UTC);

    private final JavaMailSender mailSender;
    private final AppUserRepository appUserRepository;
    private final boolean enabled;

    /**
     * Constructs the service.
     *
     * @param mailSender         Spring mail sender (optional — null when SMTP is not configured,
     *                           matching {@link UserEmailService}'s own constructor)
     * @param appUserRepository  resolves the enabled-ADMIN recipient list
     * @param enabled            {@code notifications.admin-alerts.enabled}, default {@code false}
     *                           when absent — {@code application-local.yml} points {@code
     *                           spring.mail} at a real SMTP server, so this must default OFF or a
     *                           local run with {@code MAIL_PASSWORD} set would email every ADMIN
     *                           in the local database on a degraded run
     */
    public AdminAlertService(
            @Autowired(required = false) JavaMailSender mailSender,
            AppUserRepository appUserRepository,
            @Value("${notifications.admin-alerts.enabled:false}") boolean enabled) {
        this.mailSender = mailSender;
        this.appUserRepository = appUserRepository;
        this.enabled = enabled;
    }

    /**
     * Sends the "pipeline run degraded" alert to every enabled ADMIN with an email address.
     *
     * <p>Called exactly once by {@code PipelineOrchestrator}, immediately after a cycle is marked
     * {@link com.gregochr.goldenhour.entity.PipelineRunStatus#DEGRADED} — never for a run that
     * completes cleanly or that fails outright (a FAILED run has its own, separate visibility via
     * the Pipeline Runs admin UI; this channel exists for DEGRADED specifically because that status
     * is the one case where the app keeps serving traffic while quietly stale).
     *
     * @param runId          the degraded pipeline run's id
     * @param cycleType      NIGHTLY, INTRADAY or EVENING
     * @param triggerTime    when the cycle started (UTC)
     * @param failureSummary the same detail string recorded on the run's {@code failureReason} —
     *                       e.g. {@code "3 of 3 forecast batch submissions failed (510 requests
     *                       not submitted — near-term inland, near-term coastal, far-term
     *                       inland)"}
     */
    @Async
    public void sendPipelineDegradedAlert(Long runId, CycleType cycleType, Instant triggerTime,
            String failureSummary) {
        if (!enabled) {
            LOG.debug("notifications.admin-alerts.enabled=false — skipping pipeline-degraded "
                    + "admin alert (runId={})", runId);
            return;
        }
        Supplier<String> subject = () -> "PhotoCast: pipeline run " + runId + " degraded — "
                + subjectClause(failureSummary);
        deliver(subject, () -> buildBody(runId, cycleType, triggerTime, failureSummary),
                "pipeline-degraded", runId);
    }

    /**
     * Sends the "locations auto-disabled" alert: one message per cycle naming every place the
     * cycle's settle disabled after {@code LocationFailureService#AUTO_DISABLE_THRESHOLD}
     * consecutive counted failures, with the stored reason for each.
     *
     * <p>Same channel, same recipients and same best-effort rules as
     * {@link #sendPipelineDegradedAlert}: asynchronous, never throws, silent when alerts are
     * disabled or no mail sender or admin address exists. A place that vanishes from every user's
     * Plan and map is exactly what an admin must hear about.
     *
     * @param runId       the pipeline run whose settle disabled the places
     * @param cycleType   NIGHTLY, INTRADAY or EVENING
     * @param triggerTime when the cycle started (UTC)
     * @param disabled    the places disabled this cycle, each with its stored reason
     */
    @Async
    public void sendLocationsAutoDisabledAlert(Long runId, CycleType cycleType, Instant triggerTime,
            List<DisabledLocation> disabled) {
        if (!enabled) {
            LOG.debug("notifications.admin-alerts.enabled=false — skipping locations-auto-disabled "
                    + "admin alert (runId={})", runId);
            return;
        }
        String noun = disabled.size() == 1 ? "location" : "locations";
        Supplier<String> subject = () -> "PhotoCast: " + disabled.size() + " " + noun
                + " auto-disabled after pipeline run " + runId;
        deliver(subject, () -> buildAutoDisabledBody(runId, cycleType, triggerTime, disabled),
                "locations-auto-disabled", runId);
    }

    /**
     * Sends the "auto-disable cap" alert: more places than {@code
     * LocationFailureService#MAX_DISABLED_PER_CYCLE} reached the failure threshold in one cycle, so
     * none was disabled. Many places failing at once points at something systemic (an outage, a bad
     * deploy, a rejected key) rather than many broken places, and an admin must hear about that
     * instead of finding the roster silently emptied or silently untouched.
     *
     * @param runId       the pipeline run whose settle hit the cap
     * @param cycleType   NIGHTLY, INTRADAY or EVENING
     * @param triggerTime when the cycle started (UTC)
     * @param names       every place that qualified for disabling this cycle
     * @param cap         the per-cycle disable cap that was exceeded
     */
    @Async
    public void sendLocationDisableCapAlert(Long runId, CycleType cycleType, Instant triggerTime,
            List<String> names, int cap) {
        if (!enabled) {
            LOG.debug("notifications.admin-alerts.enabled=false — skipping location-disable-cap "
                    + "admin alert (runId={})", runId);
            return;
        }
        Supplier<String> subject = () -> "PhotoCast: " + names.size()
                + " locations failed repeatedly on pipeline run " + runId + " — none disabled";
        deliver(subject, () -> buildCapBody(runId, cycleType, triggerTime, names, cap),
                "location-disable-cap", runId);
    }

    /**
     * Sends the "Ask spend cap reached" alert: today's typed Ask questions spent as much as
     * {@code photocast.ask.daily-spend-cap-usd}, so typed questions are off for everyone until UK
     * midnight (Ready answers still work). The caller sends it at most once per UK day.
     *
     * <p>Same channel, recipients and best-effort rules as {@link #sendPipelineDegradedAlert}:
     * asynchronous, never throws, silent when alerts are disabled or no mail sender or admin address
     * exists.
     *
     * @param day              the UK civil day the cap was reached on
     * @param spentMicroDollars today's typed spend, in micro-dollars
     * @param capMicroDollars   the cap, in micro-dollars
     */
    @Async
    public void sendAskSpendCapAlert(LocalDate day, long spentMicroDollars, long capMicroDollars) {
        if (!enabled) {
            LOG.debug("notifications.admin-alerts.enabled=false — skipping ask-spend-cap admin alert ({})",
                    day);
            return;
        }
        Supplier<String> subject = () -> "PhotoCast: Ask spend cap reached on " + day;
        deliver(subject, () -> buildAskSpendCapBody(day, spentMicroDollars, capMicroDollars),
                "ask-spend-cap", day);
    }

    /**
     * Sends a forecast-cycle watchdog alert: a scheduled forecast cycle did not start, or had not
     * finished close to the solar event it serves (solar-relative-refresh-plan B2). The caller
     * latches so each fire or run alerts once.
     *
     * <p>Same channel, recipients and best-effort rules as {@link #sendAskSpendCapAlert}:
     * asynchronous, never throws, silent when alerts are disabled or no mail sender or admin address
     * exists.
     *
     * @param jobKey  the scheduler job the alert is about
     * @param problem a short statement of the problem, used in the subject
     * @param detail  the full message: the trigger and event times (UK local) and what is missing
     */
    @Async
    public void sendForecastCycleWatchdogAlert(String jobKey, String problem, String detail) {
        if (!enabled) {
            LOG.debug("notifications.admin-alerts.enabled=false — skipping forecast-cycle watchdog "
                    + "admin alert ({}: {})", jobKey, problem);
            return;
        }
        Supplier<String> subject = () -> "PhotoCast: forecast cycle " + problem + " (" + jobKey + ")";
        deliver(subject, () -> detail + "\n\nThis is the forecast-cycle watchdog "
                + "(forecast_cycle_watchdog). It only reads; nothing has been started, stopped or "
                + "retried.\n", "forecast-cycle-watchdog", jobKey);
    }

    /**
     * Sends the alert for a timetabled forecast cycle that gave up waiting for the submission guard and so did
     * not submit. Same channel, recipients and best-effort rules as {@link #sendPipelineDegradedAlert}.
     *
     * @param jobKey the scheduler job the alert is about
     * @param detail the full message
     */
    @Async
    public void sendCycleNotSubmittedAlert(String jobKey, String detail) {
        if (!enabled) {
            LOG.debug("notifications.admin-alerts.enabled=false — skipping cycle-not-submitted admin alert ({})",
                    jobKey);
            return;
        }
        Supplier<String> subject = () -> "PhotoCast: forecast cycle did not submit (" + jobKey + ")";
        deliver(subject, () -> detail + "\n", "cycle-not-submitted", jobKey);
    }

    /**
     * Sends the "tide source changed" alert: one message per tide refresh listing every location whose
     * WorldTides fetch showed stored tide times or heights moving (more than 5 minutes or 0.05 m), or
     * whose atlas, station or response point changed (tide-source-integrity-plan P2). The caller
     * collects the locations across the whole refresh and calls this once, and only for locations that
     * are newly changed, so a persisting difference is not repeated.
     *
     * <p>Same channel, recipients and best-effort rules as {@link #sendPipelineDegradedAlert}:
     * asynchronous, never throws, silent when alerts are disabled or no mail sender or admin address
     * exists.
     *
     * @param changes every location that showed a change this refresh, in refresh order
     */
    @Async
    public void sendTideSourceChangeAlert(List<TideSourceChange> changes) {
        if (!enabled) {
            LOG.debug("notifications.admin-alerts.enabled=false — skipping tide-source-change admin alert "
                    + "({} location(s))", changes.size());
            return;
        }
        String noun = changes.size() == 1 ? "location" : "locations";
        Supplier<String> subject = () -> "PhotoCast: WorldTides tide data changed for " + changes.size() + " "
                + noun;
        deliver(subject, () -> buildTideSourceChangeBody(changes), "tide-source-change", changes.size());
    }

    /**
     * Whether admin alerts are switched on ({@code notifications.admin-alerts.enabled}).
     *
     * @return true when the send methods send
     */
    public boolean isEnabled() {
        return enabled;
    }

    /**
     * Sends the "WorldTides is refusing our requests" alert. The caller sends it at most once per UK day.
     *
     * <p>Same channel, recipients and best-effort rules as {@link #sendPipelineDegradedAlert}.
     *
     * @param status   the status WorldTides refused with: 401, 402 or 403
     * @param backfill true when the run that stopped was the backfill, false for the tide refresh
     */
    @Async
    public void sendWorldTidesRefusedAlert(int status, boolean backfill) {
        if (!enabled) {
            LOG.debug("notifications.admin-alerts.enabled=false — skipping worldtides-refused admin alert (HTTP {})",
                    status);
            return;
        }
        Supplier<String> subject = () -> "PhotoCast: WorldTides is refusing our requests (HTTP " + status + ")";
        deliver(subject, () -> buildWorldTidesRefusedBody(status, backfill), "worldtides-refused", status);
    }

    private static String buildWorldTidesRefusedBody(int status, boolean backfill) {
        String happened = backfill
                ? "The tide history backfill stopped: WorldTides is refusing our requests (HTTP " + status + "). "
                : "The tide refresh stopped: WorldTides is refusing our requests (HTTP " + status + "). ";
        String means = backfill
                ? "past tide times are missing for the places it had not finished, and while the refusals last no "
                        + "new tide times are stored either, so tide times for places will run out as the stored "
                        + "days pass."
                : "no new tide times are being stored, so tide times for places will run out as the stored days "
                        + "pass.";
        String button = backfill
                ? "choose Tide history and press Start tide history. It asks only for what is still missing."
                : "choose Tide data and press Start tide data.";
        return happened + "The usual causes are used-up credits or a key that is no longer accepted; the answer "
                + "does not say which.\n\n"
                + "What it means: " + means + " Nothing else is affected.\n\n"
                + "What to do: check the credits and the key at WorldTides. Then in Operations, open Runs, press "
                + "Start a run, " + button + "\n\n"
                + "You will get at most one email a day while this goes on.\n";
    }

    private static String buildTideSourceChangeBody(List<TideSourceChange> changes) {
        StringBuilder body = new StringBuilder();
        body.append("The weekly WorldTides fetch changed tide data it had already stored, or the source behind "
                + "it, for ").append(changes.size())
                .append(changes.size() == 1 ? " location" : " locations").append(":\n\n");
        for (TideSourceChange change : changes) {
            body.append("- ").append(change.locationName()).append('\n');
            if (change.sourceChange() != null) {
                body.append("    source: ").append(change.sourceChange()).append('\n');
            }
            for (String example : change.timingExamples()) {
                body.append("    ").append(example).append('\n');
            }
        }
        body.append("\nThe new values are already stored. WorldTides' model can move a location's tide times "
                + "when its tidal atlas or station changes. If the new times are wrong, the fix is a tide "
                + "point: set a tide point on the location (an admin action) at a nearby spot whose "
                + "times are right, which re-seeds its tide data on the next refresh.\n");
        return body.toString();
    }

    /**
     * Sends a meteor-calendar alert from the weekly IMO calendar refresh: IMO revised a stored peak, a calendar
     * could not be parsed or fetched, or next year's calendar is overdue. The refresh decides when to send (from
     * its own log) and writes the copy.
     *
     * <p>Same channel, recipients and best-effort rules as {@link #sendTideSourceChangeAlert}: asynchronous, never
     * throws, silent when alerts are disabled or no mail sender or admin address exists.
     *
     * @param subject the email subject
     * @param body    the plain-text body
     */
    @Async
    public void sendMeteorCalendarAlert(String subject, String body) {
        if (!enabled) {
            LOG.debug("notifications.admin-alerts.enabled=false — skipping meteor-calendar admin alert ({})",
                    subject);
            return;
        }
        deliver(() -> subject, () -> body, "meteor-calendar", subject);
    }

    /**
     * Sends a tide-gauge drift alert: a gauge's median timing error moved more than the threshold
     * from its trailing median (tide-source-integrity-plan P4). Sent once, when the gauge becomes
     * newly flagged.
     *
     * <p>Same channel, recipients and best-effort rules as {@link #sendAskSpendCapAlert}.
     *
     * @param locationName the location the gauge stands for
     * @param detail       the full message, which carries the Open Government Licence attribution
     */
    @Async
    public void sendTideGaugeDriftAlert(String locationName, String detail) {
        if (!enabled) {
            LOG.debug("notifications.admin-alerts.enabled=false — skipping tide-gauge drift admin alert ({})",
                    locationName);
            return;
        }
        Supplier<String> subject = () -> "PhotoCast: tide predictions drifting at " + locationName;
        deliver(subject, () -> detail, "tide-gauge-drift", locationName);
    }

    private static String buildAskSpendCapBody(LocalDate day, long spent, long cap) {
        return "Typed Ask PhotoCast questions have spent $" + dollars(spent) + " on " + day
                + ", reaching the daily cap of $" + dollars(cap) + " (photocast.ask.daily-spend-cap-usd).\n\n"
                + "Typed questions are switched off for every reader until UK midnight. Ready answers "
                + "(precomputed, free to ask) are unaffected.\n";
    }

    private static String dollars(long microDollars) {
        return String.format(java.util.Locale.ROOT, "%.2f", microDollars / 1_000_000.0);
    }

    /**
     * One place disabled by the auto-disable rule, as named in the alert.
     *
     * @param name   the location name
     * @param reason the stored, fixed-shape disabled reason
     */
    public record DisabledLocation(String name, String reason) {
    }

    /**
     * Mails {@code subject} and the lazily built body to every enabled ADMIN with an address.
     *
     * <p>The WHOLE body is guarded, not just the per-recipient send loop: a failure in the
     * recipient query or in building the body must be exactly as best-effort as a failure sending
     * to one recipient — every public method here promises it never throws into the caller.
     */
    private void deliver(Supplier<String> subjectSupplier, Supplier<String> bodySupplier,
            String what, Object reference) {
        try {
            if (mailSender == null) {
                LOG.debug("Mail sender not configured — skipping {} admin alert ({})",
                        what, reference);
                return;
            }
            List<String> recipients = appUserRepository.findByRoleAndEnabledTrue(UserRole.ADMIN)
                    .stream()
                    .map(AppUserEntity::getEmail)
                    .filter(email -> email != null && !email.isBlank())
                    .toList();
            if (recipients.isEmpty()) {
                LOG.warn("{} alert ({}) raised, but no enabled ADMIN account has an "
                        + "email address — no alert sent", what, reference);
                return;
            }

            String subject = subjectSupplier.get();
            String body = bodySupplier.get();
            for (String recipient : recipients) {
                try {
                    sendPlainTextEmail(recipient, subject, body);
                    LOG.info("{} alert sent to {} for {}", what,
                            LogSanitizer.sanitize(recipient), reference);
                } catch (Exception ex) {
                    // Best-effort: one admin's mailbox rejecting the message must not stop the
                    // others from being told, and must never propagate into the caller.
                    LOG.warn("Failed to send {} alert to {} for {}: {}", what,
                            LogSanitizer.sanitize(recipient), reference,
                            LogSanitizer.sanitize(ex.getMessage()));
                }
            }
        } catch (Exception ex) {
            LOG.warn("{} admin alert failed for {}: {}", what, reference,
                    LogSanitizer.sanitize(ex.getMessage()), ex);
        }
    }

    private static String triggerText(Instant triggerTime) {
        return triggerTime != null ? TRIGGER_TIME_FORMAT.format(triggerTime) : "unknown";
    }

    private static String buildAutoDisabledBody(Long runId, CycleType cycleType,
            Instant triggerTime, List<DisabledLocation> disabled) {
        StringBuilder body = new StringBuilder();
        body.append("Pipeline run ").append(runId).append(" (").append(cycleType)
                .append(") auto-disabled ").append(disabled.size())
                .append(disabled.size() == 1 ? " location" : " locations").append(".\n\n")
                .append("Trigger time: ").append(triggerText(triggerTime)).append("\n\n");
        for (DisabledLocation location : disabled) {
            body.append("- ").append(location.name()).append(": ").append(location.reason())
                    .append('\n');
        }
        body.append("\nThese places no longer appear in any forecast. Re-enable each one from "
                + "Manage > Locations (Location Issues) once the cause is fixed.\n");
        return body.toString();
    }

    private static String buildCapBody(Long runId, CycleType cycleType, Instant triggerTime,
            List<String> names, int cap) {
        return "Pipeline run " + runId + " (" + cycleType + "): " + names.size()
                + " locations reached the consecutive-failure threshold in this one cycle, more "
                + "than the cap of " + cap + " disabled per cycle.\n\n"
                + "That points at something systemic rather than that many broken places, so NONE "
                + "was disabled.\n\n"
                + "Trigger time: " + triggerText(triggerTime) + "\n\n"
                + "Locations: " + String.join(", ", names) + "\n";
    }

    /**
     * The subject line's own clause is the short leading sentence of the failure summary — e.g.
     * {@code "3 of 3 forecast batch submissions failed"} out of {@code
     * BatchSubmissionSummary#detail()}'s full {@code "3 of 3 forecast batch submissions failed
     * (510 requests not submitted — near-term inland, ...)"}. The parenthetical (request count,
     * bucket names) is detail for the body, not the subject line; splitting on the first
     * {@code " ("} is safe because {@code detail()} never puts one inside its own leading clause.
     * Falls back to the whole string if the shape ever changes, rather than silently truncating
     * something else.
     */
    private static String subjectClause(String failureSummary) {
        int parenIndex = failureSummary.indexOf(" (");
        return parenIndex > 0 ? failureSummary.substring(0, parenIndex) : failureSummary;
    }

    private static String buildBody(Long runId, CycleType cycleType, Instant triggerTime,
            String failureSummary) {
        return "Pipeline run " + runId + " (" + cycleType + ") degraded.\n\n"
                + "Trigger time: " + triggerText(triggerTime) + "\n\n"
                + failureSummary + "\n\n"
                + "The app is still serving ratings from the previous successful run.\n";
    }

    private void sendPlainTextEmail(String to, String subject, String body)
            throws MessagingException {
        // Jakarta Mail's ServiceLoader.load() fails on async/ForkJoinPool threads inside
        // Spring Boot fat JARs — set the app classloader so it can find StreamProvider. Same
        // workaround UserEmailService applies for the identical reason.
        ClassLoader original = Thread.currentThread().getContextClassLoader();
        Thread.currentThread().setContextClassLoader(getClass().getClassLoader());
        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, "UTF-8");
            helper.setFrom(FROM_ADDRESS);
            helper.setTo(to);
            helper.setSubject(subject);
            helper.setText(body, false);
            mailSender.send(message);
        } finally {
            Thread.currentThread().setContextClassLoader(original);
        }
    }
}
