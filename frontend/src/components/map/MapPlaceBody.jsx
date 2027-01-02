import PropTypes from 'prop-types';
import { useTripPlans } from '../../context/TripPlanContext.jsx';
import { auroraChipLevel } from '../../utils/auroraChipLevel.js';
import OutcomeRatingBlock from './OutcomeRatingBlock.jsx';
import EclipseSpotLine from './EclipseSpotLine.jsx';
import PlaceAccessNote from './place/PlaceAccessNote.jsx';
import PlaceParking from './place/PlaceParking.jsx';
import PlaceHighlights from './place/PlaceHighlights.jsx';
import WarningStrip, { WarningCredit } from '../WarningStrip.jsx';
import { useWarnings } from '../../context/WarningsContext.jsx';
import { creditFor } from '../../utils/warningCredit.js';
import PlaceWindowRow from './place/PlaceWindowRow.jsx';
import PlaceVerdict from './place/PlaceVerdict.jsx';
import PlaceTopics from './place/PlaceTopics.jsx';
import PlaceReason from './place/PlaceReason.jsx';
import PlaceScores, { PlaceScoresDoor } from './place/PlaceScores.jsx';
import PlaceMoved from './place/PlaceMoved.jsx';
import PlaceConditions, { PlaceLight } from './place/PlaceConditions.jsx';
import PlaceOutside from './place/PlaceOutside.jsx';
import { ComfortDays, ComfortSummary } from './place/PlaceHide.jsx';
import { placeView } from './place/usePlaceView.js';
import { placeCardPropTypes } from './place/placeCardPropTypes.js';
import { tideWord } from '../../utils/verdictWord.js';

/** The served geomagnetic alert levels, as the words the card prints. */
const ALERT_LEVEL_WORDS = {
  QUIET: 'Quiet', MINOR: 'Minor', MODERATE: 'Moderate', STRONG: 'Strong',
};

/** The place panel's credit line, drawn apart from its chips: the latest-issued warning's own line. */
function PlaceCredit({ warnings }) {
  const served = useWarnings();
  return <WarningCredit warnings={warnings} attribution={creditFor(warnings, served.attribution)} />;
}

PlaceCredit.propTypes = { warnings: PropTypes.arrayOf(PropTypes.object).isRequired };

/** The window's weather warnings, their own line: a warning never changes a rating. Solar windows not past only. */
function Warnings({ event, state, credit }) {
  const served = useWarnings();
  if (event?.kind !== 'solar' || event.past) return null;
  return (
    <WarningStrip
      warnings={state.windowWarnings}
      testId="map-callout-warnings"
      credit={credit}
      attribution={creditFor(state.windowWarnings, served.attribution)}
    />
  );
}

Warnings.propTypes = {
  event: PropTypes.shape({ kind: PropTypes.string, past: PropTypes.bool }),
  state: PropTypes.object.isRequired,
  credit: PropTypes.bool.isRequired,
};

/** The notes a window carries under its verdict: the high-water lead, the aurora level, the travel day. */
function Notes({
  event, isDay, highWaterLead, auroraAlertLevel, away,
}) {
  const alertWord = ALERT_LEVEL_WORDS[auroraAlertLevel] ?? null;
  return (
    <>
      {!isDay && event?.kind === 'hw' && highWaterLead && (
        <p className="wf-callout-note" data-testid="map-callout-hw-lead">{highWaterLead}</p>
      )}
      {!isDay && event?.kind === 'aur' && alertWord && (
        <p className="wf-callout-note" data-testid="map-callout-aurora-level">{`Alert level: ${alertWord}`}</p>
      )}
      {away && (
        <p className="wf-callout-note" data-testid="map-callout-travel-day">
          <span aria-hidden="true">✈️ </span>
          Forecast not run — you&apos;re away (travel day).
        </p>
      )}
    </>
  );
}

Notes.propTypes = {
  event: PropTypes.shape({ kind: PropTypes.string, past: PropTypes.bool }),
  isDay: PropTypes.bool,
  highWaterLead: PropTypes.string,
  auroraAlertLevel: PropTypes.string,
  away: PropTypes.bool,
};

