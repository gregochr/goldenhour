package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.SolarCloudTrend;
import com.gregochr.goldenhour.model.UpwindCloudSample;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Rewrites the sun-side low cloud of a stored sky user message with the blend's figures
 * ({@code docs/engineering/low-cloud-blend-all-days-plan.md} §6 and §10), the way
 * {@code LowCloudBlendStep.swap} changes the data before the message is built. No label or rule is
 * re-implemented here: the sun-side section is read back into the model records and rendered again by
 * the production {@link PromptBuilder}, so every label follows the new figures.
 */
public final class StarCheckRewrite {

    private static final Pattern SOLAR = Pattern.compile(
            "Solar horizon \\(toward sun\\): Low (\\d+)%, Mid (\\d+)%, High (\\d+)%.*");
    private static final Pattern ANTISOLAR = Pattern.compile(
            "Antisolar horizon \\(away from sun\\): Low (\\d+)%, Mid (\\d+)%, High (\\d+)%.*");
    private static final Pattern FAR = Pattern.compile("Beyond horizon \\(\\d+km, solar azimuth\\): Low (\\d+)%.*");
    private static final Pattern SLOT = Pattern.compile(
            " (T-(\\d)h|event)=(?:low(\\d+)%/mid(\\d+|null)%/high(\\d+|null)%|(\\d+)%)");
    private static final Pattern UPWIND = Pattern.compile(
            "Upwind sample \\((\\d+)km along (\\d+)\u00b0 \\w+\\): current=(\\d+)%, at-event=(\\d+)%");
    private static final String START = "\nDIRECTIONAL CLOUD (";

    private StarCheckRewrite() {
    }

    /**
     * The blend's figures of one slot.
     *
     * @param cone        the cone, also the trend's event hour
     * @param far         the far point
     * @param trendT3     the cone three hours before, or {@code null}
     * @param trendT2     the cone two hours before, or {@code null}
     * @param trendT1     the cone one hour before, or {@code null}
     * @param upwindNow   the upwind point now, or {@code null}
     * @param upwindEvent the upwind point at the event, or {@code null}
     */
    public record Blend(int cone, int far, Integer trendT3, Integer trendT2, Integer trendT1,
            Integer upwindNow, Integer upwindEvent) {
    }

    /**
     * What the message says about the sun side, and where in it that is.
     *
     * @param start       index of the newline before the block
     * @param end         index just after its last line
     * @param directional the directional cloud figures
     * @param approach    the cloud approach figures, or {@code null} when there is no block
     */
    public record Section(int start, int end, DirectionalCloudData directional, CloudApproachData approach) {
    }

