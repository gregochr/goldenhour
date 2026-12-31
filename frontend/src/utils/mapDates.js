/**
 * The date questions this app asks, and the one place each is answered.
 *
 * <p>They are genuinely different questions, and conflating them is what this module exists to
 * stop:
 *
 * <ul>
 *   <li><b>What day is it?</b> — a calendar question, answered on the <b>UK</b> calendar.
 *       {@link ukDateStr}.</li>
 *   <li><b>What time is it today?</b> — the same calendar's clock, and it must be read from here
 *       rather than from {@code getUTCHours()} whenever it is paired with a date from
 *       {@link ukDateStr}. {@link ukHour}.</li>
 *   <li><b>Which night are we in?</b> — <em>not</em> a calendar question, and no timezone answers
 *       it. {@link resolveAuroraNight}.</li>
 *   <li><b>Is this night over?</b> — the same question asked of any night, and answered from the
 *       one above. {@link isNightOver}.</li>
 *   <li><b>Which date is the map showing?</b> — a question about the forecast domain, and one
 *       whose wrong answer is worse than none. {@link resolveMapDate}.</li>
 * </ul>
 */

/**
 * The one calendar this app has. Every forecast date on the wire is keyed to it.
 *
 * <p>Exported so that {@code conversions.js} — which formats the same calendar for <em>display</em>
 * rather than deriving dates from it — names the zone from here instead of repeating the literal.
 * The two modules answer different questions and neither belongs inside the other, but a second
 * spelling of the zone is a second thing to get wrong.
 */
import { appNow } from './rewind.js';

export const UK_ZONE = 'Europe/London';

/**
 * Built once. {@code en-CA} purely because its locale format is ISO {@code YYYY-MM-DD}; the
 * {@code timeZone} is what does the work.
 */
const UK_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', { timeZone: UK_ZONE });

/**
 * Built once. Two of these options are load-bearing rather than stylistic:
 *
 * <ul>
 *   <li>{@code hourCycle: 'h23'} rather than {@code hour12: false}, so midnight is {@code 00} and
 *       not {@code 24} — the two are not interchangeable, and only one of them is safe to compare
 *       with {@code >=}.</li>
 *   <li>{@code en-GB} because it renders ASCII digits. Read via {@link Intl.DateTimeFormat#formatToParts}
 *       rather than {@code format}, since a formatted string may carry a locale literal beside the
 *       number ({@code ja-JP} gives {@code "00時"}) and {@code Number()} turns that into
 *       {@code NaN} — which every {@code >=} test then reads as {@code false}, silently marking
 *       nothing past rather than failing.</li>
 * </ul>
 */
const UK_HOUR_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: UK_ZONE,
  hour: '2-digit',
  hourCycle: 'h23',
});

/** Milliseconds in a day. Only ever applied to UTC-noon anchors, which have no DST. */
const DAY_MS = 86400000;

/**
 * Anchors a {@code YYYY-MM-DD} string at 12:00 UTC.
 *
 * <p>Noon rather than midnight is <b>defensive, not load-bearing</b>. Every read-back here is
 * {@code getUTC*}, so no local field is ever consulted and midnight would give identical answers;
 * the margin exists so that a later edit reaching for {@code getFullYear()} instead cannot silently
 * shift a date by a day. Arithmetic between two of these anchors is exact whole days regardless.
 *
 * @param {string} dateStr - ISO date, YYYY-MM-DD
 * @param {number} [days]  - whole days to add; may be negative
 * @returns {number} epoch milliseconds at 12:00 UTC on the resulting date
 */
function utcNoon(dateStr, days = 0) {
  const [year, month, day] = dateStr.split('-').map(Number);
  return Date.UTC(year, month - 1, day + days, 12);
}

