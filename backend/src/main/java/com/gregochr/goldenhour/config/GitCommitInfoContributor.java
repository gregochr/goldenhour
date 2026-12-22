package com.gregochr.goldenhour.config;

import com.gregochr.goldenhour.service.GitInfoService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.actuate.info.Info;
import org.springframework.boot.actuate.info.InfoContributor;
import org.springframework.boot.info.GitProperties;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Publishes the running build's commit under {@code git.commit} on {@code /actuator/info} when Spring Boot's own
 * git contributor has no commit to report.
 *
 * <p>Boot's {@code GitInfoContributor} serves whatever the {@link GitProperties} bean holds. The production image
 * is built from a context with no {@code .git}, where the git-commit-id plugin still writes a
 * {@code git.properties}, holding only its comment line, so Spring creates an <em>empty</em> bean. The test is
 * therefore whether that bean carries a commit id, not whether it exists. When it does not,
 * {@link GitInfoService} supplies the commit from the {@code GIT_COMMIT_*} environment variables, so the
 * post-deploy smoke can confirm the new build is the one running. This contributor is unordered, so it runs after
 * Boot's and its {@code git} entry replaces the empty one.
 *
 * <p>The rule is a runtime check of the {@link GitProperties} provider, not {@code @ConditionalOnMissingBean}:
 * conditions on a component-scanned class are evaluated while scanning, before auto-configuration registers
 * {@code GitProperties}, so they would wrongly see the bean as missing. Only the full commit id and the commit
 * time are published; the message and branch stay out because the endpoint is public.
 */
@Component
public class GitCommitInfoContributor implements InfoContributor {

    private final GitInfoService gitInfoService;
    private final ObjectProvider<GitProperties> springGitProperties;

    /**
     * Constructs the contributor.
     *
     * @param gitInfoService      source of the commit (git.properties or the GIT_COMMIT_* environment)
     * @param springGitProperties Boot's own git properties, empty when {@code git.properties} names no commit
     */
    public GitCommitInfoContributor(GitInfoService gitInfoService,
                                    ObjectProvider<GitProperties> springGitProperties) {
        this.gitInfoService = gitInfoService;
        this.springGitProperties = springGitProperties;
    }

    @Override
    public void contribute(Info.Builder builder) {
        GitProperties spring = springGitProperties.getIfAvailable();
        if (spring != null && StringUtils.hasText(spring.getCommitId())) {
            return;
        }
        String id = gitInfoService.getCommitHash();
        if (id.isBlank()) {
            return;
        }
        Map<String, Object> commit = new LinkedHashMap<>();
        commit.put("id", id);
        LocalDateTime time = gitInfoService.getCommitDate();
        if (time != null) {
            commit.put("time", time.toInstant(ZoneOffset.UTC).toString());
        }
        builder.withDetail("git", Map.of("commit", commit));
    }
}
