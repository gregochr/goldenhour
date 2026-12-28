import { useMemo } from 'react';
import { auroraChipLevel } from '../../utils/auroraChipLevel.js';
import { rampFor } from '../../utils/scoreRamp.js';
import { useTheme } from '../../hooks/useTheme.js';
import { verdictRegionLabel } from '../../utils/mapVerdict.js';
import { verdictScopeShort, verdictScopeSpoken, verdictScopeText } from '../../utils/reachLens.js';
import TopicIcon from './TopicIcon.jsx';
import VerdictWord from '../shared/VerdictWord.jsx';
import BestWord from './BestWord.jsx';
import { speaksWords } from '../../utils/ratingFace.js';
import { drawsBigSeas, kindClass, kindText, rowTopicIcons, scoreCellKind } from './windowControlModel.js';
import RowClock from './RowClock.jsx';
import {
  MedallionPropTypes, VerdictLinePropTypes, VerdictScopedSubPropTypes, VerdictCellPropTypes,
  StepTickPropTypes, KindChipPropTypes, WindowRowMainPropTypes, WindowRowScorePropTypes, RatedCellPropTypes,
  PastWindowRowPropTypes, WindowRowPropTypes
} from './windowControlPropTypes.js';

/**
 * The two picks' vocabulary — glyph and words, as SEPARATE elements (see {@link Medallion}).
 *
 * <p><b>Exported since map-landing L4</b>, because the window and region panels wear the same two picks and a
 * second copy would be a second vocabulary: L4's first cut minted `PICK_WORDS` plus an inline glyph
 * ternary, giving three spellings of `◎` across two files in one commit — in a component whose own
 * kind-chip comment nine lines away says "never a second one". L5 and L6 each want the pair again.
 */
export const PICK_TEXT = { best: { glyph: '\u25CE', words: 'Best bet' }, also: { glyph: '\u25CB', words: 'Also good' } };

/**
 * The pick medallion — an outline chip, never a filled one.
 *
 * <p>A filled chip became the loudest thing on a control whose job is the verdict; it was built and
 * cut, and the rejection is part of the spec. Drawn only where the window it names is on screen: on
 * the pill when the current window is a pick, and on every menu row that is one. ⚠️ <b>No chip
 * pointing at OTHER windows</b> — also built, also cut, because it put a second navigation control
 * on the map to answer a question the reader arrives from the Plan tab already having answered.
 *
 * <p>⚠️ <b>The glyph and the words are separate elements, and that is load-bearing.</b> The phone
 * rule drops the words and keeps the glyph; doing it with {@code font-size: 0} plus
 * {@code ::first-letter} does not work, because these glyphs are symbols rather than letters and the
 * chip renders as an empty bordered box.
 *
 * <p><b>The colours are this arm's own pick channel, not the bundle's.</b> BEST BET is {@code --color-verdict-5}
 * and ALSO GOOD {@code --color-verdict-4} (F3b), the same pair as the Plan matrix's notch label. {@code verdict-4} is
 * also the Maybe word, so the pick is told apart by the medallion's outline, glyph, words and weight (700 vs 600),
 * never by colour alone (map-landing-plan.md §4 #12).
 */
export function Medallion({ kind }) {
  const pick = kind ? PICK_TEXT[kind] : null;
  if (!pick) return null;
  return (
    <span className="wf-win-pick" data-pick={kind} data-testid="wf-win-pick">
      <i aria-hidden="true" data-testid="wf-win-pick-glyph" className="wf-win-pick-glyph">{pick.glyph}</i>
      <span data-testid="wf-win-pick-words" className="wf-win-pick-words">{pick.words}</span>
    </span>
  );
}

Medallion.propTypes = MedallionPropTypes;

/**
 * The verdict word, with the region it is true of stacked under it.
 *
 * <p><b>Stacked, not inline.</b> The design measured the inline form at about 120px, which pushed
 * the stepper under the right-hand nav cluster — so the word sits over the region, and the region
 * is the part that yields at phone width.
 *
 * <p>Renders nothing at all when there is no verdict. That covers a night row (§6 Q1: the cell is
 * empty, and nothing is borrowed from the solar vocabulary or synthesised from the night's stars),
 * an unscored window, and a date beyond the briefing.
 */
