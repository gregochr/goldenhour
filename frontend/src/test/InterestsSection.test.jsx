import { describe, it, expect, vi } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import InterestsSection from '../components/settings/InterestsSection.jsx';

const DEFAULT = { nightSkyEvents: true, darkSkyNights: false };

describe('Settings: What do you shoot?', () => {
  it('draws the three labelled checkboxes, sunrise and sunset fixed on, and no first-visit line', () => {
    render(<InterestsSection interests={DEFAULT} onChoose={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'What do you shoot?' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Sunrise and sunset/ })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Night-sky events Aurora, meteor showers/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Dark-sky nights Milky Way/ })).not.toBeChecked();
    expect(screen.queryByText('You can change this in Settings.')).toBeNull();
  });

  it('chooses the whole pair and says it saved', async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn(() => Promise.resolve('saved'));
    render(<InterestsSection interests={DEFAULT} onChoose={onChoose} />);
    await user.click(screen.getByRole('checkbox', { name: /Dark-sky nights/ }));

    expect(onChoose).toHaveBeenCalledWith({ nightSkyEvents: true, darkSkyNights: true });
    expect(screen.getByTestId('settings-interests-status')).toHaveTextContent('Saved');
  });

  it('says a failure, and a label press toggles its box', async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn(() => Promise.resolve('failed'));
    render(<InterestsSection interests={DEFAULT} onChoose={onChoose} />);
    await user.click(screen.getByText('Night-sky events'));

    expect(onChoose).toHaveBeenCalledWith({ nightSkyEvents: false, darkSkyNights: false });
    expect(screen.getByTestId('settings-interests-error')).toHaveTextContent('Could not save what you shoot.');
  });

  it('reports only the newest press', async () => {
    const user = userEvent.setup();
    const turns = [];
    const onChoose = vi.fn(() => new Promise((resolve) => { turns.push(resolve); }));
    render(<InterestsSection interests={DEFAULT} onChoose={onChoose} />);
    await user.click(screen.getByRole('checkbox', { name: /Dark-sky nights/ }));
    await user.click(screen.getByRole('checkbox', { name: /Night-sky events/ }));

    await act(async () => { turns[0]('failed'); });
    expect(screen.queryByTestId('settings-interests-error')).toBeNull();
    expect(screen.getByTestId('settings-interests-status')).toHaveTextContent('Saving…');
    await act(async () => { turns[1]('saved'); });
    expect(screen.getByTestId('settings-interests-status')).toHaveTextContent('Saved');
  });
});
