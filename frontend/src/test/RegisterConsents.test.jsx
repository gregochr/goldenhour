import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import RegisterConsents from '../components/register/RegisterConsents.jsx';

const draw = (over = {}) => {
  const props = {
    termsAccepted: false, setTermsAccepted: vi.fn(), marketingOptIn: false, setMarketingOptIn: vi.fn(),
    loading: false, ...over,
  };
  render(<RegisterConsents {...props} />);
  return props;
};
const terms = () => screen.getByTestId('reg-terms-accepted');
const marketing = () => screen.getByTestId('reg-marketing-opt-in');

describe('RegisterConsents', () => {
  it('draws both ticks as given, and reports a press on either', () => {
    const props = draw();

    [terms(), marketing()].forEach((tick) => expect(tick).not.toHaveAttribute('aria-disabled'));
    fireEvent.click(terms());
    fireEvent.click(marketing());

    expect(props.setTermsAccepted).toHaveBeenCalledWith(true);
    expect(props.setMarketingOptIn).toHaveBeenCalledWith(true);
  });

  it('shows the ticks as ticked', () => {
    draw({ termsAccepted: true, marketingOptIn: true });

    expect(terms()).toBeChecked();
    expect(marketing()).toBeChecked();
  });

  it('refuses a press while the request is out, without disabling the tick', () => {
    const props = draw({ loading: true });

    fireEvent.click(terms());
    fireEvent.click(marketing());

    expect(props.setTermsAccepted).not.toHaveBeenCalled();
    expect(props.setMarketingOptIn).not.toHaveBeenCalled();
    [terms(), marketing()].forEach((tick) => {
      expect(tick).toHaveAttribute('aria-disabled', 'true');
      expect(tick).toBeEnabled();
    });
  });

  it.each([
    ['Terms & Conditions', 'https://photocast.online/terms.html'],
    ['Privacy Policy', 'https://photocast.online/privacy.html'],
  ])('sends %s to its own page, in a new tab that cannot reach back', (name, href) => {
    draw();

    const link = screen.getByRole('link', { name });
    expect(link).toHaveAttribute('href', href);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('names each tick with its whole sentence, no two words run together', () => {
    draw();

    expect(terms()).toHaveAccessibleName('I agree to the Terms & Conditions and Privacy Policy');
    expect(marketing()).toHaveAccessibleName('Send me occasional emails about new features and photography tips');
  });
});
