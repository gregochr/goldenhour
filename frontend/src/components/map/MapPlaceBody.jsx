import PropTypes from 'prop-types';
import { useTripPlans } from '../../context/TripPlanContext.jsx';
import { auroraChipLevel } from '../../utils/auroraChipLevel.js';
import OutcomeRatingBlock from './OutcomeRatingBlock.jsx';
import EclipseSpotLine from './EclipseSpotLine.jsx';
import PlaceAccessNote from './place/PlaceAccessNote.jsx';
import PlaceParking from './place/PlaceParking.jsx';
import WarningStrip from '../WarningStrip.jsx';
import PlaceWindowRow from './place/PlaceWindowRow.jsx';
import PlaceVerdict from './place/PlaceVerdict.jsx';
import PlaceTopics from './place/PlaceTopics.jsx';
import PlaceReason from './place/PlaceReason.jsx';
import PlaceScores from './place/PlaceScores.jsx';
import PlaceMoved from './place/PlaceMoved.jsx';
import PlaceConditions, { PlaceLight } from './place/PlaceConditions.jsx';
import PlaceOutside from './place/PlaceOutside.jsx';
import { ComfortDays, ComfortSummary } from './place/PlaceHide.jsx';
import { placeView } from './place/usePlaceView.js';
import { placeCardPropTypes } from './place/placeCardPropTypes.js';

/** The served geomagnetic alert levels, as the words the card prints. */
const ALERT_LEVEL_WORDS = {
  QUIET: 'Quiet', MINOR: 'Minor', MODERATE: 'Moderate', STRONG: 'Strong',
};

/** The notes a window carries under its verdict: warnings, the high-water lead, the aurora level, the travel day. */
function Notes({
  event, isDay, windowWarnings, highWaterLead, auroraAlertLevel, away,
}) {
  const alertWord = ALERT_LEVEL_WORDS[auroraAlertLevel] ?? null;
  return (
    <>
      {/* A warning never changes a rating, and the two must not read as one claim: its own line, solar only. */}
      {event?.kind === 'solar' && !event.past && (
        <WarningStrip warnings={windowWarnings} testId="map-callout-warnings" />
      )}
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
  windowWarnings: PropTypes.array,
  highWaterLead: PropTypes.string,
  auroraAlertLevel: PropTypes.string,
  away: PropTypes.bool,
};

/** The card's first view: the window row, the verdict, what must show, the breakdown and the topics. */
function Lead({
  view, event, location, isDay, closeRef, onSelectEv, state, outsidePicks, chipAlertNight, chipAlertLevel,
  highWaterLead, auroraAlertLevel, hourlyRows, topicMarks,
}) {
  const { verdict, breakdown, slotEntry } = view;
  return (
    <>
      {!isDay && (
        <PlaceWindowRow
          cells={view.cells}
          locationId={location.id}
          fallbackRef={closeRef}
          onPick={(row) => onSelectEv?.(row, { keepFilters: true })}
        />
      )}
      {/* No verdict row in day mode: there is no window whose verdict it could state. */}
      {!isDay && (
        <PlaceVerdict
          verdict={verdict}
          event={event}
          slot={slotEntry}
          auroraLevel={auroraChipLevel(event, chipAlertNight, chipAlertLevel)}
          movedLine={view.movedLine}
        />
      )}
      {outsidePicks && <PlaceOutside location={location} hide={view.isHide} />}
      <Notes
        event={event}
        isDay={isDay}
        windowWarnings={state.windowWarnings}
        highWaterLead={highWaterLead}
        auroraAlertLevel={auroraAlertLevel}
        away={view.away && !isDay}
      />
      {view.comfortDay && (
        <ComfortSummary
          location={location}
          isDay={isDay}
          event={event}
          hourlyRows={hourlyRows}
          now={view.now}
          unrated={verdict?.state !== 'rating'}
        />
      )}
      {breakdown && (
        <p className="wf-place-breakdown" data-testid="map-callout-breakdown">
          <b>{`${breakdown.sky}★ sky`}</b>
          {` · ${breakdown.detail}`}
        </p>
      )}
      <PlaceTopics badges={view.badges} marks={topicMarks} />
    </>
  );
}

const sectionPropTypes = {
  ...placeCardPropTypes,
  state: PropTypes.object.isRequired,
  isDay: PropTypes.bool,
  closeRef: PropTypes.shape({ current: PropTypes.any }),
  view: PropTypes.object.isRequired,
};

Lead.propTypes = sectionPropTypes;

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

/** Whether the card prints the Tide match subline, which then is the tide's one statement. */
function statesTide(tide) {
  return tide?.tideMatch != null && Boolean(tide.fitPhrase);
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

/**
 * The full view: the written why, how the forecast has moved, the Pro figures, the light and conditions, a hide's hourly
 * days, the other places to park, and last an ADMIN's access note.
 */
function Rest({
  view, event, location, isDay, eclipseSight, state,
}) {
  const rated = view.verdict?.state === 'rating';
  return (
    <>
      {!view.isHide && (
        <PlaceReason
          ownReason={view.ownReason}
          regionReason={view.regionReason}
          region={view.region}
          pick={view.pick}
        />
      )}
      <MovedSection event={event} state={state} />
      <PlaceScores fiery={view.fiery} golden={view.golden} tide={view.tide} locked={view.scoresLocked} />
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
 * what must show under it, the breakdown, the topics, the rating block on a past window, then the written why, how the
 * forecast has moved, the Pro figures, the light, the conditions, a hide's hourly days, the other places to park and an ADMIN's access note. It positions nothing and keeps no layout state of its
 * own: that lives in `usePlaceBodyState`, called by the parent and passed in as `state`.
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
  /** Given the named blocks, draws them (the phone sheet); absent, they are drawn in order. */
  arrange: PropTypes.func,
};
