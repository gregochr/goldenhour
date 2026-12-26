package com.gregochr.goldenhour.service;

import org.junit.jupiter.api.Nested;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.context.annotation.Import;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;


/**
 * The renewal allowance on a real JPA stack. One class, so the three sets of cases share one context and
 * one test fork. SQL is not echoed (the runs issue tens of thousands of statements). The statement
 * inspector does nothing unless {@link RenewalRaceCases} is holding a thread.
 */
@DataJpaTest(showSql = false, properties = {
    "spring.datasource.url=jdbc:h2:mem:renewal;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=20000",
    "spring.jpa.properties.hibernate.session_factory.statement_inspector="
            + "com.gregochr.goldenhour.service.RenewalRaceCases$Holding"})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Import({TokenIssuer.class, RenewalAllowance.class, CredentialChangeWriter.class, RefreshFamilyRevoker.class,
        RenewalTestSupport.Config.class})
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class RenewalAllowanceJpaTest {

    @Nested
    class ByState extends RenewalAllowanceStateCases {
    }

    @Nested
    class Races extends RenewalRaceCases {
    }

    @Nested
    class GeneratedRuns extends RenewalGeneratedRunCases {
    }
}