    /**
     * Reads the sun-side section of a stored message.
     *
     * @param message the stored user message
     * @return the section
     * @throws IllegalArgumentException when the message has none or a line in it cannot be read
     */
    public static Section parse(String message) {
        int start = message.indexOf(START);
        if (start < 0) {
            throw new IllegalArgumentException("no DIRECTIONAL CLOUD block");
        }
        int end = start;
        List<String> lines = new ArrayList<>();
        while (end < message.length()) {
            int next = message.indexOf('\n', end + 1);
            next = next < 0 ? message.length() : next;
            String line = message.substring(end + 1, next);
            if (!isSectionLine(line, lines.isEmpty())) {
                break;
            }
            lines.add(line);
            end = next;
        }
        Matcher solar = null;
        Matcher antisolar = null;
        Integer far = null;
        boolean approach = false;
        SolarCloudTrend trend = null;
        UpwindCloudSample upwind = null;
        for (String line : lines) {
            if (line.startsWith("Solar horizon (toward sun)")) {
                solar = match(SOLAR, line);
            } else if (line.startsWith("Antisolar horizon")) {
                antisolar = match(ANTISOLAR, line);
            } else if (line.startsWith("Beyond horizon")) {
                far = Integer.parseInt(match(FAR, line).group(1));
            } else if (line.equals("CLOUD APPROACH RISK:")) {
                approach = true;
            } else if (line.startsWith("Solar horizon low cloud trend")
                    || line.startsWith("Solar horizon cloud trend")) {
                trend = trend(line);
            } else if (line.startsWith("Upwind sample")) {
                Matcher m = match(UPWIND, line);
                upwind = new UpwindCloudSample(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)),
                        Integer.parseInt(m.group(3)), Integer.parseInt(m.group(4)));
            }
        }
        if (solar == null || antisolar == null) {
            throw new IllegalArgumentException("directional block without both horizon lines");
        }
        DirectionalCloudData directional = new DirectionalCloudData(num(solar, 1), num(solar, 2),
                num(solar, 3), num(antisolar, 1), num(antisolar, 2), num(antisolar, 3), far);
        return new Section(start, end, directional, approach ? new CloudApproachData(trend, upwind) : null);
    }

    /**
     * The message with its own sun-side figures rendered again: the gate that it was read correctly.
     *
     * @param message the stored user message
     * @return the rendered message
     */
    public static String rewriteWithOwn(String message) {
        Section s = parse(message);
        return splice(message, s, s.directional(), s.approach());
    }

    /**
     * The message as production would have built it had the blend replaced today's figures
     * ({@code LowCloudBlendStep.swap}): cone and far always; the trend and upwind sample only where
     * today's message has them, and no upwind line when the blend has no upwind figures.
     *
     * @param message the stored user message
     * @param blend   the blend's figures
     * @return the rewritten message
     */
    public static String rewrite(String message, Blend blend) {
        Section s = parse(message);
        DirectionalCloudData directional = s.directional().withSolarSideLowCloud(blend.cone(), blend.far());
        CloudApproachData approach = s.approach();
        if (approach != null) {
            SolarCloudTrend trend = approach.solarTrend() == null ? null : blended(approach.solarTrend(), blend);
            UpwindCloudSample sample = approach.upwindSample();
            UpwindCloudSample upwind = sample == null || blend.upwindNow() == null || blend.upwindEvent() == null
                    ? null : new UpwindCloudSample(sample.distanceKm(), sample.windFromBearing(),
                            blend.upwindNow(), blend.upwindEvent());
            approach = new CloudApproachData(trend, upwind);
        }
        return splice(message, s, directional, approach);
    }

    private static SolarCloudTrend blended(SolarCloudTrend today, Blend blend) {
        List<SolarCloudTrend.SolarCloudSlot> slots = new ArrayList<>();
        for (SolarCloudTrend.SolarCloudSlot slot : today.slots()) {
            Integer low = switch (slot.hoursBeforeEvent()) {
                case 0 -> Integer.valueOf(blend.cone());
                case 1 -> blend.trendT1();
                case 2 -> blend.trendT2();
                case 3 -> blend.trendT3();
                default -> null;
            };
            if (low == null) {
                throw new IllegalArgumentException("no blended trend figure for T-" + slot.hoursBeforeEvent() + "h");
            }
            slots.add(new SolarCloudTrend.SolarCloudSlot(slot.hoursBeforeEvent(), low,
                    slot.midCloudPercent(), slot.highCloudPercent()));
        }
        return new SolarCloudTrend(slots);
    }

    private static String splice(String message, Section s, DirectionalCloudData directional,
            CloudApproachData approach) {
        String built = new PromptBuilder().buildUserMessage(TestAtmosphericData.builder()
                .directionalCloud(directional).cloudApproach(approach).build());
        Section own = parse(built);
        return message.substring(0, s.start()) + built.substring(own.start(), own.end())
                + message.substring(s.end());
    }

    private static boolean isSectionLine(String line, boolean first) {
        if (first) {
            return line.startsWith("DIRECTIONAL CLOUD (");
        }
        return line.startsWith("Solar horizon (toward sun): ") || line.startsWith("Antisolar horizon (")
                || line.startsWith("Beyond horizon (") || line.equals("CLOUD APPROACH RISK:")
                || line.startsWith("Solar horizon low cloud trend (")
                || line.startsWith("Solar horizon cloud trend (") || line.startsWith("Upwind sample (")
                || line.startsWith("COMBINED APPROACH SIGNAL: ");
    }

    private static SolarCloudTrend trend(String line) {
        List<SolarCloudTrend.SolarCloudSlot> slots = new ArrayList<>();
        Matcher m = SLOT.matcher(line.substring(line.indexOf(':') + 1));
        while (m.find()) {
            int hours = m.group(2) == null ? 0 : Integer.parseInt(m.group(2));
            slots.add(m.group(6) != null
                    ? new SolarCloudTrend.SolarCloudSlot(hours, Integer.parseInt(m.group(6)))
                    : new SolarCloudTrend.SolarCloudSlot(hours, Integer.parseInt(m.group(3)),
                            nullable(m.group(4)), nullable(m.group(5))));
        }
        if (slots.isEmpty()) {
            throw new IllegalArgumentException("unreadable trend line: " + line);
        }
        return new SolarCloudTrend(slots);
    }

    private static Integer nullable(String value) {
        return "null".equals(value) ? null : Integer.valueOf(value);
    }

    private static Matcher match(Pattern pattern, String line) {
        Matcher m = pattern.matcher(line);
        if (!m.matches()) {
            throw new IllegalArgumentException("unreadable line: " + line);
        }
        return m;
    }

    private static int num(Matcher m, int group) {
        return Integer.parseInt(m.group(group));
    }
}
