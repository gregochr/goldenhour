import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { GuideProvider, useGuide } from '../context/GuideContext.jsx';
import { GUIDE_ORIGIN } from '../utils/guide.js';
import { installViewport, resetViewport } from './askViewport.js';

/**
 * G3 review 1: a sheet over another stacked dialog is already two layers deep, but that dialog is stacked
 * (inert, no aria-modal), so a count of aria-modal dialogs alone saw one. What breaks if this fails: the guide
 * opens as a third layer, or closes the reader's sheet to make room.
 */
function GuideDoor() {
  const { openGuide } = useGuide();
  return (
    <button type="button" data-testid="door" onClick={() => openGuide('reading-the-forecast', '#fiery')}>
      ?
    </button>
  );
}

beforeEach(() => installViewport(1280));
afterEach(() => { resetViewport(); vi.restoreAllMocks(); });

describe('the guide over a sheet that is itself over another stacked dialog', () => {
  it('opens the full page in a new tab and mounts no third layer, leaving both open', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(
      <GuideProvider activeScreen="plan">
        {/* A stacked dialog under the sheet: stacked, so inert with no aria-modal. */}
        <div role="dialog" aria-label="Stacked dialog" inert data-testid="popup" />
        <div role="dialog" aria-modal="true" aria-label="Sheet" data-testid="sheet">
          <GuideDoor />
        </div>
      </GuideProvider>,
    );
    fireEvent.click(screen.getByTestId('door'));
    expect(open).toHaveBeenCalledWith(
      `${GUIDE_ORIGIN}/guide/reading-the-forecast.html#fiery`, '_blank', 'noopener,noreferrer',
    );
    expect(screen.queryByRole('dialog', { name: 'PhotoCast guide' })).toBeNull();
    expect(screen.queryByTestId('guide-dock')).toBeNull();
    expect(screen.getByTestId('popup')).toBeInTheDocument();
    expect(screen.getByTestId('sheet')).toBeInTheDocument();
  });
});
