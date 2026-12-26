import PropTypes from 'prop-types';
import Facts from '../shared/Facts.jsx';
import { KIND } from '../../utils/askModel.js';

/**
 * The footer's words, as separate facts: the briefing build the answer used, and what it cost the reader.
 * An answer with a {@code nightVersion} names no time: night data refreshes on its own clock, so the briefing's
 * would be false for it.
 */
function footerFor(answer) {
  if (answer.kind === KIND.CANT) return ['No question used'];
  const from = answer.runLabel && !answer.nightVersion ? `from ${answer.runLabel}` : null;
  if (answer.kind === KIND.READY) {
    return ['Ready answer', from && `forecast ${from}`, 'no question used'];
  }
  const source = from ? `Forecast ${from}` : 'Answered';
  if (!answer.charged) return [source, 'no question used'];
  if (answer.allowanceLeft !== null && answer.allowanceLimit !== null) {
    return [source, `${answer.allowanceLeft} of ${answer.allowanceLimit} questions left today`];
  }
  return [source];
}

/** The answer's footer, under an answer and under a "Not in the forecast" reply alike. */
export default function AskAnswerFoot({ answer }) {
  return <p className="wf-ask-foot" data-testid="ask-footer"><Facts items={footerFor(answer)} /></p>;
}

AskAnswerFoot.propTypes = {
  answer: PropTypes.shape({
    kind: PropTypes.string,
    runLabel: PropTypes.string,
    nightVersion: PropTypes.string,
    charged: PropTypes.bool,
    allowanceLeft: PropTypes.number,
    allowanceLimit: PropTypes.number,
  }).isRequired,
};