/** Formats a UTC-noon anchor back to {@code YYYY-MM-DD}. */
function fromUtcNoon(ms) {
  const d = new Date(ms);
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${d.getUTCFullYear()}-${month}-${day}`;
}

/**
 * Today, on the UK calendar, as {@code YYYY-MM-DD}.
 *
 * <p><b>{@code Europe/London}, not the browser's zone and not UTC.</b> This app's data is UK data:
 * every forecast date on the wire is keyed to the backend's {@code ForecastHorizon.today}, which is
 * the {@code Europe/London} civil date. So "what day is it" has one correct answer here, and it is
 * not a property of where the reader's device happens to be.
 *
 * <p>The map has now been wrong in both of the other two ways, which is why this is stated at
 * length:
 *
 * <ul>
 *   <li><b>UTC</b> (the original {@code toISOString().slice(0, 10)} in {@code App.jsx} and
 *       {@code DateStrip.jsx}) is right only in GMT. Under BST it is a day behind from 23:00–00:00
 *       UTC — the hour after UK midnight — so the strip labelled <em>yesterday's</em> chip "Today".
 *       Measured: at {@code 2026-08-13T23:30:00Z} it gives {@code 2026-08-13} where the UK is
 *       already on the 14th.</li>
 *   <li><b>The browser's zone</b> (what replaced it, and what {@code computeAutoSelection} and
 *       {@code getNextEventType} had always used) is right only while the device is in the UK. On
 *       {@code America/New_York} a UK evening reads as the previous day <em>all day</em>, not for
 *       an hour — an unbounded error where UTC's was capped at one hour. That is the UK-user-abroad
 *       case, and a device left on the wrong zone.</li>
 * </ul>
 *
 * <p>Naming the zone outright is the only form with no such caveat, and it is what this codebase
 * already does everywhere it formats a UK <em>time</em> ({@code conversions.js}).
 *
 * <p>⚠️ <b>The hybrid form must not come back.</b> {@code WindowFirstBriefingContext} resolves the
 * backend's "today"/"tomorrow" tokens and feeds the result to {@code setSelectedDate}; it used to
 * carry a private {@code londonDate(offset)} that stepped the <em>browser's</em> calendar
 * ({@code d.setDate(d.getDate() + offset)}) and only then formatted in London. Formatting in the
 * right zone is not enough — the day step has to happen on the same calendar as the format, or the
 * two disagree across a DST boundary. Measured with
 * {@code TZ=UTC}: at {@code 2026-10-24T23:30:00Z} it returned {@code 2026-10-25} for <em>both</em>
 * today and tomorrow, so nothing was labelled "Tomorrow" and "Best Bet — tomorrow's sunset" opened
 * the map on today; at {@code 2026-03-28T23:30:00Z} it skipped the 28th to the 30th. Under
 * {@code TZ=Europe/London} both came out right, which is why no test caught it for as long as the
 * suite was UK-pinned. It now calls {@link ukDateStr} / {@link ukDateStrOffset}, which step the UK
 * date itself.
 *
 * @param {Date} [now] - the instant to read; injectable so tests can pin it
 * @returns {string} the UK calendar date as YYYY-MM-DD
 */
export function ukDateStr(now = appNow()) {
  return UK_DATE_FORMAT.format(now);
}

/**
 * The hour of the day on the UK clock, {@code 0}–{@code 23}.
 *
 * <p>Exists because an hour is almost never asked on its own: it is paired with a date, in a test
 * of the form "has today's event already happened?" — and the two halves have to be read on the
 * same clock or the question is incoherent. Under BST the UTC hour and the UK hour name different
 * days for an hour every night, so {@code getUTCHours()} beside a {@link ukDateStr} date asks about
 * the wrong day exactly when it matters.
 *
 * <p>That is not hypothetical: the admin run dialog's slot list derived both from UTC, so between
 * 00:00 and 01:00 UK it offered <em>yesterday's</em> date, and an admin un-ticking a slot excluded
 * a day the backend was not going to run — the slot they meant to skip ran anyway, at full Claude
 * cost. Moving only the date would have swapped that for its mirror image: the new day's sunrise
 * marked "past" at 00:30, disabled, and therefore impossible to deselect.
 *
 * <p>⚠️ <b>A threshold compared against this is a wall-clock UK hour, not a UTC one.</b> Through
 * BST the same constant fires an hour earlier in real terms than it did against
 * {@code getUTCHours()}, so a threshold that was tuned against a solar event has to be re-checked
 * rather than carried across unchanged.
 *
 * @param {Date} [now] - the instant to read; injectable so tests can pin it
 * @returns {number} the hour on the UK clock, 0–23
 */
export function ukHour(now = appNow()) {
  const hour = UK_HOUR_FORMAT.formatToParts(now).find((part) => part.type === 'hour');
  return Number(hour.value);
}

/**
 * The UK date {@code days} days from {@code now}, as {@code YYYY-MM-DD}.
 *
 * <p>Steps the UK <em>date string</em> rather than the instant, so it cannot be dragged onto the
 * wrong day by the reader's zone, and cannot lose or gain a day across a DST boundary — the day
 * the clocks change is 23 or 25 hours long, so adding 24 h of milliseconds to an instant is not a
 * day.
 *
 * @param {number} days - offset in days; may be negative
 * @param {Date} [now]  - the instant to read; injectable so tests can pin it
 * @returns {string} the offset UK calendar date as YYYY-MM-DD
 */
export function ukDateStrOffset(days, now = appNow()) {
  return fromUtcNoon(utcNoon(ukDateStr(now), days));
}

/**
 * The first instant after {@code nowMs} whose UK civil date differs (bisection; the date is monotonic, so it holds on
 * the 23- and 25-hour days too).
 *
 * @param {number} nowMs epoch ms
 * @returns {number} epoch ms
 */
export function nextUkMidnightMs(nowMs) {
  const today = ukDateStr(new Date(nowMs));
  let lo = nowMs;
  let hi = nowMs + 26 * 60 * 60 * 1000;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (ukDateStr(new Date(mid)) === today) lo = mid; else hi = mid;
  }
  return hi;
}

/**
 * An ISO date shifted by {@code days} calendar days, as {@code YYYY-MM-DD} — pure string arithmetic
 * on the date itself (UTC noon, so no zone or DST boundary can move it), for a caller that already
 * holds the date and needs its neighbour (the Map tab's older-day fetch asks for "the day before the
 * oldest one it knows").
 *
 * @param {string} dateStr - ISO date, YYYY-MM-DD
 * @param {number} days    - offset in days; may be negative
 * @returns {string} the shifted calendar date as YYYY-MM-DD
 */
export function shiftDateStr(dateStr, days) {
  return fromUtcNoon(utcNoon(dateStr, days));
}

/**
 * Whole days from today (UK) to {@code dateStr} — negative for past dates.
 *
 * <p>Exists so that every "Today"/"Tomorrow" label in the app answers to the same calendar as the
 * date strip it sits beside. {@code formatDateLabel} used to derive this from browser-local
 * calendar fields, which is how a card could read "Tomorrow" over a date the strip was calling
 * "Today" (the same bug the now-deleted {@code HotTopicStrip}'s own day word once carried).
 *
 * @param {string} dateStr - ISO date, YYYY-MM-DD
 * @param {Date} [now]     - the instant "today" is read from; injectable for tests
 * @returns {number} whole days ahead (0 = today, 1 = tomorrow, -1 = yesterday)
 */
export function ukDayOffset(dateStr, now = appNow()) {
  return Math.round((utcNoon(dateStr) - utcNoon(ukDateStr(now))) / DAY_MS);
}

/**
 * The date naming the dark window we are in — the night aurora results are stored under.
 *
 * <p><b>This is not today's date, and no choice of timezone would make it so.</b> A night runs from
 * dusk on {@code D} to dawn on {@code D+1}, so between midnight and dawn you are standing inside
 * the window named <em>yesterday</em>. Run an aurora forecast at 02:00 and the backend correctly
 * calls that night "Tonight" and stores its results under {@code D−1}; a map that defaulted to the
 * calendar date opened on {@code D} and showed nothing.
 *
 * <p>So the answer comes from the backend, which owns the rule
 * ({@code AuroraForecastRunService.currentNightDate()}, an instant test against nautical dawn) and
 * carries it on {@code GET /api/aurora/status}. It is deliberately <em>not</em> re-derived here:
 * duplicating solar geometry in the browser is how the two halves drift apart, and this rule
 * already has one home.
 *
 * <p>Falls back to the UK calendar date when there is no status to read — a LITE user (the endpoint
 * is PRO/ADMIN-only, so status is null), a FIRST fetch that failed, or a backend deployed before the
 * field existed. A calendar date is the wrong answer for a night, but for the viewline and the
 * auto-jump it is the same wrong answer the map gave before the field existed, so there the degrade
 * is "no worse than before" rather than a guess. ⚠️ Not so for the Map tab's night list, which
 * {@link isNightOver} clips on this value — see that function for what LITE loses.
 *
 * <p>⚠️ <b>A status can outlive its night, so it carries its own end, and is believed only until
 * then.</b> A fetch that fails AFTER one succeeded leaves the status provider holding the last
 * status, and a status taken before dawn went on naming yesterday's night as the one in progress for
 * the rest of the day — yesterday being the one past date {@link isNightOver} believes it for (Codex,
 * #841). So the backend sends {@code currentNightEndsAt}, the instant its night stops being current,
 * taken from the same read of its clock as the date. From that instant this is the calendar answer,
 * which from dawn to the next UK midnight is the backend's own. The provider re-renders the tree once
 * the end has passed (within a minute of waking, if the device slept through it), because while the
 * polls fail the status never changes and the memoised map would not ask this again.
 *
 * <p>A payload with no end, from a backend deployed before the field, is believed as before and
 * still bounded to yesterday by {@link isNightOver}; an end that does not parse is not believed. The
 * comparison is against this device's clock, so a clock running fast ends the night early, and one
 * running slow ends it late, by as much as it is off.
 *
 * @param {object|null} auroraStatus - the shared aurora status payload, or null
 * @param {Date} [now]               - the instant to judge by, and behind the fallback; injectable
 *   for tests
 * @returns {string} the current night's date as YYYY-MM-DD
 */
export function resolveAuroraNight(auroraStatus, now = appNow()) {
  const night = auroraStatus?.currentNightDate;
  return night && isStillCurrent(auroraStatus.currentNightEndsAt, now) ? night : ukDateStr(now);
}

/**
 * The night in progress when the served nights can answer too (night-nav-plan.md "Client model (B0)"). The served
 * nights know it for every role, so a LITE reader keeps the running night past midnight until dawn, which the aurora
 * status (PRO and ADMIN only) never told them. Once the served end has passed, or before the nights answer, this is
 * {@link resolveAuroraNight} on the status.
 *
 * @param {?{currentNightDate: ?string, currentNightEndsAt: ?string}} served the first served night and its end
 * @param {?object} auroraStatus
 * @param {Date} [now]
 * @returns {string}
 */
export function resolveRunningNight(served, auroraStatus, now = appNow()) {
  const night = served?.currentNightDate;
  if (night && served.currentNightEndsAt && isStillCurrent(served.currentNightEndsAt, now)) return night;
  return resolveAuroraNight(auroraStatus, now);
}

/**
 * Whether a status's night is still the current one at {@code now}: before its end, or with no end to
 * judge by. {@code Date.parse} answers NaN for an end it cannot read, which compares false.
 *
 * @param {?string} endsAt the status's {@code currentNightEndsAt}, an ISO instant
 * @param {Date} now
 * @returns {boolean}
 */
export function isStillCurrent(endsAt, now) {
  return endsAt == null || now.getTime() < Date.parse(endsAt);
}

/**
 * Whether the night named {@code date} is over — its dark window, dusk on {@code date} to dawn the
 * morning after, is behind us.
 *
 * <p><b>One answer, read on both sides of the Map tab's date handoff.</b> {@link resolveMapDate} asks
 * it of a date the reader chose AS a night. {@code mapEvents} asks it of every stored night before
 * offering a row for it, and again — through {@code isForwardableRow} — of a picked night row before
 * handing its date to {@code App}. So the pane hands over exactly the nights {@code App} will take
 * and keeps every other row local, which is what stops #803's "row that goes nowhere". That defect
 * was the pane's forwarding test lacking the parent's then-new today-forward clause, at a time when
 * the list clipped no night at all, so the guard is the forwarding rule and not the list.
 *
 * <p>Every date from today on names a night still ahead or under way, and anything before yesterday
 * names one that has ended. Yesterday is the one date the calendar cannot settle: between UK
 * midnight and dawn its night is still running, and {@code nightDate} — the backend's night in
 * progress, via {@link resolveAuroraNight} — is what says so. ⚠️ <b>It is believed only when it is
 * yesterday.</b> The backend names today or yesterday and nothing else, but the status provider keeps
 * the last status when a later fetch fails, so a stale value can name an older night — which,
 * believed, came back to the head of the Map tab's list. {@link resolveAuroraNight} now drops a status
 * once its own night has ended, which covers the stale yesterday too; this bound still holds for a
 * payload that carries no end.
 *
 * <p>⚠️ <b>With no {@code nightDate} this is the calendar answer, and for the night list that is a
 * real loss, not a neutral degrade.</b> LITE gets no aurora status, so yesterday's night counts as
 * over from UK midnight rather than dawn: a LITE reader can no longer reach the astro night still
 * running over them, which the unclipped list used to offer. The owner accepted that on 2026-09-14
 * (map-tab-v2-plan.md §5 D-14); the exit is a night-in-progress signal LITE can read (§6 O-21).
 *
 * @param {string} date the night, named by the date its dusk falls on (YYYY-MM-DD)
 * @param {object} args
 * @param {string} args.todayStr the UK civil today ({@link ukDateStr})
 * @param {?string} [args.nightDate] the night in progress ({@link resolveAuroraNight}), if known
 * @returns {boolean}
 */
export function isNightOver(date, { todayStr, nightDate = null }) {
  if (!(date < todayStr)) return false;
  return date !== nightDate || date !== fromUtcNoon(utcNoon(todayStr, -1));
}

/**
 * Which date the map shows — the reader's own choice, else the auto-selection, else the first
 * forecast date at or after today.
 *
 * <p>⚠️ <b>Never a date in the PAST, on ANY of the three branches.</b> The rule used to live on the
 * last branch alone, as an inline {@code ?? allDates[allDates.length - 1]}, and being last is what
 * made it nearly unreachable. `GET /api/forecast` serves {@code today-2} onward, so a past date
 * passes the {@code allDates.includes(...)} membership test the other two branches were guarded by,
 * and both of those are preferred over the fallback. Two reachable routes:
 *
 * <ul>
 *   <li><b>The auto-selection is frozen at mount.</b> {@code computeAutoSelection} reads the clock
 *       inside a memo keyed on the location roster, and {@code useForecasts} fetches once on mount
 *       with no interval and no focus listener — so a tab left open across UK midnight keeps
 *       yesterday's answer for the whole session, and it never self-corrects.</li>
 *   <li><b>A chosen date goes stale the same way</b>, for a reader who picked one and left the tab
 *       open.</li>
 * </ul>
 *
 * <p>What that produced, reported from production on 2026-09-07 by the fallback's own route: the
 * Map tab on a day already over, every label chip carrying a stale run's 4★ over a footer reading
 * <em>133 of 253 shown · 130 rated</em>, while the window control said "No forecast", the field
 * painted nothing and the colour key was withheld. {@code mapEvents.solarRowPredicate} is the other
 * half of that fix — it stops any rating answering for a window with no row, wherever the date came
 * from. This half is why the map does not land on such a window in the first place; without it that
 * gate turns a confidently-wrong screen into a permanently blank one on the two routes above.
 *
 * <p><b>{@code todayStr} need not be in {@code allDates}.</b> Every consumer indexes it tolerantly —
 * {@code forecastsByDate.get(date)}, the briefing score lookup and the window join all degrade to a
 * miss — and the briefing's own served windows still give the control rows to browse, so landing on
 * a today with no forecast rows shows an honest empty window rather than a confident wrong one.
 * ⚠️ The true claim is that nothing REQUIRES membership, not that nothing indexes by it.
 *
 * <p>⚠️ <b>A NIGHT selection is the one "past" date a reader may deliberately choose, and refusing
 * it is a regression this function shipped once.</b> A night runs dusk-to-dawn, so which night you
 * are in is not a calendar question — between UK midnight and dawn the night in progress is
 * YESTERDAY's date, and {@code handleAuroraViewOnMap} (`hooks/useBannerDoors.js`) sets it on purpose so the aurora viewline
 * (gated on {@code nightDate === auroraNight}) lands on the night the banner is about. That fix has
 * its own review history and its own comment in {@code App}; the clamp below undid it silently for
 * up to seven hours a night in midwinter, and the Map's auto-jump cannot recover it (it
 * latches before forwarding, and is gated on STORED results a live alert does not imply). It is
 * scoped to {@code selectedDate}: the auto-selection is a calendar answer and has no business
 * naming a night.
 *
 * <p>⚠️ <b>The exemption keys on the selection's PROVENANCE, not on its value, and the difference
 * is a defect this shipped once too</b> (Codex, #803). Matching {@code selectedDate === nightDate}
 * alone exempts any selection that merely happens to land on that date — and in the small hours it
 * always does: a reader who picked yesterday evening's ordinary SUNSET and left the tab open across
 * UK midnight has a stale solar {@code selectedDate} exactly equal to the night in progress. The
 * map then stayed on a day that was over until the backend advanced {@code currentNightDate} at
 * dawn, and with the solar-row gate live that is a persistent "No forecast" blank rather than a
 * merely stale screen — the very failure this clamp exists to prevent, re-entered through its own
 * exemption. {@code selectedIsNight} is set true only by the routes that name a night — the aurora
 * trigger, and the Map's night-row picks and aurora auto-jump — so a solar date can never
 * borrow the licence.
 *
 * <p>⚠️ <b>A PAST SOLAR selection is the second such exemption, on the same terms</b>
 * (outcome-rating-plan.md §2 #2). The Map tab's window control can now step back onto a window that
 * has gone (a {@code past} row, {@code mapEvents.isPastSolarWindow}) and {@code MapView} forwards it
 * with {@code selectedIsPast}. The flag is provenance, never inferred from the value — a stale past
 * pick without it falls through to today-forward exactly as a stale solar date always did, so a
 * reload cannot hold the map on a day that went — and it is usable only when the date is in {@code
 * allDates} and not after today (today's own elapsed window is a past selection on today's date).
 * The night exemption above is untouched, and wins if both flags arrive.
 *
 * <p><b>{@code null} only for a genuinely empty list</b>, where {@code App} does not mount the Map
 * pane at all — returning a date there would be inventing a domain out of nothing.
 *
 * <p>{@code allDates} is expected sorted ascending, as {@code App} builds it; the today-forward pick
 * is a {@code find}, not a scan for the minimum.
 *
 * @param {object} args
 * @param {?string} args.selectedDate the date the reader explicitly chose, if any
 * @param {boolean} [args.selectedIsNight] whether that choice NAMED A NIGHT (the aurora banner's
 *   route) rather than a calendar day — never inferred from the value
 * @param {boolean} [args.selectedIsPast] whether that choice NAMED A PAST SOLAR WINDOW (a `past`
 *   row of the window control) — provenance, like {@code selectedIsNight}, never inferred
 * @param {?string} args.autoDate {@code computeAutoSelection}'s date, if any
 * @param {string[]} args.allDates every date the forecast endpoint returned, sorted
 * @param {string} args.todayStr the UK civil today ({@link ukDateStr})
 * @param {?string} [args.nightDate] the night in progress ({@link resolveAuroraNight}) — the one
 *   "past" date an explicit NIGHT choice may legitimately name
 * @returns {?string}
 */
export function resolveMapDate({
  selectedDate, selectedIsNight = false, selectedIsPast = false, autoDate, allDates, todayStr,
  nightDate = null,
}) {
  const dates = Array.isArray(allDates) ? allDates : [];
  const notPast = (d) => d >= todayStr;
  // A night choice is judged by the one answer to "is this night over" (`isNightOver`) that the Map
  // tab's forwarding rule also reads (`mapEvents.isForwardableRow`), so the pane hands over only
  // nights this function will take. The LIST may still offer one it would refuse — the night on
  // screen once it ends — and the forwarding rule keeps that one local.
  const usable = (d, isNight = false, isPast = false) => Boolean(d)
    && (isNight ? !isNightOver(d, { todayStr, nightDate }) : isPast ? d <= todayStr : notPast(d))
    && dates.includes(d);
  if (usable(selectedDate, selectedIsNight, selectedIsPast)) return selectedDate;
  if (usable(autoDate)) return autoDate;
  return dates.find(notPast) ?? (dates.length > 0 ? todayStr : null);
}
