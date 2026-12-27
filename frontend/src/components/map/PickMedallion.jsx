import PropTypes from 'prop-types';
import { PICK_TEXT } from './WindowControl.jsx';

/** The served pick's medallion in a drilldown panel's header: a hidden glyph and the words for it. */
export default function PickMedallion({ kind, testId }) {
  const pick = PICK_TEXT[kind];
  return (
    <span className="wf-land-pick" data-pick={kind} data-testid={testId}>
      <i aria-hidden="true" className="wf-land-pick-glyph">{pick.glyph}</i>
      {' '}
      {/* `.wf-land-pick-words` is the ≤400px escape hatch the pill carries too. The region panel's head has a fourth
          track that takes 33px from the title, and without it the meta line wrapped to four lines at 375–400px. */}
      <span className="wf-land-pick-words">{pick.words}</span>
    </span>
  );
}

PickMedallion.propTypes = {
  kind: PropTypes.oneOf(['best', 'also']).isRequired,
  testId: PropTypes.string.isRequired,
};
