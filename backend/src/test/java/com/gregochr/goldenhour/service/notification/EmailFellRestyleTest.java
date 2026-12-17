package com.gregochr.goldenhour.service.notification;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.thymeleaf.context.Context;
import org.thymeleaf.spring6.SpringTemplateEngine;
import org.thymeleaf.templateresolver.ClassLoaderTemplateResolver;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Guards the Fell look of every HTML email (restyle phase F7): rendered through Thymeleaf as the app does, no
 * pre-Fell font, casing or warm palette survives, and the Fell text pairs meet 4.5:1.
 */
class EmailFellRestyleTest {

    private static final List<String> OLD_HEX = List.of(
            "#181210", "#221A15", "#3A2C23", "#F2E7D3", "#ABA192", "#E8593F", "#4A3A2E");

    private static final String BG = "#0E141B";
    private static final String SURFACE = "#172029";
    private static final String INK = "#EDF2F7";
    private static final String INK_2 = "#A9B6C5";
    private static final String ON = "#EDF2F7";
    private static final String ON_INK = "#0E141B";
    private static final double MIN_CONTRAST = 4.5;

    private static SpringTemplateEngine engine;

    @BeforeAll
    static void buildEngine() {
        ClassLoaderTemplateResolver resolver = new ClassLoaderTemplateResolver();
        resolver.setPrefix("templates/");
        resolver.setSuffix(".html");
        resolver.setTemplateMode("HTML");
        resolver.setCharacterEncoding("UTF-8");
        engine = new SpringTemplateEngine();
        engine.setTemplateResolver(resolver);
    }

    private static String render(String template) {
        Context context = new Context();
        Map.ofEntries(
                Map.entry("username", "alice"), Map.entry("temporaryPassword", "Tmp-Pass-123"),
                Map.entry("verificationUrl", "https://app.photocast.online/verify#token=v1"),
                Map.entry("resetUrl", "https://app.photocast.online/reset#token=r1"),
                Map.entry("signInUrl", "https://app.photocast.online"),
                Map.entry("inviteUrl", "https://app.photocast.online/register#invite=w1"),
                Map.entry("holdDays", 7), Map.entry("finalReminder", false), Map.entry("daysLeft", 3),
                Map.entry("inactiveDays", 90), Map.entry("lapsesOn", "Friday 30 October"),
                Map.entry("deletesOn", "Friday 14 November"), Map.entry("expiresOn", "Friday 14 November"))
                .forEach(context::setVariable);
        return engine.process(template, context);
    }

    @ParameterizedTest(name = "{0} is Fell")
    @ValueSource(strings = {"fragments/email-brand", "verification-email", "verification-reminder-email",
            "welcome-email", "password-reset-email", "password-reset-link-email", "account-deleted-email",
            "dormancy-warning-email", "waitlist-invite-email"})
    @DisplayName("no pre-Fell font, uppercase label or warm hex survives in a rendered email")
    void rendersWithoutPreFellLook(String template) {
        String html = render(template);

        assertThat(html).doesNotContainIgnoringCase("Newsreader").doesNotContainIgnoringCase("Plex")
                .doesNotContainIgnoringCase("Kodachrome").doesNotContainIgnoringCase("text-transform:uppercase");
        for (String old : OLD_HEX) {
            assertThat(html).as("%s must not contain %s", template, old).doesNotContainIgnoringCase(old);
        }
        assertThat(html).contains("Figtree");
        assertThat(html).doesNotContain("Georgia").doesNotContain(",serif;").doesNotContain("'Times New Roman'");
    }

    @Test
    @DisplayName("the font link loads Figtree only")
    void fontLinkIsFigtreeOnly() {
        String html = render("verification-email");

        assertThat(html).contains("family=Figtree:wght@400;600;800")
                .doesNotContain("IBM+Plex").doesNotContain("Newsreader");
        assertThat(html.split("fonts.googleapis.com/css2\\?family=", -1)).as("one font family request").hasSize(2);
        assertThat(html).contains(
                "'Figtree',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif");
    }

    @Test
    @DisplayName("labels are sentence case and only the credential value is monospace")
    void labelsAndCredentials() {
        String html = render("welcome-email");

        assertThat(html).contains(">Temporary password<").doesNotContain("Temporary Password");
        assertThat(html).contains("ui-monospace,SFMono-Regular,Menlo,Consolas,'Courier New',monospace");
        assertThat(html.split("ui-monospace", -1)).as("one mono use: the password value").hasSize(2);
        assertThat(html).doesNotContain("monospace;letter-spacing:1.5px");
    }

    @Test
    @DisplayName("every text pair used meets 4.5:1")
    void textPairsMeetAa() {
        assertThat(contrast(INK, SURFACE)).as("ink on card").isGreaterThanOrEqualTo(MIN_CONTRAST);
        assertThat(contrast(INK_2, SURFACE)).as("ink-2 on card").isGreaterThanOrEqualTo(MIN_CONTRAST);
        assertThat(contrast(INK, BG)).as("ink on the credentials inset").isGreaterThanOrEqualTo(MIN_CONTRAST);
        assertThat(contrast(INK_2, BG)).as("ink-2 on the credentials inset").isGreaterThanOrEqualTo(MIN_CONTRAST);
        assertThat(contrast(ON_INK, ON)).as("button text on button").isGreaterThanOrEqualTo(MIN_CONTRAST);
        assertThat(contrast(INK, SURFACE)).as("link on card (underlined)").isGreaterThanOrEqualTo(MIN_CONTRAST);
    }

    @Test
    @DisplayName("the colours the contrast test checks are the ones the templates use")
    void contrastPairsMatchTemplates() {
        String html = render("verification-email");

        assertThat(html).contains("background-color:" + ON).contains("color:" + ON_INK)
                .contains("background-color:" + SURFACE).contains("color:" + INK_2).contains("color:" + INK);
        assertThat(render("account-deleted-email")).contains("color:" + INK + ";text-decoration:underline");
    }

    private static double contrast(String a, String b) {
        double la = luminance(a);
        double lb = luminance(b);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    }

    private static double luminance(String hex) {
        double[] c = new double[3];
        for (int i = 0; i < 3; i++) {
            double v = Integer.parseInt(hex.substring(1 + 2 * i, 3 + 2 * i), 16) / 255.0;
            c[i] = v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        }
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }
}
