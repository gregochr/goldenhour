package com.gregochr.goldenhour.config;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit test for {@link TermsConstants}: the version recorded on a new account is the date the public Terms page
 * shows. It reads {@code landing/terms.html}, so changing the date on either side alone fails here.
 */
class TermsConstantsTest {

    private static final Path TERMS_PAGE = Path.of("..", "landing", "terms.html");

    private static final Pattern LAST_UPDATED = Pattern.compile("Last updated:\\s*([^<]*?)\\s*<");

    @Test
    @DisplayName("the recorded terms version is the Terms page's \"Last updated:\" date")
    void currentVersionIsTheTermsPageDate() throws IOException {
        List<String> dates = LAST_UPDATED.matcher(Files.readString(TERMS_PAGE)).results()
                .map(match -> match.group(1))
                .toList();

        assertThat(dates)
                .as("\"Last updated:\" in landing/terms.html differs from CURRENT_TERMS_VERSION: change "
                        + "backend/src/main/java/com/gregochr/goldenhour/config/TermsConstants.java to match the page")
                .containsExactly(TermsConstants.CURRENT_TERMS_VERSION);
    }
}
