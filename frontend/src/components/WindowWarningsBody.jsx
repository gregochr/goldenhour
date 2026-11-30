import React from 'react';
import PropTypes from 'prop-types';
import { validityText } from '../utils/warnings.js';
import WarningChip, { ServedWarningFooter } from './WarningChip.jsx';
import WarningMatrix from './WarningMatrix.jsx';
import WarningWhere from './WarningWhere.jsx';

/** The Met Office's own advice page, the only target the style guide allows for the optional link. */
export const WHAT_SHOULD_I_DO_URL = 'https://www.metoffice.gov.uk/weather/warnings-and-advice/seasonal-advice';

const BODY = 'whitespace-pre-line text-row leading-snug text-plex-text';

/** A labelled block of Met Office text, shown whole and never truncated; nothing when the text is absent. */
function TextBlock({ title, testId, text = null, children = null }) {
  if (!text && !children) return null;
  return (
    <div data-testid={testId} className="flex flex-col gap-0.5">
      <h4 className="font-mono text-kicker font-semibold uppercase tracking-wider text-plex-text-secondary">
        {title}
      </h4>
      {children ?? <p className={BODY}>{text}</p>}
    </div>
  );
}

TextBlock.propTypes = {
  title: PropTypes.string.isRequired,
  testId: PropTypes.string.isRequired,
  text: PropTypes.string,
  children: PropTypes.node,
};

/**
 * One warning in full: the style guide's required text, status, where it applies, validity and the matrix.
 *
 * <p>{@code showChip} false leaves the chip out where the surface already prints it (the Map's row); {@code bare}
 * drops the card's own border and padding where the surface already boxes it (the Map's expanded region);
 * {@code showValidity} false leaves the validity line to a surface that prints it first. {@code placesDoor} (WW3) turns
 * the Where section's region rows and its closing button into doors that pick the warning's places out on the Map.
 */
export function WarningDetail({
  warning, locations = undefined, openPlaceId = undefined, showChip = true, bare = false, showValidity = true,
  placesDoor = undefined,
}) {
  const expect = Array.isArray(warning.whatToExpect) ? warning.whatToExpect.filter((t) => t && t.trim()) : [];
  const validity = showValidity ? validityText(warning) : null;
  const frame = bare ? '' : 'rounded border border-plex-border-light p-2.5';
  // Phone only (max-sm): the matrix drops to its own line after the text, so the Where list keeps the full width.
  return (
    <article
      data-testid="window-warning"
      data-level={warning.level}
      data-warning-id={warning.warningId}
      className={`flex flex-wrap items-start gap-x-4 gap-y-2 max-sm:flex-col ${frame}`}
    >
      <div className={`flex ${bare ? 'min-w-[9.5rem]' : 'min-w-[14rem]'} flex-1 flex-col gap-2`}>
        {showChip && <div><WarningChip warning={warning} /></div>}
        {warning.headline && (
          <p data-testid="window-warning-headline" className="text-ctl font-semibold leading-snug text-plex-text">
            {warning.headline}
          </p>
        )}
        <WarningWhere
          key={warning.warningId}
          warning={warning}
          locations={locations}
          openPlaceId={openPlaceId}
          placesDoor={placesDoor}
        />
        <TextBlock
          title="What's changed"
          testId="window-warning-update"
          text={warning.updated === true ? warning.updateDescription : null}
        />
        {expect.length > 0 && (
          <TextBlock title="What to expect" testId="window-warning-expect">
            <ul className="list-disc pl-4 text-row leading-snug text-plex-text">
              {expect.map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}
            </ul>
          </TextBlock>
        )}
        <TextBlock title="What should I do" testId="window-warning-advice" text={warning.whatShouldIDo} />
        <TextBlock title="Further details" testId="window-warning-further" text={warning.furtherDetails} />
        {validity && (
          <p data-testid="window-warning-validity" className="font-mono text-meta text-plex-text-secondary">
            {validity}
          </p>
        )}
      </div>
      <WarningMatrix likelihood={warning.likelihood} impact={warning.impact} />
    </article>
  );
}

WarningDetail.propTypes = {
  warning: PropTypes.object.isRequired,
  locations: PropTypes.arrayOf(PropTypes.object),
  openPlaceId: PropTypes.number,
  showChip: PropTypes.bool,
  bare: PropTypes.bool,
  showValidity: PropTypes.bool,
  placesDoor: PropTypes.shape({ view: PropTypes.bool, onShow: PropTypes.func }),
};

/** The style guide's optional "What should I do" link, to the Met Office's own advice page. */
export function WarningAdviceLink() {
  return (
    <p className="font-mono text-kicker leading-snug text-plex-text-secondary">
      <a
        data-testid="window-warning-advice-link"
        className="underline"
        href={WHAT_SHOULD_I_DO_URL}
        target="_blank"
        rel="noopener noreferrer"
      >
        What should I do: if you would like further advice and guidance on what to do in severe weather, click here
      </a>
    </p>
  );
}

/**
 * The body every warning surface that shows a warning in full draws under its own heading: each warning in the style
 * guide's order ({@link WarningDetail}), the style guide's advice link when there is any warning, and the
 * attribution with its Met Office link (and the stale admission) that the licence requires wherever a warning shows.
 * It takes the warnings themselves, never a window card, so the Map's expanded warning (glance-to-map-plan.md G1,
 * which has the polled list and no card) and Coming up's warning entries draw one body and can never word a warning
 * differently.
 *
 * @param {object} props
 * @param {object[]} props.warnings the served warnings to show in full, in the style guide's order
 * @param {boolean} [props.showFooter] false where the surface already draws the footer beside the warning (the Map's
 *        chips do), so the attribution is printed once
 */
export function WindowWarningsBody({ warnings, showFooter = true }) {
  const showAttribution = warnings.length > 0;
  return (
    <>
      {warnings.map((warning) => (
        <WarningDetail key={warning.warningId} warning={warning} />
      ))}
      {showAttribution && <WarningAdviceLink />}
      {showFooter && <ServedWarningFooter showAttribution={showAttribution} />}
    </>
  );
}

WindowWarningsBody.propTypes = {
  warnings: PropTypes.arrayOf(PropTypes.object).isRequired,
  showFooter: PropTypes.bool,
};