export function VerdictCell({ verdict, scopeIsArea, ratedCount = null }) {
  if (!verdict) return null;
  const region = verdictRegionLabel(verdict, { scopeIsArea });
  const scopeText = verdictScopeText(verdict.scope);
  return (
    <span
      className={`wf-win-verdict${scopeText ? ' wf-win-verdict--scoped' : ''}`}
      data-tier={verdict.tier}
      data-testid="wf-win-verdict"
    >
      <VerdictLine verdict={verdict} ratedCount={ratedCount} />
      {/* Defensive, like the pill's own separators: `.wf-win-verdict` is `display: inline-flex`, so
          the word and the region are flex items and browsers space them themselves (measured
          2026-09-11 by Playwright's accessible-name algorithm over Chromium's, WebKit's and
          Firefox's layout; Chromium's native accessibility tree agreed on 2026-09-14). "Worth
          iteverywhere in your area" is jsdom's reading — it computes no layout, so they read as
          inline to it (see `WindowGlanceLanes`'s class doc). */}
      {' '}
      {/* A `<span>`, not an `<em>`: `<em>` means stress emphasis, some AT announces it, and the
          stylesheet immediately sets `font-style: normal` on it — the tell that none is intended. */}
      {scopeText ? (
        <VerdictScopedSub verdict={verdict} region={region} scopeText={scopeText} />
      ) : (
        region && <span className="wf-win-verdict-region" data-testid="wf-win-verdict-region">{region}</span>
      )}
    </span>
  );
}

/** The verdict word and, on a thin sample, the aria-hidden rated count with its spoken twin. */
function VerdictLine({ verdict, ratedCount }) {
  return (
    <>
      {/* ⚠️ `mode="swap"`: "TOO FEW RATED" (91px) clipped the day label at 320–430px and itself at
          640–700px (measured), so the pill swaps to the short form at 811px and below on one media
          query (`.wf-vw-short` / `.wf-vw-full` in map.css) and the full word stays in the
          accessible name (unrated-verdict-plan.md U2, review F3). From 812px the full word is drawn. */}
      <span className="wf-win-verdict-line">
        <b className="wf-win-verdict-word" data-testid="wf-win-verdict-word"><VerdictWord tier={verdict.tier} mode="swap" /></b>
        {/* thin-sample plan F4: rated sky places in the SCOPE pool, only on a thin sample
            (`utils/mapThinSample.js`). Drawn aria-hidden and spoken in words beside it, so the name
            reads "Worth it, 6 places rated" whatever the width hides. */}
        {ratedCount != null && (
          <>
            <span aria-hidden="true" className="wf-win-verdict-count" data-testid="wf-win-verdict-count">
              <span className="wf-win-verdict-count-sep">&middot;</span>
              {`${ratedCount} rated`}
            </span>
            <span className="sr-only">{`, ${ratedCount} ${ratedCount === 1 ? 'place' : 'places'} rated`}</span>
          </>
        )}
      </span>
    </>
  );
}

VerdictLine.propTypes = VerdictLinePropTypes;

/** The second line of a reach-scoped verdict. */
function VerdictScopedSub({ verdict, region, scopeText }) {
  return (
    // The second line of a reach-scoped verdict. On desktop and tablet the region and the drive-tier scope share it;
    // at ≤639px the stylesheet hides the region and the scope words take that slot, with any rated count beside them
    // (reach-scoped-card-plan R3, step 4). Printed short, spoken long, as the Plan card's scope line is (R2): the
    // visible form is aria-hidden and the long form rides sr-only, so the name reads "Worth it, Northumberland +2,
    // within 45 min". An unscoped verdict renders exactly the region span in `VerdictCell`, unchanged.
    <span className="wf-win-verdict-sub" data-testid="wf-win-verdict-sub">
      {region && <span className="wf-win-verdict-region" data-testid="wf-win-verdict-region">{region}</span>}
      {region && <span aria-hidden="true" className="wf-win-verdict-scope-sep">&middot;</span>}
      {/* Two printed spellings swapped by the stylesheet (the pattern of `VerdictWord mode="swap"`): the full
          `within 45m` where the cell has room, `≤45m` where it does not (≤811px). Both are aria-hidden; the
          long form is spoken. */}
      <span aria-hidden="true" className="wf-win-verdict-scope" data-testid="wf-win-verdict-scope">
        <span className="wf-scope-full" data-testid="wf-win-verdict-scope-full">{scopeText}</span>
        <span className="wf-scope-short" data-testid="wf-win-verdict-scope-short">{verdictScopeShort(verdict.scope)}</span>
      </span>
      <span className="sr-only">{`, ${verdictScopeSpoken(verdict.scope)}`}</span>
    </span>
  );
}

VerdictScopedSub.propTypes = VerdictScopedSubPropTypes;

VerdictCell.propTypes = VerdictCellPropTypes;

