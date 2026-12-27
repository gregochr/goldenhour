import React from 'react';
import PropTypes from 'prop-types';
import { badgeChannel } from '../../utils/windowFirstCards.js';
import { chipClock } from '../../utils/windowFirstTopics.js';

/**
 * The topics row: one clocked chip per topic, in a row reserved even when empty, so a topic-free
 * card's rows land on the same baselines as its neighbours' — the design's own reason.
 *
 * <p>The clocked chip (lunar-eclipse-plan.md §2.6) — a badge whose own clock is a DIFFERENT instant
 * from the window's (both eclipse types) prints it after a divider in the tide chip's emphasised
 * shape. `topics` holds only these.
 *
 * <p>⚠️ The clock is a SEPARATE, non-shrinking flex item from the label, never a second text node
 * inside the same ellipsis-clipped span. `.wf-hc-tw`'s base rule clips the WHOLE element's content as
 * one run — at the supported ~137px card width a label such as "Deep partial eclipse" already fills
 * the chip, so the trailing time was clipped along with it (found by review of #915 — the clock
 * rendered in tests, which stub layout, but never at the actual card width). `.wf-hc-clocked-label`
 * ellipsizes on its own, shrinkable; the clock is reserved (`flex: none`) so it is never the thing
 * that gives way.
 *
 * @param {object} props
 * @param {Array<{badge: object}>} props.topics the card's clocked topics
 */
export default function HeatTopicChips({ topics }) {
  return (
    <span data-testid="wf-heat-topics" className="wf-hc-tps">
      {topics.map(({ badge }) => {
        const clock = chipClock(badge);
        return (
          <span
            key={`${badge.type}:${badge.label}`}
            data-testid="wf-heat-topic"
            data-channel={badgeChannel(badge.type)}
            className="wf-hc-tw wf-hc-clocked"
            title={badge.detail ? `${badge.label} — ${badge.detail}` : badge.label}
          >
            <span data-testid="wf-heat-topic-label" className="wf-hc-clocked-label">
              {badge.label}
            </span>
            <em data-testid="wf-heat-topic-clock" className="wf-hc-clocked-time">
              {clock}
            </em>
          </span>
        );
      })}
    </span>
  );
}

HeatTopicChips.propTypes = {
  topics: PropTypes.arrayOf(PropTypes.shape({ badge: PropTypes.object.isRequired })).isRequired,
};
