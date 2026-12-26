/**
 * Which words Coming up's sub-regions door says. What breaks if these fail: a coastal entry sells dark-sky places or
 * the reverse, or its popover takes the other subject's test ids.
 */
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ComingUpOutsideDoor from '../components/subregions/ComingUpOutsideDoor.jsx';
import {
  SUBREGIONS_COAST_HEADING, SUBREGIONS_COAST_LABEL, SUBREGIONS_DARKSKY_HEADING, SUBREGIONS_DARKSKY_LABEL,
  subregionsCoastBody, subregionsDarkskyBody,
} from '../components/shared/ProUpsell.jsx';

const COAST = {
  prefix: 'coming-up-subregions-coast-upsell',
  label: SUBREGIONS_COAST_LABEL,
  heading: SUBREGIONS_COAST_HEADING,
  body: subregionsCoastBody(3),
};
const DARK = {
  prefix: 'coming-up-subregions-darksky-upsell',
  label: SUBREGIONS_DARKSKY_LABEL,
  heading: SUBREGIONS_DARKSKY_HEADING,
  body: subregionsDarkskyBody(3),
};

describe('ComingUpOutsideDoor words', () => {
  it.each([
    ['coastal', COAST],
    ['darkSky', DARK],
    // Any subject that is not coastal reads as dark sky.
    ['somethingElse', DARK],
  ])('%s', (subject, words) => {
    render(<ComingUpOutsideDoor subject={subject} count={3} zeroPicks={false} />);
    const trigger = screen.getByTestId(`${words.prefix}-trigger`);
    expect(trigger).toHaveTextContent(words.label);
    fireEvent.click(trigger);
    expect(screen.getByTestId(`${words.prefix}-heading`)).toHaveTextContent(words.heading);
    expect(screen.getByTestId(`${words.prefix}-body`)).toHaveTextContent(words.body);
  });
});
