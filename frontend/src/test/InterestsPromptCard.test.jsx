import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import InterestsPromptCard from '../components/auth/InterestsPromptCard.jsx';
import { saveInterests } from '../api/settingsApi.js';

vi.mock('../api/settingsApi.js', () => ({ saveInterests: vi.fn() }));

const DEFAULT = { nightSkyEvents: true, darkSkyNights: false };

describe('InterestsPromptCard', () => {
  it('saves and closes with nobody listening for the answer: the request is still sent', async () => {
    const user = userEvent.setup();
    saveInterests.mockResolvedValue({});
    const onDone = vi.fn();
    render(<InterestsPromptCard initialInterests={DEFAULT} onDone={onDone} onNotNow={vi.fn()} />);
    await user.click(screen.getByTestId('prompt-primary'));

    expect(saveInterests).toHaveBeenCalledWith(DEFAULT);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
