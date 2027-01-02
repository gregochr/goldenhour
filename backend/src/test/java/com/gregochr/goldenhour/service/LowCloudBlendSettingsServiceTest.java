package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LowCloudBlendChangeEntity;
import com.gregochr.goldenhour.entity.LowCloudBlendScope;
import com.gregochr.goldenhour.entity.LowCloudBlendSetting;
import com.gregochr.goldenhour.model.LowCloudBlendSettings;
import com.gregochr.goldenhour.repository.LowCloudBlendChangeRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The snapshot behind {@link LowCloudBlendSettingsService#current()}: what is kept, what is dropped and what a
 * failed read answers. The queries themselves are run against H2 in {@code LowCloudBlendSettingsStoreTest}.
 */
@ExtendWith(MockitoExtension.class)
class LowCloudBlendSettingsServiceTest {

    private static final Instant NOW = Instant.parse("2027-01-04T09:12:00Z");

    @Mock
    private LowCloudBlendChangeRepository repository;
    @Mock
    private PlatformTransactionManager transactionManager;

    private LowCloudBlendSettingsService service;

    @BeforeEach
    void setUp() {
        service = new LowCloudBlendSettingsService(repository, Clock.fixed(NOW, ZoneOffset.UTC),
                transactionManager);
    }

    @AfterEach
    void endSynchronization() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    private void transactions() {
        when(transactionManager.getTransaction(argThat((TransactionDefinition d) -> d != null)))
                .thenAnswer(invocation -> new SimpleTransactionStatus());
    }

    private static Optional<LowCloudBlendChangeEntity> row(LowCloudBlendSetting setting) {
        LowCloudBlendChangeEntity row = new LowCloudBlendChangeEntity();
        row.setSetting(setting);
        return Optional.of(row);
    }

    private void stored(LowCloudBlendSetting near, LowCloudBlendSetting further) {
        when(repository.findFirstByScopeOrderByIdDesc(LowCloudBlendScope.NEAR)).thenReturn(row(near));
        when(repository.findFirstByScopeOrderByIdDesc(LowCloudBlendScope.FURTHER)).thenReturn(row(further));
    }

    @Test
    @DisplayName("the settings are read once and kept")
    void keptAfterFirstRead() {
        transactions();
        stored(LowCloudBlendSetting.RESCUE, LowCloudBlendSetting.TWO_DAYS);

        LowCloudBlendSettings first = service.current();

        assertThat(first).isEqualTo(new LowCloudBlendSettings(LowCloudBlendSetting.RESCUE,
                LowCloudBlendSetting.TWO_DAYS));
        assertThat(service.current()).isSameAs(first);
        verify(repository, times(1)).findFirstByScopeOrderByIdDesc(LowCloudBlendScope.NEAR);
    }

    @Test
    @DisplayName("a read runs in a read-only transaction of its own, so a failure cannot spoil the caller's")
    void readsInItsOwnTransaction() {
        transactions();

        service.current();

        ArgumentCaptor<TransactionDefinition> definition = ArgumentCaptor.forClass(TransactionDefinition.class);
        verify(transactionManager).getTransaction(definition.capture());
        assertThat(definition.getValue().getPropagationBehavior())
                .isEqualTo(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        assertThat(definition.getValue().isReadOnly()).isTrue();
    }

    @Test
    @DisplayName("a failed read with none good answers off, is not kept, and the next call reads again")
    void failedReadIsOffAndNotKept() {
        transactions();
        when(repository.findFirstByScopeOrderByIdDesc(LowCloudBlendScope.NEAR))
                .thenThrow(new DataAccessResourceFailureException("down"))
                .thenReturn(row(LowCloudBlendSetting.RECORD));
        when(repository.findFirstByScopeOrderByIdDesc(LowCloudBlendScope.FURTHER)).thenReturn(Optional.empty());

        assertThat(service.current()).isEqualTo(LowCloudBlendSettings.ALL_OFF);
        assertThat(service.current()).isEqualTo(new LowCloudBlendSettings(LowCloudBlendSetting.RECORD,
                LowCloudBlendSetting.OFF));
    }

    private static LowCloudBlendSettings settings(LowCloudBlendSetting near, LowCloudBlendSetting further) {
        return new LowCloudBlendSettings(near, further);
    }

    private void readsFail() {
        when(repository.findFirstByScopeOrderByIdDesc(LowCloudBlendScope.NEAR))
                .thenThrow(new DataAccessResourceFailureException("down"));
    }

    /** Saves inside a transaction the test ends by hand. */
    private void saveAndEnd(LowCloudBlendScope scope, LowCloudBlendSetting setting, int status) {
        TransactionSynchronizationManager.initSynchronization();
        service.save(scope, setting, "admin");
        TransactionSynchronizationManager.getSynchronizations().forEach(s -> s.afterCompletion(status));
        TransactionSynchronizationManager.clearSynchronization();
    }

    @Test
    @DisplayName("a failed read after a good one answers the good one, and the next call reads again")
    void failedReadAnswersTheLastGood() {
        transactions();
        stored(LowCloudBlendSetting.RESCUE, LowCloudBlendSetting.TWO_DAYS);
        service.current();
        saveAndEnd(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RECORD,
                TransactionSynchronization.STATUS_ROLLED_BACK);
        readsFail();

        assertThat(service.current())
                .as("a rolled-back save leaves the last good settings alone")
                .isEqualTo(settings(LowCloudBlendSetting.RESCUE, LowCloudBlendSetting.TWO_DAYS));
        assertThat(service.current()).isEqualTo(settings(LowCloudBlendSetting.RESCUE, LowCloudBlendSetting.TWO_DAYS));
        verify(repository, times(4)).findFirstByScopeOrderByIdDesc(LowCloudBlendScope.NEAR);
    }

    @Test
    @DisplayName("a failed read straight after switching something off does not bring the old setting back")
    void committedSaveUpdatesTheLastGood() {
        transactions();
        stored(LowCloudBlendSetting.RESCUE, LowCloudBlendSetting.TWO_DAYS);
        service.current();

        saveAndEnd(LowCloudBlendScope.NEAR, LowCloudBlendSetting.OFF, TransactionSynchronization.STATUS_COMMITTED);
        readsFail();
        assertThat(service.current()).isEqualTo(settings(LowCloudBlendSetting.OFF, LowCloudBlendSetting.TWO_DAYS));
    }

    @Test
    @DisplayName("a committed save of the further half leaves the near half as it was")
    void committedFurtherSaveKeepsNear() {
        transactions();
        stored(LowCloudBlendSetting.RESCUE, LowCloudBlendSetting.TWO_DAYS);
        service.current();

        saveAndEnd(LowCloudBlendScope.FURTHER, LowCloudBlendSetting.OFF,
                TransactionSynchronization.STATUS_COMMITTED);
        readsFail();

        assertThat(service.current()).isEqualTo(settings(LowCloudBlendSetting.RESCUE, LowCloudBlendSetting.OFF));
    }

    @Test
    @DisplayName("a committed save with nothing read yet is known good, the other half off")
    void committedSaveBeforeAnyRead() {
        transactions();

        saveAndEnd(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RECORD,
                TransactionSynchronization.STATUS_COMMITTED);
        readsFail();

        assertThat(service.current()).isEqualTo(settings(LowCloudBlendSetting.RECORD, LowCloudBlendSetting.OFF));
    }

    @Test
    @DisplayName("a read that a save overtook does not become the last good one")
    void overtakenReadIsNotLastGood() {
        transactions();
        when(repository.findFirstByScopeOrderByIdDesc(LowCloudBlendScope.NEAR)).thenReturn(Optional.empty());
        when(repository.findFirstByScopeOrderByIdDesc(LowCloudBlendScope.FURTHER)).thenAnswer(invocation -> {
            if (saves == 0) {
                saves++;
                service.save(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RESCUE, "admin");
            }
            return Optional.empty();
        });
        service.current();
        readsFail();

        assertThat(service.current().near()).isEqualTo(LowCloudBlendSetting.RESCUE);
    }

    @Test
    @DisplayName("the settings are read when the application is ready, and a failure there is swallowed")
    void warmedAtStartup() {
        transactions();
        stored(LowCloudBlendSetting.RECORD, LowCloudBlendSetting.OFF);
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.registerBean(LowCloudBlendSettingsService.class, () -> service);
            context.refresh();
            context.publishEvent(new ApplicationReadyEvent(new SpringApplication(), new String[0], context,
                    Duration.ZERO));
        }
        verify(repository).findFirstByScopeOrderByIdDesc(LowCloudBlendScope.NEAR);
        readsFail();
        assertThat(service.current().near()).isEqualTo(LowCloudBlendSetting.RECORD);

        LowCloudBlendSettingsService cold = new LowCloudBlendSettingsService(repository,
                Clock.fixed(NOW, ZoneOffset.UTC), transactionManager);
        assertThatCode(cold::warm).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("a transaction that cannot start answers off rather than throwing")
    void noTransactionIsOff() {
        when(transactionManager.getTransaction(argThat((TransactionDefinition d) -> d != null)))
                .thenThrow(new IllegalStateException("no connection"));

        assertThat(service.current()).isEqualTo(LowCloudBlendSettings.ALL_OFF);
    }

    @Test
    @DisplayName("a read that a save overtook is not kept")
    void overtakenReadIsNotKept() {
        transactions();
        when(repository.findFirstByScopeOrderByIdDesc(LowCloudBlendScope.NEAR))
                .thenReturn(Optional.empty())
                // While the slow read is still out, a save lands.
                .thenReturn(row(LowCloudBlendSetting.RECORD));
        when(repository.findFirstByScopeOrderByIdDesc(LowCloudBlendScope.FURTHER)).thenAnswer(invocation -> {
            if (saves == 0) {
                saves++;
                service.save(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RESCUE, "admin");
            }
            return Optional.empty();
        });

        assertThat(service.current()).isEqualTo(LowCloudBlendSettings.ALL_OFF);
        assertThat(service.current().near()).isEqualTo(LowCloudBlendSetting.RECORD);
    }

    private int saves;

    @Test
    @DisplayName("a save drops the snapshot, and drops it again when its transaction ends")
    void saveDropsTheSnapshot() {
        transactions();
        stored(LowCloudBlendSetting.OFF, LowCloudBlendSetting.OFF);
        service.current();
        TransactionSynchronizationManager.initSynchronization();

        service.save(LowCloudBlendScope.NEAR, LowCloudBlendSetting.RECORD, "admin");
        // A reader between the write and its commit keeps the old value.
        service.current();
        stored(LowCloudBlendSetting.RECORD, LowCloudBlendSetting.OFF);
        TransactionSynchronizationManager.getSynchronizations()
                .forEach(s -> s.afterCompletion(TransactionSynchronization.STATUS_COMMITTED));

        assertThat(service.current().near()).isEqualTo(LowCloudBlendSetting.RECORD);
    }

    @Test
    @DisplayName("a save writes the scope, setting, time and username")
    void saveWritesTheRow() {
        transactions();

        service.save(LowCloudBlendScope.FURTHER, LowCloudBlendSetting.TWO_DAYS, "greg");

        ArgumentCaptor<LowCloudBlendChangeEntity> row = ArgumentCaptor.forClass(LowCloudBlendChangeEntity.class);
        verify(repository).save(row.capture());
        assertThat(row.getValue().getScope()).isEqualTo(LowCloudBlendScope.FURTHER);
        assertThat(row.getValue().getSetting()).isEqualTo(LowCloudBlendSetting.TWO_DAYS);
        assertThat(row.getValue().getChangedAt()).isEqualTo(NOW);
        assertThat(row.getValue().getChangedBy()).isEqualTo("greg");
    }

    @Test
    @DisplayName("a setting of the other scope is refused before anything is read or written")
    void wrongScopeRefused() {
        assertThatThrownBy(() -> service.save(LowCloudBlendScope.NEAR, LowCloudBlendSetting.TWO_DAYS, "greg"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("TWO_DAYS is not a setting of NEAR");
        verify(repository, never()).save(argThat(r -> true));
    }
}