/** The written why, asked for by both views and drawn by the one `view.reasonLeads` picks. */
function Reason({ view, lead = false }) {
  if (view.isHide || view.reasonLeads !== lead) return null;
  return (
    <PlaceReason ownReason={view.ownReason} regionReason={view.regionReason} region={view.region} pick={view.pick} />
  );
}

Reason.propTypes = { view: PropTypes.object.isRequired, lead: PropTypes.bool };

/** The window row and the verdict: what every first view opens with. */
function Head({
  view, event, location, isDay, closeRef, onSelectEv, chipAlertNight, chipAlertLevel,
}) {
  const { verdict, slotEntry } = view;
  // Day mode has no window: no row of windows, and no verdict to state.
  if (isDay) return null;
  return (
    <>
      <PlaceWindowRow
        cells={view.cells}
        locationId={location.id}
        fallbackRef={closeRef}
        onPick={(row) => onSelectEv?.(row, { keepFilters: true })}
      />
      <PlaceVerdict
        verdict={verdict}
        event={event}
        slot={slotEntry}
        auroraLevel={auroraChipLevel(event, chipAlertNight, chipAlertLevel)}
        movedLine={view.movedLine}
      />
      {view.standDownWhy && (
        <p className="wf-callout-note" data-testid="map-callout-standdown-why" data-cut-prose>{view.standDownWhy}</p>
      )}
      {view.tooChangeableWhy && (
        <p className="wf-callout-note" data-testid="map-callout-changeable-why" data-cut-prose>{view.tooChangeableWhy}</p>
      )}
    </>
  );
}

/** A wildlife hide's comfort line, where the day has one. */
function Comfort({
  view, event, location, isDay, hourlyRows,
}) {
  if (!view.comfortDay) return null;
  return (
    <ComfortSummary
      location={location}
      isDay={isDay}
      event={event}
      hourlyRows={hourlyRows}
      now={view.now}
      unrated={view.verdict?.state !== 'rating'}
    />
  );
}

/** The outside-picks line and its button, the notes, the tide's cost and the topics, in the order each view takes. */
function Extras({
  view, event, location, isDay, outsidePicks, highWaterLead, auroraAlertLevel, topicMarks, topicsFirst = false,
  mustShow = null, comfort = null,
}) {
  const { tideCost } = view;
  const topics = <PlaceTopics badges={view.badges} marks={topicMarks} />;
  return (
    <>
      {topicsFirst && topics}
      {outsidePicks && <PlaceOutside location={location} hide={view.isHide} />}
      {mustShow}
      <Notes
        event={event}
        isDay={isDay}
        highWaterLead={highWaterLead}
        auroraAlertLevel={auroraAlertLevel}
        away={view.away && !isDay}
      />
      {comfort}
      {tideCost && <p className="wf-place-breakdown" data-testid="map-callout-breakdown">{tideCost}</p>}
      {!topicsFirst && topics}
    </>
  );
}

/**
 * The card's first view: the window row, the verdict and what must show; then, except in the compact shape (where they
 * open the full view), the outside picks, the notes, the tide's cost and the topics. Both shapes keep the Pro words, the
 * warnings, and a written why that those words make necessary. Where the why leads (`view.reasonLeads`) the order is
 * verdict, warnings, why, words, so that prose never pushes a warning down; otherwise verdict, words, outside picks,
 * warnings.
 *
 * <p>Where the phone sheet is tight (compact, or the Pro words above a warning), the warning's source line is drawn last,
 * so that the chip and what it sits beside come first, in the order a keyboard meets them too.
 */
function Lead(props) {
  const {
    view, event, state, compact, arrange,
  } = props;
  const creditLast = Boolean(arrange) && (compact || view.hasWords);
  const warnings = <Warnings event={event} state={state} credit={!creditLast} />;
  const head = (
    <>
      <Head {...props} />
      {view.reasonLeads && warnings}
      <Reason view={view} lead />
      <PlaceScores fiery={view.fiery} golden={view.golden} tide={view.tide} />
    </>
  );
  const mustShow = view.reasonLeads ? null : warnings;
  const credit = creditLast && event?.kind === 'solar' && !event.past && <PlaceCredit warnings={state.windowWarnings} />;
  if (compact) {
    return (
      <>
        {head}
        {mustShow}
        <Comfort {...props} />
        {credit}
      </>
    );
  }
  return (
    <>
      {head}
      <Extras {...props} mustShow={mustShow} comfort={<Comfort {...props} />} />
      {credit}
    </>
  );
}

