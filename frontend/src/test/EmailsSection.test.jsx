import { createRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import EmailsSection from '../components/settings/EmailsSection.jsx';

const draw = (props = {}) => {
  const boxRef = createRef();
  const onChange = vi.fn();
  const result = render(
    <EmailsSection
      boxRef={boxRef}
      checked={false}
      saving={false}
      saved={false}
      failed={false}
      errorId="err"
      onChange={onChange}
      {...props}
    />,
  );
  return { ...result, boxRef, onChange };
};
const box = () => screen.getByRole('checkbox', { name: 'Send me occasional emails about new features and photography tips' });
const status = () => screen.getByTestId('settings-marketing-status');

describe('EmailsSection', () => {
  it('draws the heading, the wording and an idle, unticked box', () => {
    const { boxRef, container } = draw();
    expect(screen.getByRole('heading', { level: 3, name: 'Emails' })).toBeInTheDocument();
    expect(screen.getByText('We only send account emails otherwise.')).toHaveClass('text-ink-3');
    expect(container.firstChild).toBe(screen.getByTestId('settings-marketing-section'));
    expect(boxRef.current).toBe(box());
    expect(box()).not.toBeChecked();
    expect(box()).toBeEnabled();
    expect(box()).not.toHaveAttribute('aria-describedby');
    expect(status()).toHaveTextContent('');
    expect(status()).toHaveAttribute('aria-live', 'polite');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('ticks the box when consented and reports a change', () => {
    const { onChange } = draw({ checked: true });
    expect(box()).toBeChecked();
    fireEvent.click(box());
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Saving…', { saving: true }],
    ['Saving…', { saving: true, saved: true }],
    ['Saved', { saved: true }],
  ])('says %s', (text, props) => {
    draw(props);
    expect(status()).toHaveTextContent(text);
  });

  it('is disabled while saving', () => {
    draw({ saving: true });
    expect(box()).toBeDisabled();
  });

  it('announces a failure and describes the box with it', () => {
    draw({ failed: true });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Could not save the email preference. Try again.');
    expect(alert).toHaveClass('text-danger');
    expect(alert).toHaveAttribute('id', 'err');
    expect(box()).toHaveAttribute('aria-describedby', 'err');
  });
});
