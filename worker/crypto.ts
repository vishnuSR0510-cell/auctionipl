// Secrets and identifiers. Uses only the Web Crypto API, available in Workers, browsers and Node 20+.

import { cryptoRandomInt } from '../shared/catalog';
import { ROOM_ID_ALPHABET, ROOM_ID_LENGTH } from '../shared/protocol';

interface WebCrypto {
  getRandomValues<T extends Uint8Array>(a: T): T;
  subtle: { digest(algorithm: 'SHA-256', data: Uint8Array): Promise<ArrayBuffer> };
}
const webCrypto = () => (globalThis as unknown as { crypto: WebCrypto }).crypto;

/** Unbiased random room id, e.g. "K7MPQ2HXRA". */
export function generateRoomId(): string {
  let id = '';
  for (let i = 0; i < ROOM_ID_LENGTH; i++) id += ROOM_ID_ALPHABET[cryptoRandomInt(ROOM_ID_ALPHABET.length)];
  return id;
}

/** 256-bit random session token, base64url without padding (43 characters). Shown only to its owner. */
export function generateSessionToken(): string {
  const bytes = webCrypto().getRandomValues(new Uint8Array(32));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Hex SHA-256 of a token. Only this hash is stored, so a storage leak does not reveal usable tokens. */
export async function hashToken(token: string): Promise<string> {
  const digest = await webCrypto().subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compare two strings without returning early on the first difference. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
