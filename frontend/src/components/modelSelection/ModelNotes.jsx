import PropTypes from 'prop-types';
import { modelInfoFor } from './modelConfig.js';

/**
 * Why the Ask list is short, and that there is no thinking switch.
 *
 * @param {object} props
 * @param {string[]} props.models - the models the Ask tab offers
 */
export function AskModelNote({ models }) {
  return (
    <div className="card border border-line" data-testid="ask-model-note">
      <p className="text-sm font-medium text-ink">Models Ask can run on</p>
      <p className="text-xs text-ink-2 mt-1">
        Ask offers {models.map((m) => modelInfoFor(m).name).join(', ')}. Models not listed are not
        offered: Ask runs with thinking off to keep its token and time budgets, and Sonnet 5.5 and
        Sonnet 5.6 cannot switch thinking off. Ask has no extended-thinking switch. A switch applies to the next question (typed) or the next
        precompute (ready answers).
      </p>
    </div>
  );
}

AskModelNote.propTypes = {
  models: PropTypes.arrayOf(PropTypes.string).isRequired,
};

/** How aurora thinking is set: there is no toggle. */
export function AuroraThinkingNote() {
  return (
    <div className="card border border-line" data-testid="aurora-thinking-note">
      <p className="text-sm font-medium text-ink">Thinking and reply size</p>
      <p className="text-xs text-ink-2 mt-1">
        One call rates every viable location. Sonnet 5.5 and Sonnet 5.6 think adaptively at low effort;
        Haiku 5.5 runs with thinking off; the other models run without thinking. The reply budget is about
        220 tokens per location, plus 4,096 for Sonnet 5.5&apos;s or 5.6&apos;s thinking.
      </p>
    </div>
  );
}

/** The closing notes on what a model choice affects. */
export function AboutModelConfig() {
  return (
    <div className="bg-surface border border-line rounded-lg p-4 text-sm text-ink-2">
      <p className="font-medium text-ink mb-2">About model configuration</p>
      <ul className="space-y-1 text-xs">
        <li>Each run type can use a different Claude model independently</li>
        <li>Wildlife-only locations automatically display weather data without AI evaluation</li>
        <li>Previous forecasts are preserved with their original model</li>
      </ul>
    </div>
  );
}