/**
 * The stepper's verdict tick — the tier of the window one step back or forward.
 *
 * <p>"`‹ ›` stop being blind": the map draws one window at a time, so without this the reader
 * cannot see whether the night either side is better before spending a tap. Hidden when the stepper
 * is disabled (there is no neighbour to describe) and when the neighbour carries no tier.
 */
export function StepTick({ verdict }) {
  if (!verdict?.tier) return null;
  return <i aria-hidden="true" className="wf-win-tick" data-tier={verdict.tier} data-testid="wf-win-tick" />;
}

StepTick.propTypes = StepTickPropTypes;

/**
 * The neutral verdict word on the daylight High-water row: it is not a light window, so it carries no
 * tier, no tint and no region, only the fact that this is for big seas.
 */
export function HighWaterVerdict() {
  return (
    <span className="wf-win-verdict wf-win-verdict-hw" data-testid="wf-win-verdict-hw">
      <span className="wf-win-verdict-line">
        <b className="wf-win-verdict-word">Big seas</b>
      </span>
    </span>
  );
}

/**
 * Exported since the map-mobile-sheet increment (§3 M2 task 5): the peek sheet's Windows section
 * draws the identical roster this dropdown does and must not mint a second kind-chip markup — the
 * kind-chip dedup rule this file already states for `dayLabel` applies to the chip itself too.
 */
export function KindChip({ row, auroraAlertNight = null, auroraAlertLevel = null }) {
  // Reuses `.wf-hc-sun` — the day rail's own kind-chip class (matrix-axis plan D14) — rather than
  // minting a second chip vocabulary. `.am`/`.pm` already exist there; `.night` is this phase's one
  // addition (index.css), sharing the same `color-mix` idiom against the new astro tokens.
  return (
    <span
      className={`wf-hc-sun ${kindClass(row)}`}
      data-aurora-level={auroraChipLevel(row, auroraAlertNight, auroraAlertLevel) ?? undefined}
    >
      {kindText(row)}
    </span>
  );
}

KindChip.propTypes = KindChipPropTypes;

/** A window row's label cell: day, time and pick medallion, with the sr-only big-seas clause. */
function WindowRowMain({ row }) {
  return (
    <span className="wf-win-row-main">
      {/* Day-only form beside the kind chip — see the collapsed pill above, including the
          same back-compat fallback. */}
      <b>{row.dayLabel ?? row.label}</b>
      {' '}
      <span className="wf-win-row-sub">
        <RowClock time={row.time} pending={row.timePending} className="wf-win-row-time" />
        {' '}
        {/* Inside the label cell rather than as a fifth grid child: the row's
            `grid-template-columns` is a fixed four, and a conditional fifth child would leave the
            score and topic columns landing in different places on rows that have a pick and rows
            that do not. */}
        <Medallion kind={row.pickKind} />
      </span>
      {/* big-seas plan F1: the sr-only twin of the wave in the topics cell below, which is
          aria-hidden like every topic icon — the row's name must carry the fact itself (the
          verdict-count pattern above). */}
      {/* The High-water row's chip already says "High water", so its clause is the bolt's own fact. */}
      {drawsBigSeas(row) && <span className="sr-only">, big seas</span>}
    </span>
  );
}

WindowRowMain.propTypes = WindowRowMainPropTypes;

/** A window row's score cell: the best place (its word, or a night's stars), nothing, or the unscored dash. */
function WindowRowScore({ row, shaped, verdict = null }) {
  // The theme's ramp (F4a): a theme change re-renders this and re-colours the swatch.
  const ramp = rampFor(useTheme());
  const cell = scoreCellKind(row, shaped, verdict);
  return (
    <span className="wf-win-row-score">
      {cell === 'scored' && speaksWords(row) && <BestWord rating={row.bestRating} color={ramp.hex(row.bestRating)} />}
      {cell === 'scored' && !speaksWords(row) && (
        <>
          <i aria-hidden="true" style={{ background: ramp.hex(row.bestRating) }} />
          {row.bestRating}&#9733; best
        </>
      )}
      {/* A shaped body (S5a-2) carries no served best star for a window (the server strips it), so a dash
          here would claim "unscored" of a window that HAS a verdict, or of a night: nothing is drawn. The
          High-water row and a solar row with no verdict keep theirs (no verdict is true of them). */}
      {cell === 'unscored' && <span className="wf-win-row-unscored">&mdash;</span>}
    </span>
  );
}

WindowRowScore.propTypes = WindowRowScorePropTypes;

