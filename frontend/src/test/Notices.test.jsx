/** The late refusals: one alert each, and a Dismiss that leaves focus somewhere. */
import { describe, it, expect } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Notices from '../components/shared/Notices.jsx';

function Page({ start }) {
  const [names, setNames] = useState(start);
  return (
    <div>
      <Notices
        notices={names.map((name) => ({
          key: name, about: name, message: `${name} failed`,
          onDismiss: () => setNames((all) => all.filter((other) => other !== name)),
        }))}
        testId="note"
      />
      <h2>Locations</h2>
    </div>
  );
}

const dismissOf = (name) => screen.getByRole('button', { name: `Dismiss the message about ${name}` });

describe('Notices', () => {
  it('says each in its own alert', () => {
    render(<Page start={['Ash', 'Birk']} />);
    expect(screen.getAllByRole('alert').map((node) => node.textContent)).toEqual(['Ash failed', 'Birk failed']);
  });

  it.each([
    ['the next one', ['Ash', 'Birk'], 'Ash', () => dismissOf('Birk')],
    ['the one before, from the last', ['Ash', 'Birk'], 'Birk', () => dismissOf('Ash')],
    ['the heading, from the only one', ['Ash'], 'Ash', () => screen.getByRole('heading', { name: 'Locations' })],
  ])('drops the one dismissed and moves focus to %s', (_, start, name, target) => {
    render(<Page start={start} />);
    dismissOf(name).focus();
    fireEvent.click(dismissOf(name));
    expect(screen.queryByText(`${name} failed`)).not.toBeInTheDocument();
    expect(document.activeElement).toBe(target());
  });
});