const sectionPropTypes = {
  ...placeCardPropTypes,
  state: PropTypes.object.isRequired,
  isDay: PropTypes.bool,
  closeRef: PropTypes.shape({ current: PropTypes.any }),
  view: PropTypes.object.isRequired,
  compact: PropTypes.bool,
};

Lead.propTypes = { ...sectionPropTypes, arrange: PropTypes.func };
Head.propTypes = sectionPropTypes;
Comfort.propTypes = sectionPropTypes;
Extras.propTypes = {
  ...sectionPropTypes, topicsFirst: PropTypes.bool, mustShow: PropTypes.node, comfort: PropTypes.node,
};

/** "How was it?" for a past window, keyed on the selection so a new place or window starts a fresh block. */
function RatingSection({
  event, location, userRole, ratings, state,
}) {
  const { noteRated } = useTripPlans();
  const {
    showRating, blockKey, myRating, ratingSaving, ratingFailed, tagSaving, tagFailed, changing, setChanging,
    adminOpen, setAdminOpen, isAdmin, slotRatings, ratingKey,
  } = state;
  if (!showRating) return null;
  // The admin's own save landed: the list they may have open (or opened before) is stale.
  const refresh = (ok) => {
    if (ok && isAdmin) slotRatings.refetch(ratingKey);
    // A rating at a planned place answers the plan's "How was it?".
    if (ok) noteRated(location.id, event.date, event.eventType);
    return ok;
  };
  return (
    <OutcomeRatingBlock
      key={blockKey}
      event={event}
      mine={myRating}
      userRole={userRole}
      saving={ratingSaving}
      saveError={ratingFailed}
      tagSaving={tagSaving}
      tagSaveError={tagFailed}
      onTag={async (tag) => refresh(await ratings.rateTag(location.id, event.date, event.eventType, tag))}
      changing={changing}
      onChangingChange={setChanging}
      onRate={async (value) => refresh(await ratings.rate(location.id, event.date, event.eventType, value))}
      onClearError={() => ratings.clearSaveError(ratingKey)}
      admin={isAdmin ? {
        open: adminOpen,
        onToggle: () => setAdminOpen((o) => !o),
        loading: slotRatings.loading,
        failed: slotRatings.failed,
        rows: slotRatings.rows,
        eventTime: slotRatings.eventTime,
        forecastRunAt: slotRatings.forecastRunAt,
      } : null}
    />
  );
}

RatingSection.propTypes = {
  event: placeCardPropTypes.event,
  location: placeCardPropTypes.location,
  userRole: PropTypes.string,
  ratings: placeCardPropTypes.ratings,
  state: PropTypes.object.isRequired,
};

/** The window's forecast row, which the per-window detail is fetched from. A past window fetches none. */
function forecastRowOf(location, event) {
  if (event?.kind !== 'solar' || event.past) return null;
  const day = location.forecastsByDate?.get?.(event.date);
  return (event.eventType === 'SUNRISE' ? day?.sunrise : day?.sunset) ?? null;
}

/** Whether the card's tide line carries the served phrase, which then is the tide's one statement. */
function statesTide(tide) {
  return tideWord(tide?.good) != null && Boolean(tide.fitPhrase);
}

/** An ADMIN's access note (access-notes-plan A2), on any window not past; anyone else mounts nothing. */
function AccessSection({ event, location, state }) {
  if (!state.isAdmin || event?.past || location.id == null) return null;
  return (
    <PlaceAccessNote
      key={location.id}
      read={state.accessNote}
      titleRef={state.setNoteTitle}
      open={state.noteOpen}
      onToggle={() => state.setNoteOpen((was) => !was)}
    />
  );
}

AccessSection.propTypes = {
  event: placeCardPropTypes.event,
  location: placeCardPropTypes.location,
  state: PropTypes.object.isRequired,
};

/** "How it's changed", keyed on the place and window so a retry's count never carries over; nothing without a history. */
function MovedSection({ event, state }) {
  if (!state.moved) return null;
  return (
    <PlaceMoved
      key={state.blockKey}
      moved={state.moved}
      event={event}
      eventAt={state.placeEventTime}
      mine={state.myRating?.rating ?? null}
    />
  );
}

