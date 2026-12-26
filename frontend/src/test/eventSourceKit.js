/** The scripted `fetch` and streams the `createEventSource` suites drive the reader with. */
import { vi } from 'vitest';
import createEventSourceUntracked from '../utils/createEventSource.js';

export const encoder = new TextEncoder();

/**
 * One scripted server response. `push` and `end` feed the body the way a socket would, so a test controls exactly
 * where the chunk boundaries fall.
 */
export function openStream({ status = 200, contentType = 'text/event-stream; charset=utf-8' } = {}) {
  let controller;
  const body = new ReadableStream({
    start(c) {
      controller = c;
    },
  });
  const response = new Response(status === 204 ? null : body, {
    status,
    headers: contentType ? { 'Content-Type': contentType } : {},
  });
  return {
    response,
    // Browsers error the body with an AbortError when the request's signal aborts.
    attach: (signal) => {
      signal.addEventListener('abort', () => {
        try {
          controller.error(new DOMException('aborted', 'AbortError'));
        } catch {
          // already closed
        }
      });
    },
    push: (chunk) => controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk),
    end: () => controller.close(),
    fail: (error) => controller.error(error),
  };
}

/** Lets the awaits inside the connection (fetch, each read) run to completion on the fake clock. */
export async function settle() {
  await vi.advanceTimersByTimeAsync(0);
}

const openConnections = [];

/**
 * `createEventSource`, remembering each cleanup so {@link closeConnections} can run it. The cleanup is the only handle
 * on a connection's retry timer and its visibility listeners: calling the import directly opens a connection nothing
 * will close.
 */
export function createEventSource(...args) {
  const close = createEventSourceUntracked(...args);
  openConnections.push(close);
  return close;
}

/** Closes every connection opened since the last call. */
export function closeConnections() {
  for (const close of openConnections.splice(0)) close();
}

/**
 * Stubs `fetch` and `localStorage`. Each fetch takes the next response queued on `scripted`; one beyond the queue is a
 * connection that never answers, until aborted.
 *
 * @returns {{fetchMock: Function, scripted: Array<object>}}
 */
export function stubScriptedFetch() {
  const scripted = [];
  const fetchMock = vi.fn((requestUrl, requestInit) => {
    const next = scripted.shift();
    if (next) {
      next.attach?.(requestInit.signal);
      return Promise.resolve(next.response);
    }
    return new Promise((resolve, reject) => {
      requestInit.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('localStorage', { getItem: vi.fn(() => 'test-token') });
  return { fetchMock, scripted };
}
