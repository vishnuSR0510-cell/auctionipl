// Error codes shared by the Worker, the room Durable Object and the browser client.
// The server is the only authority: it returns these codes; the client only displays them.

export const ErrorCode = {
  // Message / protocol
  INVALID_MESSAGE: 'INVALID_MESSAGE',
  MESSAGE_TOO_LARGE: 'MESSAGE_TOO_LARGE',
  UNKNOWN_MESSAGE_TYPE: 'UNKNOWN_MESSAGE_TYPE',
  PROTOCOL_MISMATCH: 'PROTOCOL_MISMATCH',
  DATASET_MISMATCH: 'DATASET_MISMATCH',

  // Rooms and seats
  ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
  ROOM_FULL: 'ROOM_FULL',
  ROOM_NOT_JOINABLE: 'ROOM_NOT_JOINABLE',
  /** Internal: a freshly generated room id collided with an existing room. The Worker retries with a new id. */
  ROOM_EXISTS: 'ROOM_EXISTS',
  NAME_TAKEN: 'NAME_TAKEN',
  INVALID_SESSION: 'INVALID_SESSION',
  NOT_HOST: 'NOT_HOST',
  NOT_ORIGINAL_HOST: 'NOT_ORIGINAL_HOST',

  // Lifecycle
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  WRONG_STAGE: 'WRONG_STAGE',
  NOT_ENOUGH_PARTICIPANTS: 'NOT_ENOUGH_PARTICIPANTS',
  NUMBERS_INCOMPLETE: 'NUMBERS_INCOMPLETE',
  AUCTION_INCOMPLETE: 'AUCTION_INCOMPLETE',

  // Lucky numbers
  NUMBER_TAKEN: 'NUMBER_TAKEN',
  ALREADY_SELECTED: 'ALREADY_SELECTED',

  // Bidding
  INVALID_AMOUNT: 'INVALID_AMOUNT',
  BID_AMOUNT_MISMATCH: 'BID_AMOUNT_MISMATCH',
  ALREADY_HIGHEST_BIDDER: 'ALREADY_HIGHEST_BIDDER',
  NO_ACTIVE_LOT: 'NO_ACTIVE_LOT',
  LOT_HAS_BIDS: 'LOT_HAS_BIDS',
  INSUFFICIENT_PURSE: 'INSUFFICIENT_PURSE',
  RESERVE_VIOLATION: 'RESERVE_VIOLATION',
  SQUAD_FULL: 'SQUAD_FULL',
  OVERSEAS_LIMIT: 'OVERSEAS_LIMIT',
  /** The lot's timer has run out (or the lot is already sold/unsold), so no more bids are taken. */
  BIDDING_CLOSED: 'BIDDING_CLOSED',
  /** The action names a player that is no longer the current lot (a click made before the screen updated). */
  STALE_ACTION: 'STALE_ACTION',

  // Abuse protection
  RATE_LIMITED: 'RATE_LIMITED',
  /** The host has put the auction on hold: no bids or passes until it resumes. */
  AUCTION_ON_HOLD: 'AUCTION_ON_HOLD',

  // Team management
  NOT_YOUR_FRANCHISE: 'NOT_YOUR_FRANCHISE',
  INVALID_PLAYING_XI: 'INVALID_PLAYING_XI',

  /** The message is valid but its feature belongs to a later build stage. */
  NOT_AVAILABLE: 'NOT_AVAILABLE',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export interface AuctionErrorInfo {
  code: ErrorCode;
  message: string;
}

/** Thrown only for programming errors / corrupt data. Expected rule failures are returned as a Result instead. */
export class AuctionError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'AuctionError';
    this.code = code;
  }
  toInfo(): AuctionErrorInfo {
    return { code: this.code, message: this.message };
  }
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: AuctionErrorInfo };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(code: ErrorCode, message: string): Result<T> => ({ ok: false, error: { code, message } });
