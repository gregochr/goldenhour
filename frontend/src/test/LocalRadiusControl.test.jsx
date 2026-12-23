import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import LocalRadiusControl from '../components/settings/LocalRadiusControl.jsx';

const draw = (over = {}) => {
  const props = {
    isPro: true,
    hasHome: true,
    radius: 30,
    saving: false,
    failed: false,
    setRadius: vi.fn(),
    onCommit: vi.fn(),
    saveOnLeave: vi.fn(),
    ...over,
  };
  render(<LocalRadiusControl {...props} />);
  return props;
};
const slider = () => screen.getByTestId('settings-radius-slider');
const NO_HOME = 'Set a home postcode first — the radius is measured from it.';

describe('LocalRadiusControl', () => {
  it('names the slider by the label and describes it by the hint', () => {
    draw();
    expect(slider()).toHaveAccessibleName('Local radius');
    expect(slider()).toHaveAccessibleDescription('How far counts as close to home.');
    expect(slider()).toHaveValue('30');
    expect(slider()).toBeEnabled();
    expect(screen.getByTestId('settings-radius-value')).toHaveTextContent('30 miles');
    expect(screen.getByTestId('settings-radius-status')).toHaveTextContent('');
    expect(screen.queryByText(NO_HOME)).not.toBeInTheDocument();
    expect(screen.queryByTestId('settings-radius-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('settings-local-radius')).not.toHaveClass('opacity-45');
  });

  it('shows the 22-mile default for a radius never chosen', () => {
    draw({ radius: null });
    expect(slider()).toHaveValue('22');
    expect(screen.getByTestId('settings-radius-value')).toHaveTextContent('22 miles');
  });

  it('reports a drag, commits on release and hands the leave writer over on blur', () => {
    const props = draw();
    fireEvent.change(slider(), { target: { value: '34' } });
    expect(props.setRadius).toHaveBeenCalledExactlyOnceWith(34);
    expect(props.onCommit).not.toHaveBeenCalled();
    // The input is controlled, so it is back at the radius it was given.
    fireEvent.mouseUp(slider());
    fireEvent.touchEnd(slider());
    fireEvent.keyUp(slider(), { key: 'ArrowRight' });
    expect(props.onCommit.mock.calls).toEqual([[30], [30], [30]]);
    fireEvent.blur(slider());
    expect(props.onCommit).toHaveBeenLastCalledWith(30, props.saveOnLeave);
  });

  it('commits nothing for a key that does not move the slider', () => {
    const props = draw();
    fireEvent.keyUp(slider(), { key: 'Tab' });
    expect(props.onCommit).not.toHaveBeenCalled();
  });

  it('says Saving… without disabling the slider', () => {
    draw({ saving: true });
    expect(screen.getByTestId('settings-radius-status')).toHaveTextContent('Saving…');
    expect(slider()).toBeEnabled();
  });

  it('says a save failed', () => {
    draw({ failed: true });
    expect(screen.getByTestId('settings-radius-error')).toHaveTextContent('Could not save the radius. Try again.');
  });

  it('with no home: disabled, and says why', () => {
    draw({ hasHome: false });
    expect(slider()).toBeDisabled();
    expect(screen.getByText(NO_HOME)).toBeInTheDocument();
  });

  it('for a Lite reader: disabled and greyed', () => {
    draw({ isPro: false });
    expect(slider()).toBeDisabled();
    expect(screen.getByTestId('settings-local-radius')).toHaveClass('opacity-45', 'pointer-events-none');
  });
});
