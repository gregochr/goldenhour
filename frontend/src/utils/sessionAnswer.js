/** What a reader is told when no usable answer came back from the server. */
export const UNREACHABLE_MESSAGE = 'We couldn\'t reach PhotoCast. Please try again.';

/**
 * The failure for a success answer that holds no session: an empty body, or a proxy's or portal's HTML
 * page. Shaped like a server refusal, so the forms show its sentence as they show the server's.
 */
export function noSessionError() {
  return Object.assign(new Error(UNREACHABLE_MESSAGE), {
    response: { status: 200, data: { error: UNREACHABLE_MESSAGE } },
  });
}

/** Throws unless an auth answer holds an access token, so that nothing is stored from one that does not. */
export function requireSession(data) {
  if (!data?.accessToken) throw noSessionError();
}
