import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import GuideLink, { targetValidator } from '../../components/guide/GuideLink.jsx';
import AskDock from '../../components/ask/AskDock.jsx';
import AskSheet from '../../components/ask/AskSheet.jsx';
import { mockOpenGuide } from '../guideContextMock.js';

vi.mock('../../context/GuideContext.jsx', async () => (await import('../guideContextMock.js')).guideContextMock);
vi.mock('../../context/AskContext.jsx', () => ({ useAsk: () => ({ typedDisabled: false }) }));
vi.mock('../../components/ask/AskConversation.jsx', () => ({ default: () => null }));
vi.mock('../../components/ask/AskInputRow.jsx', () => ({ default: () => null }));
vi.mock('../../components/ask/AskClearAnswer.jsx', () => ({ default: () => null }));
vi.mock('../../hooks/useStickyViewportFill.js', () => ({ default: () => {} }));
vi.mock('../../components/BottomSheet.jsx', () => ({
  default: ({ header, children }) => <div role="dialog" aria-label="Ask PhotoCast">{header}{children}</div>,
}));

beforeEach(() => mockOpenGuide.mockClear());

describe('GuideLink size and page', () => {
  it('is the default 24 px door unless asked for compact', () => {
    const { rerender } = render(<GuideLink section="lens" label="L" />);
    expect(screen.getByTestId('guide-link')).toHaveClass('wf-guide-link');
    expect(screen.getByTestId('guide-link')).not.toHaveClass('wf-guide-link--compact');
    rerender(<GuideLink section="lens" label="L" size="compact" className="mine" />);
    expect(screen.getByTestId('guide-link')).toHaveClass('wf-guide-link', 'wf-guide-link--compact', 'mine');
  });

  it('opens a bare page when given a page and no section', () => {
    render(<GuideLink page="ask-photocast" label="Guide for Ask PhotoCast" testId="d" />);
    fireEvent.click(screen.getByRole('button', { name: 'Guide for Ask PhotoCast' }));
    expect(mockOpenGuide).toHaveBeenCalledWith('ask-photocast', '', expect.any(Object));
  });

  it('opens nothing for a page that is not in GUIDE_PAGES', () => {
    render(<GuideLink page="nope" label="L" />);
    fireEvent.click(screen.getByTestId('guide-link'));
    expect(mockOpenGuide).not.toHaveBeenCalled();
  });

  it('the target validator wants a section or a page', () => {
    const check = (props) => targetValidator(props, 'section', 'GuideLink');
    expect(check({ section: 'lens' })).toBeNull();
    expect(check({ page: 'ask-photocast' })).toBeNull();
    expect(check({}).message).toContain('needs a `section` or a `page`');
  });
});

describe('Ask\'s own ? is a GuideLink', () => {
  it('the dock\'s opens the Ask page, does not bubble and sits before the close', () => {
    const onOuter = vi.fn();
    render(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div onClick={onOuter}>
        <AskDock
          band="wide"
          sticky={false}
          inert={false}
          view="plan"
          viewLabel="Plan"
          contextLabel="on Plan"
          inputRef={{ current: null }}
          onClose={() => {}}
          fallbackFocus={() => null}
        />
      </div>,
    );
    const help = screen.getByRole('button', { name: 'Guide for Ask PhotoCast' });
    expect(help).toHaveAttribute('data-testid', 'ask-dock-guide');
    expect(help).toHaveClass('wf-guide-link');
    expect(help.nextElementSibling).toBe(screen.getByTestId('ask-dock-close'));
    fireEvent.click(help);
    expect(mockOpenGuide).toHaveBeenCalledWith('ask-photocast', '', expect.any(Object));
    expect(onOuter).not.toHaveBeenCalled();
  });

  it('the sheet\'s opens the Ask page and does not bubble', () => {
    const onOuter = vi.fn();
    render(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div onClick={onOuter}>
        <AskSheet open onClose={() => {}} view="plan" viewLabel="Plan" />
      </div>,
    );
    const help = screen.getByRole('button', { name: 'Guide for Ask PhotoCast' });
    expect(help).toHaveAttribute('data-testid', 'ask-sheet-guide');
    fireEvent.click(help);
    expect(mockOpenGuide).toHaveBeenCalledWith('ask-photocast', '', expect.any(Object));
    expect(onOuter).not.toHaveBeenCalled();
  });
});
