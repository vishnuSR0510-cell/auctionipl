// Form validation for the multiplayer screens. Uses the exact rules the server applies (shared/protocol.ts),
// only rewording the messages for each field. The server still re-validates every request.

import { cleanName, normaliseRoomId, ROOM_ID_LENGTH } from '../../shared/protocol';

/** Error text for a name field, or undefined when valid. */
export function nameError(value: string, max: number, label: string, emptyMessage: string): string | undefined {
  const r = cleanName(value, max);
  if (r.ok) return undefined;
  return value.trim() === '' ? emptyMessage : `${r.error.message.replace(/^Name/, label)}.`;
}

/** Error text for a room ID typed by a person, or undefined when valid. */
export function roomIdError(value: string): string | undefined {
  if (value.trim() === '') return 'Enter the room ID the host shared with you.';
  if (!normaliseRoomId(value)) return `Room IDs are ${ROOM_ID_LENGTH} letters and numbers, for example K7MPQ2HXRA.`;
  return undefined;
}