MovedSection.propTypes = {
  event: placeCardPropTypes.event,
  state: PropTypes.object.isRequired,
};

/** In the compact shape, what left the first view, at the head of the full one. */
function Moved(props) {
  return props.compact ? <Extras {...props} topicsFirst /> : null;
}

Moved.propTypes = { compact: PropTypes.bool };

/**
 * The full view: the written why, how the forecast has moved, a Lite reader's Pro door, the highlights, the light and
 * conditions, a hide's hourly days, the other places to park, and last an ADMIN's access note.
 */
function Rest(props) {
  const {
    view, event, location, isDay, eclipseSight, state,
  } = props;
  const rated = view.verdict?.state === 'rating';
  return (
    <>
      <Moved {...props} />
      <Reason view={view} />
      <MovedSection event={event} state={state} />
      {view.scoresLocked && <PlaceScoresDoor />}
      <PlaceHighlights location={location} event={event} now={view.now} />
      {view.showLight && <PlaceLight scoreEntry={view.scoreEntry} eventType={event.eventType} />}
      {/* The eclipse spot line. */}
      <EclipseSpotLine sight={eclipseSight} />
      {view.showSky && (
        <PlaceConditions
          slot={view.comfortDay ? (view.slotEntry?.sky ? { sky: view.slotEntry.sky } : null) : view.slotEntry}
          forecast={view.comfortDay ? null : forecastRowOf(location, event)}
          scoreEntry={event.past || view.comfortDay ? null : view.scoreEntry}
          eventType={event.eventType}
          isPro={view.isPro}
          rated={rated}
          tideStated={statesTide(view.tide)}
        />
      )}
      {(view.comfortDay || view.comfortNight) && (
        <ComfortDays
          location={location}
          date={isDay ? null : event?.date}
          night={view.comfortNight}
          now={view.now}
        />
      )}
      {/* Above "Getting there", which stays last. */}
      <PlaceParking spots={location.parkingSpots} event={event} />
      <AccessSection event={event} location={location} state={state} />
    </>
  );
}

Rest.propTypes = sectionPropTypes;

/**
 * The place card's CONTENT, shared by the phone's `MapCallout` sheet and the docked `MapPlacePanel`
 * (docs/engineering/one-place-card-plan.md §5). Between the header and the actions: the row of windows, the verdict,
 * the written why where `view.reasonLeads`, the Pro words, what must show under them, the tide's cost, the topics, the rating block on a past window, then the
 * written why, how the forecast has moved, a Lite reader's Pro door, the highlights, the light, the conditions, a
 * hide's hourly days, the other places to park and an ADMIN's access note. It positions nothing and keeps no layout state of its own: that
 * lives in `usePlaceBodyState`, called by the parent and passed in as `state`.
 *
 * <p>The phone sheet (`arrange`) splits the blocks between its first view (`lead`), its foot (`rating`) and its full
 * view (`rest`); absent, they are drawn in that order. A block mounted only in the full view fetches only there.
 *
 * @param {object} props
 * @param {object} props.state `usePlaceBodyState`'s return value
 * @param {boolean} props.isDay the wildlife hide's no-event "day mode" card
 * @param {{current: ?HTMLElement}} props.closeRef the parent's close button, the window row's focus survivor
 * @param {?function(object): React.ReactNode} [props.arrange] lays out `{lead, rating, rest}`
 */
export default function MapPlaceBody(props) {
  const view = placeView(props);
  const parts = {
    lead: <Lead {...props} view={view} />,
    rating: <RatingSection {...props} />,
    rest: <Rest {...props} view={view} />,
  };
  return props.arrange ? props.arrange(parts) : (
    <>
      {parts.lead}
      {parts.rating}
      {parts.rest}
    </>
  );
}

MapPlaceBody.propTypes = {
  ...placeCardPropTypes,
  state: PropTypes.object.isRequired,
  isDay: PropTypes.bool,
  closeRef: PropTypes.shape({ current: PropTypes.any }),
  /** The phone's compact shape: the first view holds only what a reader decides by. */
  compact: PropTypes.bool,
  /** Given the named blocks, draws them (the phone sheet); absent, they are drawn in order. */
  arrange: PropTypes.func,
};
