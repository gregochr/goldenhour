/** The shared reading of a refused add or edit save. */
import { describe, it, expect } from 'vitest';
import { locationSaveFailure } from '../utils/locationEdit.js';

const refusal = (status, code, error = 'Why.') => ({ message: 'm', response: { status, data: { code, error } } });

describe('locationSaveFailure', () => {
  it.each([
    ['the server\'s sentence', refusal(409, 'X'), { message: 'Why.', noRoute: false }],
    ['a 422 NO_ROAD_ROUTE', refusal(422, 'NO_ROAD_ROUTE'), { message: 'Why.', noRoute: true }],
    ['another 422', refusal(422, 'OTHER'), { message: 'Why.', noRoute: false }],
    ['that code on a 400', refusal(400, 'NO_ROAD_ROUTE'), { message: 'Why.', noRoute: false }],
    ['the error\'s own message', new Error('Network Error'), { message: 'Network Error', noRoute: false }],
    ['a 422 with no body', { response: { status: 422 }, message: 'm' }, { message: 'm', noRoute: false }],
    ['nothing to say', {}, { message: 'Failed to save location.', noRoute: false }],
  ])('reads %s', (_name, err, expected) => {
    expect(locationSaveFailure(err)).toStrictEqual(expected);
  });
});
