import { useId, useRef } from 'react';
import PropTypes from 'prop-types';
import { LocationSummary, RegionChecklist } from './StartRunScope.jsx';
import { START_GROUPS, isBatchOption, tideDataDescription } from '../../utils/startRunOptions.js';
import { sectionLabelClass } from '../users/userFormClasses.js';

/** The option index a key moves to in a radio group of {@code count} (arrows wrap; Home and End), or null. */
function keyTarget(key, index, count) {
  if (key === 'ArrowDown' || key === 'ArrowRight') return (index + 1) % count;
  if (key === 'ArrowUp' || key === 'ArrowLeft') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/** The inline scope the selected option expands, or null for an option with none. */
function scopeFor(key, coverage, disabled) {
  const {
    batchRegions, regions, batchSelection, toggleRegion, tideSummary, historySummary, locationsFailed, regionsFailed,
  } = coverage;
  if (isBatchOption(key)) {
    if (regionsFailed) {
      return <p className="text-xs text-ink-3" data-testid="start-scope-error">Couldn&apos;t load regions; every region will run.</p>;
    }
    if (!batchRegions) return <p className="text-xs text-ink-3">Loading regions…</p>;
    if (regions.length === 0) return <p className="text-xs text-ink-3">Every region will run.</p>;
    return (
      <RegionChecklist
        regions={regions}
        selection={batchSelection}
        onToggle={toggleRegion}
        disabled={disabled}
      />
    );
  }
  if (key === 'tide-data' || key === 'tide-history') {
    const summary = key === 'tide-data' ? tideSummary : historySummary;
    if (locationsFailed) {
      return <p className="text-xs text-ink-3" data-testid="start-scope-error">Couldn&apos;t load locations; the run will still start.</p>;
    }
    if (!summary) return <p className="text-xs text-ink-3">Loading locations…</p>;
    return <LocationSummary groups={summary.groups} total={summary.total} />;
  }
  return null;
}

/**
 * One option's radio button: its name and one line of description, with the radio dot at the right. The scope the
 * option expands to is drawn by the caller, under it.
 */
function OptionRadio({
  option, description, checked, tabbable, disabled, scopeId, idBase, onSelect, onKeyDown, buttonRef,
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      role="radio"
      aria-checked={checked}
      aria-labelledby={`${idBase}-name`}
      aria-describedby={`${idBase}-desc`}
      aria-controls={scopeId}
      tabIndex={tabbable ? 0 : -1}
      disabled={disabled}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className="flex w-full cursor-pointer items-start gap-3 rounded-[inherit] px-3.5 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50 max-[639px]:min-h-11"
      data-testid={`start-option-${option.key}`}
    >
      <span className="min-w-0 flex-1">
        <span id={`${idBase}-name`} className="block text-ctl font-medium text-ink">{option.name}</span>
        <span id={`${idBase}-desc`} className="mt-0.5 block text-row text-ink-2">{description}</span>
      </span>
      <span
        aria-hidden="true"
        className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border ${
          checked ? 'border-on' : 'border-edge'
        }`}
      >
        {checked && <span className="size-2 rounded-full bg-on" />}
      </span>
    </button>
  );
}

OptionRadio.propTypes = {
  option: PropTypes.shape({ key: PropTypes.string.isRequired, name: PropTypes.string.isRequired }).isRequired,
  description: PropTypes.string.isRequired,
  checked: PropTypes.bool.isRequired,
  tabbable: PropTypes.bool.isRequired,
  disabled: PropTypes.bool.isRequired,
  scopeId: PropTypes.string,
  idBase: PropTypes.string.isRequired,
  onSelect: PropTypes.func.isRequired,
  onKeyDown: PropTypes.func.isRequired,
  buttonRef: PropTypes.func.isRequired,
};

/**
 * The Start a run panel's choice of runs: one radio group over the two sections, with a roving tab stop on the chosen
 * option. The chosen option expands its scope under its radio.
 *
 * @param {object} props
 * @param {string} props.selected the chosen option's key
 * @param {(key: string) => void} props.onSelect chooses an option
 * @param {boolean} props.disabled whether a run is in flight
 * @param {object} props.coverage what a run would cover ({@code useStartRunScope})
 */
export default function StartRunOptions({ selected, onSelect, disabled, coverage }) {
  const optionRefs = useRef({});
  const headingBase = useId();
  const { tideSummary } = coverage;

  // One choice across both groups, so the roving tab stop and the arrow keys run over the flat list.
  const allOptions = START_GROUPS.flatMap((g) => g.options);
  const onOptionKeyDown = (index) => (event) => {
    const target = keyTarget(event.key, index, allOptions.length);
    if (target == null) return;
    event.preventDefault();
    const next = allOptions[target].key;
    onSelect(next);
    optionRefs.current[next]?.focus();
  };

  const renderOption = (option) => {
    const index = allOptions.indexOf(option);
    const checked = option.key === selected;
    const description = option.key === 'tide-data'
      ? tideDataDescription(tideSummary ? tideSummary.total : null)
      : option.description;
    const optionScope = checked ? scopeFor(option.key, coverage, disabled) : null;
    const scopeId = `${headingBase}-${option.key}-scope`;
    return (
      <div
        key={option.key}
        className={`rounded-lg border ${
          checked ? 'border-on/60 bg-on/5' : 'border-edge'
        }`}
      >
        <OptionRadio
          option={option}
          description={description}
          checked={checked}
          tabbable={checked}
          disabled={disabled}
          scopeId={optionScope ? scopeId : undefined}
          idBase={`${headingBase}-${option.key}`}
          onSelect={() => onSelect(option.key)}
          onKeyDown={onOptionKeyDown(index)}
          buttonRef={(node) => { optionRefs.current[option.key] = node; }}
        />
        {optionScope && (
          <div
            id={scopeId}
            role="group"
            aria-label={`${option.name} scope`}
            className="border-t border-line px-3.5 py-2.5"
            data-testid={`start-scope-${option.key}`}
          >
            {optionScope}
          </div>
        )}
      </div>
    );
  };

  return (
    <div role="radiogroup" aria-label="Run to start">
      {START_GROUPS.map((group) => {
        const headingId = `${headingBase}-${group.id}`;
        return (
          <section
            key={group.id}
            role="group"
            aria-labelledby={headingId}
            className="border-b border-line px-[18px] py-[14px] max-[639px]:px-4"
            data-testid={`start-group-${group.id}`}
          >
            <h3 id={headingId} className={`${sectionLabelClass} mb-2.5`}>{group.label}</h3>
            <div className="space-y-2">
              {group.options.map(renderOption)}
            </div>
          </section>
        );
      })}
    </div>
  );
}

StartRunOptions.propTypes = {
  selected: PropTypes.string.isRequired,
  onSelect: PropTypes.func.isRequired,
  disabled: PropTypes.bool.isRequired,
  coverage: PropTypes.shape({
    batchRegions: PropTypes.array,
    regions: PropTypes.array.isRequired,
    batchSelection: PropTypes.instanceOf(Set).isRequired,
    toggleRegion: PropTypes.func.isRequired,
    tideSummary: PropTypes.shape({ groups: PropTypes.array.isRequired, total: PropTypes.number.isRequired }),
    historySummary: PropTypes.shape({ groups: PropTypes.array.isRequired, total: PropTypes.number.isRequired }),
    locationsFailed: PropTypes.bool.isRequired,
    regionsFailed: PropTypes.bool.isRequired,
  }).isRequired,
};
