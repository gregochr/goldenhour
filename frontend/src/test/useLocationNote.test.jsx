/**
 * The note hook's shared version (access-notes-plan A1): a write in one reader makes every other mounted reader of the
 * notes ask again, while the writer keeps the server's answer.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import useLocationNote from '../hooks/useLocationNote.js';
import useLocationNoteWrites from '../hooks/useLocationNoteWrites.js';
import { deferred } from './locationHookKit.js';

vi.mock('../api/locationNotesApi', async () => (await import('./locationManagementMocks.js')).locationNotesApiMock());

import { fetchLocationNote, saveLocationNote, removeLocationNote } from '../api/locationNotesApi';

beforeEach(() => vi.clearAllMocks());

describe('useLocationNote', () => {
  it('asks nothing until it is given a location', () => {
    const { result } = renderHook(() => useLocationNote(null));

    expect(fetchLocationNote).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.note).toBeUndefined();
  });

  it('makes another reader of the note ask again after a save and after a removal', async () => {
    fetchLocationNote.mockResolvedValue({ parkingText: 'Old' });
    const writer = renderHook(() => useLocationNote(7));
    const reader = renderHook(() => useLocationNote(7));
    await waitFor(() => expect(reader.result.current.note).toEqual({ parkingText: 'Old' }));
    await waitFor(() => expect(writer.result.current.note).toEqual({ parkingText: 'Old' }));
    fetchLocationNote.mockClear();
    saveLocationNote.mockResolvedValue({ parkingText: 'New' });
    fetchLocationNote.mockResolvedValue({ parkingText: 'New' });

    await act(async () => { await writer.result.current.save({ parkingText: 'New' }); });

    expect(writer.result.current.note).toEqual({ parkingText: 'New' });
    await waitFor(() => expect(reader.result.current.note).toEqual({ parkingText: 'New' }));
    expect(fetchLocationNote).toHaveBeenCalledTimes(1);

    removeLocationNote.mockResolvedValue(undefined);
    fetchLocationNote.mockResolvedValue(null);
    await act(async () => { await writer.result.current.remove(); });

    expect(writer.result.current.note).toBeNull();
    await waitFor(() => expect(reader.result.current.note).toBeNull());
  });

  it('a failed re-read is a failure, never "no note"', async () => {
    fetchLocationNote.mockResolvedValue({ parkingText: 'Old' });
    const writer = renderHook(() => useLocationNote(8));
    const reader = renderHook(() => useLocationNote(8));
    await waitFor(() => expect(reader.result.current.note).toEqual({ parkingText: 'Old' }));
    await waitFor(() => expect(writer.result.current.note).toEqual({ parkingText: 'Old' }));
    saveLocationNote.mockResolvedValue({ parkingText: 'New' });
    fetchLocationNote.mockRejectedValue(new Error('down'));

    await act(async () => { await writer.result.current.save({}); });

    await waitFor(() => expect(reader.result.current.failed).toBe(true));
    expect(reader.result.current.note).toBeUndefined();
  });

  it('reads an earlier location again after another one failed to load', async () => {
    fetchLocationNote.mockImplementation((id) => (
      id === 1 ? Promise.resolve({ parkingText: 'One' }) : Promise.reject(new Error('down'))
    ));
    const { result, rerender } = renderHook(({ id }) => useLocationNote(id), { initialProps: { id: 1 } });
    await waitFor(() => expect(result.current.note).toEqual({ parkingText: 'One' }));
    rerender({ id: 2 });
    await waitFor(() => expect(result.current.failed).toBe(true));

    rerender({ id: 1 });

    await waitFor(() => expect(result.current.note).toEqual({ parkingText: 'One' }));
    expect(result.current.failed).toBe(false);
  });

  it('ignores a failure that lands for a place no longer asked for', async () => {
    const slow = deferred();
    fetchLocationNote.mockImplementation((id) => (id === 1 ? slow.promise : Promise.resolve(null)));
    const { result, rerender } = renderHook(({ id }) => useLocationNote(id), { initialProps: { id: 1 } });
    rerender({ id: 2 });
    await waitFor(() => expect(result.current.note).toBeNull());

    await act(async () => { slow.reject(new Error('late')); });

    expect(result.current.failed).toBe(false);
    expect(result.current.note).toBeNull();
  });

  it('a save that lands after the place changed does not put its note on the new place', async () => {
    const held = deferred();
    saveLocationNote.mockReturnValue(held.promise);
    fetchLocationNote.mockResolvedValue(null);
    const { result, rerender } = renderHook(({ id }) => useLocationNote(id), { initialProps: { id: 3 } });
    await waitFor(() => expect(result.current.note).toBeNull());
    let pending;
    act(() => { pending = result.current.save({}); });
    rerender({ id: 4 });
    await waitFor(() => expect(result.current.note).toBeNull());

    await act(async () => { held.resolve({ parkingText: 'Three' }); await pending; });

    expect(result.current.note).toBeNull();
  });

  it('a refused save changes nothing and makes nobody ask again', async () => {
    fetchLocationNote.mockResolvedValue(null);
    const { result } = renderHook(() => useLocationNote(9));
    await waitFor(() => expect(result.current.note).toBeNull());
    fetchLocationNote.mockClear();
    saveLocationNote.mockRejectedValue(new Error('no'));

    await act(async () => { await expect(result.current.save({})).rejects.toThrow('no'); });

    expect(result.current.note).toBeNull();
    expect(fetchLocationNote).not.toHaveBeenCalled();
  });
});

describe('useLocationNoteWrites', () => {
  it('sends once for two presses in the same tick', async () => {
    const held = deferred();
    const read = { save: vi.fn(() => held.promise), remove: vi.fn() };
    const { result } = renderHook(() => useLocationNoteWrites({
      location: { id: 1, name: 'Example Farm' }, editing: true, read, onEditEnd: () => {},
    }));

    await act(async () => {
      result.current.save({ checkedOn: '' });
      result.current.save({ checkedOn: '' });
    });

    expect(read.save).toHaveBeenCalledTimes(1);
    expect(read.save).toHaveBeenCalledWith({ checkedOn: null });
    await act(async () => { held.resolve({}); });
  });
});
