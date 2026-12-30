/** The four sections of an access note (access-notes-plan D3), in their fixed order. */
export const NOTE_SECTIONS = [
  { field: 'beforeText', label: 'Before you set off' },
  { field: 'parkingText', label: 'Parking' },
  { field: 'otherHoursText', label: 'Outside those hours' },
  { field: 'tideText', label: 'Tide' },
];

/**
 * @param {?object} note the note as read: null when there is none, undefined while it is not known
 * @returns {?string} the words of the card's signpost to the note, or null for no signpost
 */
export function noteSignpost(note) {
  if (!note) return null;
  return note.beforeText ? NOTE_SECTIONS[0].label : 'Getting there';
}

/**
 * @param {?object} note the stored note, or null when there is none
 * @returns {object} the form's fields, every one a string
 */
export function noteDraft(note) {
  const draft = { source: note?.source ?? '', checkedOn: note?.checkedOn ?? '' };
  NOTE_SECTIONS.forEach(({ field }) => { draft[field] = note?.[field] ?? ''; });
  return draft;
}

/** @returns {object} the draft as the server takes it: an empty date is none */
export function notePayload(draft) {
  return { ...draft, checkedOn: draft.checkedOn || null };
}