/** One dropdown row — kind chip · label+time · the best place · topic icons. */
export function WindowRow({
  row, active, onSelect, ratedCount = null, shaped = false, verdict = null,
  auroraAlertNight = null, auroraAlertLevel = null,
}) {
  const icons = useMemo(() => rowTopicIcons(row.badges), [row.badges]);

  if (row.past) {
    return (
      <PastWindowRow
        row={row} active={active} onSelect={onSelect} ratedCount={ratedCount}
        auroraAlertNight={auroraAlertNight} auroraAlertLevel={auroraAlertLevel}
      />
    );
  }

  return (
    <button
      type="button"
      data-testid="wf-win-row"
      data-ev-id={row.id}
      role="option"
      aria-selected={active}
      className={`wf-win-row${active ? ' on' : ''}`}
      // The bortle-only-roster caveat (README OPEN 1: "if the real astro score only exists for
      // dark-sky locations, the event row should say so") — a native tooltip rather than a second
      // line, since the row's four-column grid has no spare space for one.
      title={row.rosterNote || undefined}
      onClick={onSelect}
    >
      <KindChip row={row} auroraAlertNight={auroraAlertNight} auroraAlertLevel={auroraAlertLevel} />
      {' '}
      <WindowRowMain row={row} />
      <WindowRowScore row={row} shaped={shaped} verdict={verdict} />
      <span className="wf-win-row-topics" aria-hidden="true">
        {drawsBigSeas(row) && <span className="wf-win-topic wf-win-row-bigseas" data-testid="wf-win-row-bigseas"><TopicIcon type="BIG_SEAS" className="wf-topic-ico-inline" /></span>}
        {/* One box per icon, so no glyph can print over its neighbour whatever a platform's emoji font measures. */}
        {icons.map((icon) => <span key={icon} className="wf-win-topic">{icon}</span>)}
      </span>
    </button>
  );
}

/**
 * What a PAST window says where a verdict would be: {@code Not rated} (ink-3) or {@code {n} rated}
 * (star gold), n being the number of locations the signed-in reader has rated for it, "didn't see
 * it" included (outcome-rating-plan.md §2 #2, §2 #6). ⚠️ <b>It cannot say "unknown", so it is not
 * drawn for unknown</b>: a null {@code ratedCount} (the date's ratings not read yet, a failed read,
 * a rewind, no ratings source at all) renders NOTHING, never a false {@code Not rated} — the caller's
 * {@code ratedCounts} map simply lacks the row's id. A zero is a fact and reads {@code Not rated}.
 * Shared with the phone peek sheet's Windows section.
 */
export function RatedCell({ ratedCount = null }) {
  if (ratedCount == null) return null;
  return ratedCount > 0
    ? <span className="wf-win-rated" data-testid="wf-win-rated">{`${ratedCount} rated`}</span>
    : <span className="wf-win-notrated" data-testid="wf-win-notrated">Not rated</span>;
}

RatedCell.propTypes = RatedCellPropTypes;

/**
 * One PAST row in the EARLIER group (outcome-rating-plan.md §2 #2): kind chip, the time in bold
 * ink-2 (the prototype's {@code .wr.past .wm b}), and {@code Not rated} / {@code {n} rated} on the
 * right. The day is the sub-header's, so the row carries it only in words for a screen reader
 * (an option's name is its content, and the sub-header is not inside it). No pick, no topics, no
 * score: a past window is `served: false` and states none of those.
 */
function PastWindowRow({
  row, active, onSelect, ratedCount, auroraAlertNight = null, auroraAlertLevel = null,
}) {
  return (
    <button
      type="button"
      data-testid="wf-win-row"
      data-ev-id={row.id}
      data-past="true"
      role="option"
      aria-selected={active}
      className={`wf-win-row wf-win-row-past${active ? ' on' : ''}`}
      onClick={onSelect}
    >
      <KindChip row={row} auroraAlertNight={auroraAlertNight} auroraAlertLevel={auroraAlertLevel} />
      {' '}
      <span className="wf-win-row-main">
        <b className="wf-win-row-pasttime">
          <span className="sr-only">{`${row.dayLabel ?? row.label} `}</span>
          <RowClock time={row.time} pending={row.timePending} />
        </b>
      </span>
      <span className="wf-win-row-score">
        <RatedCell ratedCount={ratedCount} />
      </span>
      <span className="wf-win-row-topics" aria-hidden="true" />
    </button>
  );
}

PastWindowRow.propTypes = PastWindowRowPropTypes;

WindowRow.propTypes = WindowRowPropTypes;