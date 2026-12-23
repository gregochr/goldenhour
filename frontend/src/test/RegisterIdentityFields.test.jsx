import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import RegisterIdentityFields from '../components/register/RegisterIdentityFields.jsx';

const draw = (over = {}) => {
  const props = {
    email: '', setEmail: vi.fn(), emailValid: false, username: '', setUsername: vi.fn(), usernameValid: false,
    loading: false, ...over,
  };
  render(<RegisterIdentityFields {...props} />);
  return props;
};

describe('RegisterIdentityFields', () => {
  it('draws two labelled, required fields that report what is typed', () => {
    const props = draw();

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'alice' } });

    expect(props.setEmail).toHaveBeenCalledWith('a@b.co');
    expect(props.setUsername).toHaveBeenCalledWith('alice');
    expect(screen.getByLabelText('Email')).toBeRequired();
    expect(screen.getByLabelText('Username')).toBeRequired();
  });

  it('says nothing is wrong with an empty field', () => {
    draw();

    expect(screen.getByLabelText('Email')).not.toHaveClass('field-error');
    expect(screen.getByLabelText('Username')).not.toHaveClass('field-error');
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription("We'll send a link to confirm it.");
  });

  it('marks a typed value that does not pass', () => {
    draw({ email: 'nope', username: 'x' });

    expect(screen.getByLabelText('Email')).toHaveClass('field-error');
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Please enter a valid email address');
    expect(screen.getByLabelText('Username')).toHaveClass('field-error');
    expect(screen.getByLabelText('Username')).toHaveAccessibleDescription('3–30 letters, numbers, - or _');
    expect(screen.getByText('3–30 letters, numbers, - or _')).toHaveClass('text-danger');
  });

  it('leaves a value that passes unmarked', () => {
    draw({ email: 'a@b.co', emailValid: true, username: 'alice', usernameValid: true });

    expect(screen.getByLabelText('Email')).not.toHaveClass('field-error');
    expect(screen.getByLabelText('Username')).not.toHaveClass('field-error');
    expect(screen.getByText('3–30 letters, numbers, - or _')).toHaveClass('text-ink-2');
  });

  it('is read-only, never disabled, while the request is out', () => {
    draw({ loading: true });

    ['Email', 'Username'].forEach((name) => {
      expect(screen.getByLabelText(name)).toHaveAttribute('readonly');
      expect(screen.getByLabelText(name)).toBeEnabled();
    });
  });
});
