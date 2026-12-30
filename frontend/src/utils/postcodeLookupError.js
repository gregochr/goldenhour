/**
 * What a failed typed postcode lookup says. Only a 400 is the server refusing the postcode (it does not know it, or
 * cannot take it); a 502, a timeout or no connection says nothing about what was typed, so the field is not marked.
 *
 * @param {object} error what the lookup rejected with
 * @returns {{message: string, refused: boolean}} {@code refused} marks the field
 */
export function postcodeLookupFailure(error) {
  return error?.response?.status === 400
    ? { message: 'Invalid postcode', refused: true }
    : { message: "Couldn't look that up. Try again.", refused: false };
}
