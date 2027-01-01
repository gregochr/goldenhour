package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LowCloudBlendChangeEntity;
import com.gregochr.goldenhour.entity.LowCloudBlendScope;
import com.gregochr.goldenhour.entity.LowCloudBlendSetting;
import com.gregochr.goldenhour.model.LowCloudBlendResponse;
import com.gregochr.goldenhour.model.LowCloudBlendSettings;
import com.gregochr.goldenhour.repository.LowCloudBlendChangeRepository;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

/**
 * The two low-cloud blend settings (low-cloud-blend-switches-plan.md), kept as the append-only
 * {@code low_cloud_blend_change} rows and read through an in-memory snapshot, which a write drops (again when
 * its transaction ends). The app is single-instance, so that is enough. The last settings known good are kept
 * apart from the snapshot, for a read that fails while there is none.
 *
 * <p>Every consumer holds this service and calls {@link #current()} at the moment of use, so a save takes
 * effect without a restart. It depends on no batch class: a batch class depends on it.
 */
@Service
public class LowCloudBlendSettingsService {

    private static final Logger LOG = LoggerFactory.getLogger(LowCloudBlendSettingsService.class);

    private static final List<LowCloudBlendSetting> RATING_CHANGING = Arrays.stream(LowCloudBlendSetting.values())
            .filter(LowCloudBlendSetting::changesRatings)
            .toList();

    private final LowCloudBlendChangeRepository repository;
    private final Clock clock;
    private final TransactionTemplate readTransaction;
    private final TransactionTemplate writeTransaction;

    /** Each drop puts a new holder here, so a read that a write overtook is not kept. */
    private final AtomicReference<Cached> snapshot = new AtomicReference<>(new Cached(null, null));

    /**
     * Constructs the service.
     *
     * @param repository         the changes
     * @param clock              supplies the save time
     * @param transactionManager runs a read in its own transaction, so that a failed one does not spoil the
     *                           caller's
     */
    public LowCloudBlendSettingsService(LowCloudBlendChangeRepository repository, Clock clock,
            PlatformTransactionManager transactionManager) {
        this.repository = repository;
        this.clock = clock;
        this.readTransaction = new TransactionTemplate(transactionManager);
        this.readTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.readTransaction.setReadOnly(true);
        this.writeTransaction = new TransactionTemplate(transactionManager);
    }

    /** Reads the settings once at startup, so that there are good ones to fall back on. */
    @EventListener(ApplicationReadyEvent.class)
    public void warm() {
        current();
    }

    /**
     * The settings in force now. Never throws: a failed read is logged and is not kept, so the next call reads
     * again. It answers the last settings known good, and both off only if there have never been any.
     *
     * @return the settings
     */
    public LowCloudBlendSettings current() {
        Cached before = snapshot.get();
        if (before.settings() != null) {
            return before.settings();
        }
        try {
            LowCloudBlendSettings loaded = readTransaction.execute(status -> new LowCloudBlendSettings(
                    inForce(latest(LowCloudBlendScope.NEAR)), inForce(latest(LowCloudBlendScope.FURTHER))));
            snapshot.compareAndSet(before, new Cached(loaded, loaded));
            return loaded;
        } catch (RuntimeException e) {
            // Read again here: a save may have committed since this call began.
            LowCloudBlendSettings lastGood = snapshot.get().lastGood();
            LowCloudBlendSettings answer = lastGood != null ? lastGood : LowCloudBlendSettings.ALL_OFF;
            LOG.warn("Low-cloud blend settings could not be read, using {}: {}", answer, e.getMessage());
            return answer;
        }
    }

    /**
     * The settings with their last changes, as the admin screen shows them, read from the database.
     *
     * @return each scope's setting and last change, and the first time ratings were changed
     */
    public LowCloudBlendResponse describe() {
        return readTransaction.execute(status -> new LowCloudBlendResponse(
                state(LowCloudBlendScope.NEAR), state(LowCloudBlendScope.FURTHER),
                repository.findFirstChangedAt(RATING_CHANGING).orElse(null)));
    }

    /**
     * Saves one scope's setting. Saving the setting already in force writes nothing.
     *
     * @param scope     the scope
     * @param setting   one of that scope's settings
     * @param changedBy the admin's username
     * @throws IllegalArgumentException if the setting is not one of the scope's
     */
    public void save(LowCloudBlendScope scope, LowCloudBlendSetting setting, String changedBy) {
        if (!scope.allows(setting)) {
            throw new IllegalArgumentException(setting + " is not a setting of " + scope);
        }
        writeTransaction.executeWithoutResult(status -> {
            if (inForce(latest(scope)) == setting) {
                return;
            }
            LowCloudBlendChangeEntity change = new LowCloudBlendChangeEntity();
            change.setScope(scope);
            change.setSetting(setting);
            change.setChangedAt(clock.instant());
            change.setChangedBy(changedBy);
            repository.save(change);
            invalidateSnapshot(scope, setting);
            LOG.info("Low-cloud blend {} set to {} by {}", scope, setting, LogSanitizer.sanitize(changedBy));
        });
    }

    private Optional<LowCloudBlendChangeEntity> latest(LowCloudBlendScope scope) {
        return repository.findFirstByScopeOrderByIdDesc(scope);
    }

    private static LowCloudBlendSetting inForce(Optional<LowCloudBlendChangeEntity> latest) {
        return latest.map(LowCloudBlendChangeEntity::getSetting).orElse(LowCloudBlendSetting.OFF);
    }

    private LowCloudBlendResponse.ScopeState state(LowCloudBlendScope scope) {
        Optional<LowCloudBlendChangeEntity> latest = latest(scope);
        return new LowCloudBlendResponse.ScopeState(inForce(latest),
                latest.map(LowCloudBlendChangeEntity::getChangedAt).orElse(null),
                latest.map(LowCloudBlendChangeEntity::getChangedBy).orElse(null));
    }

    /**
     * Drops the snapshot now, and again once the saving transaction ends, committed or rolled back: a reader
     * that kept a value between the two is corrected by the second drop. Only a commit changes the last good
     * settings.
     */
    private void invalidateSnapshot(LowCloudBlendScope scope, LowCloudBlendSetting setting) {
        drop();
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            remember(scope, setting);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status == STATUS_COMMITTED) {
                    remember(scope, setting);
                } else {
                    drop();
                }
            }
        });
    }

    private void drop() {
        snapshot.updateAndGet(cached -> new Cached(null, cached.lastGood()));
    }

    /** Drops the snapshot and puts a committed save into the last good settings; an unknown other scope is off. */
    private void remember(LowCloudBlendScope scope, LowCloudBlendSetting setting) {
        snapshot.updateAndGet(cached -> {
            LowCloudBlendSettings base = cached.lastGood() != null ? cached.lastGood() : LowCloudBlendSettings.ALL_OFF;
            return new Cached(null, scope == LowCloudBlendScope.NEAR
                    ? new LowCloudBlendSettings(setting, base.further())
                    : new LowCloudBlendSettings(base.near(), setting));
        });
    }

    /**
     * The snapshot's holder; {@code settings} is null until a read succeeds, {@code lastGood} until a read or a
     * save first does. Compared by identity.
     */
    private record Cached(LowCloudBlendSettings settings, LowCloudBlendSettings lastGood) {
    }
}
