import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  AlertLine,
  CronField,
  EditActions,
  RuleFields,
  SwitchSummary,
} from '../components/SolarScheduleControlsParts.jsx';

describe('RuleFields', () => {
  const props = { idPrefix: 'p', event: 'SUNSET', offset: '45', onEvent: vi.fn(), onOffset: vi.fn(), offsetError: null };

  it('shows the offset and event as given and no alert without an error', () => {
    render(<RuleFields {...props} />);
    expect(screen.getByRole('textbox', { name: /Minutes before the event/ })).toHaveValue('45');
    expect(screen.getByRole('combobox', { name: /Solar event/ })).toHaveValue('SUNSET');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('textbox', { name: /Minutes before the event/ })).toHaveAttribute('aria-invalid', 'false');
  });

  it('marks the offset invalid and describes it by the alert when there is an error', () => {
    render(<RuleFields {...props} offsetError="Bad" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Bad');
    expect(screen.getByRole('textbox', { name: /Minutes before the event/ })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('textbox', { name: /Minutes before the event/ })).toHaveAttribute('aria-describedby', 'p-offset-error');
  });

  it('reports the typed offset and the chosen event', async () => {
    const onEvent = vi.fn();
    const onOffset = vi.fn();
    render(<RuleFields {...props} offset="" onEvent={onEvent} onOffset={onOffset} />);
    await userEvent.type(screen.getByRole('textbox', { name: /Minutes before the event/ }), '7');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Solar event/ }), 'SUNRISE');
    expect(onOffset).toHaveBeenCalledWith('7');
    expect(onEvent).toHaveBeenCalledWith('SUNRISE');
  });
});

describe('SwitchSummary', () => {
  it('shows before and after and the sun-relative note', () => {
    render(<SwitchSummary before="B" after="A" toCron={false} />);
    expect(screen.getByTestId('switch-before')).toHaveTextContent(/^B$/);
    expect(screen.getByTestId('switch-after')).toHaveTextContent(/^A$/);
    expect(screen.getByText('Switching back to a fixed time later drops this rule; the stored cron then runs the job.')).toBeInTheDocument();
  });

  it('shows the fixed-time note when switching back', () => {
    render(<SwitchSummary before="B" after="A" toCron />);
    expect(
      screen.getByText(/^Switching back to a fixed time drops the sun-relative rule\./),
    ).toBeInTheDocument();
  });
});

describe('AlertLine', () => {
  it('renders the message as an alert', () => {
    render(<AlertLine testId="x" text="Oops" />);
    expect(screen.getByRole('alert')).toHaveTextContent(/^Oops$/);
    expect(screen.getByTestId('x')).toBe(screen.getByRole('alert'));
  });
});

describe('CronField', () => {
  it('shows the cron, reports edits and honours disabled', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<CronField jobKey="j" cron="" disabled={false} onChange={onChange} />);
    await userEvent.type(screen.getByRole('textbox', { name: /Fallback cron \(UTC\)/ }), 'x');
    expect(onChange).toHaveBeenCalledWith('x');
    rerender(<CronField jobKey="j" cron="0 0 6 * * *" disabled onChange={onChange} />);
    expect(screen.getByRole('textbox', { name: /Fallback cron \(UTC\)/ })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: /Fallback cron \(UTC\)/ })).toHaveValue('0 0 6 * * *');
  });
});

describe('EditActions', () => {
  it('fires Save and Cancel and disables Save when told to', async () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    const { rerender } = render(<EditActions jobKey="j" saveDisabled={false} onSave={onSave} onCancel={onCancel} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    rerender(<EditActions jobKey="j" saveDisabled onSave={onSave} onCancel={onCancel} />);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
