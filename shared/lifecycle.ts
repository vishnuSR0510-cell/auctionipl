// Room lifecycle. The room moves strictly forward through these stages; there is no way back.
//
//   waiting ──(original host, 10 seated)──▶ selecting ──(system, 10 numbers picked)──▶ allocated
//   allocated ──(current host)──▶ auction ──(system, every player resolved)──▶ completed

import { ErrorCode, fail, ok, type Result } from './errors';
import { PARTICIPANTS_PER_ROOM } from './rules';

export const ROOM_STAGES = ['waiting', 'selecting', 'allocated', 'auction', 'completed'] as const;
export type RoomStage = (typeof ROOM_STAGES)[number];

export const isRoomStage = (s: unknown): s is RoomStage => typeof s === 'string' && (ROOM_STAGES as readonly string[]).includes(s);

/**
 * Who is asking for the transition.
 * - original-host: the participant who created the room (whether or not they are currently connected).
 * - temporary-host: a participant holding host control while the original host is disconnected.
 * - participant: anyone else.
 * - system: the Durable Object itself (timers, automatic progression).
 */
export type Actor = 'original-host' | 'temporary-host' | 'participant' | 'system';

export interface TransitionContext {
  actor: Actor;
  participantCount: number;
  numbersSelected: number;
  /** True once every player in the catalogue is sold or unsold. */
  allPlayersResolved: boolean;
}

const NEXT: Record<RoomStage, RoomStage | null> = {
  waiting: 'selecting',
  selecting: 'allocated',
  allocated: 'auction',
  auction: 'completed',
  completed: null,
};

/** Stages that still accept a new participant. */
export const isJoinable = (stage: RoomStage) => stage === 'waiting';

export function validateTransition(from: RoomStage, to: RoomStage, ctx: TransitionContext): Result<RoomStage> {
  if (!isRoomStage(from) || !isRoomStage(to)) return fail(ErrorCode.INVALID_TRANSITION, `Unknown stage ${String(from)} → ${String(to)}`);
  if (NEXT[from] !== to) return fail(ErrorCode.INVALID_TRANSITION, `A room cannot move from "${from}" to "${to}"`);

  switch (to) {
    case 'selecting':
      if (ctx.actor !== 'original-host') return fail(ErrorCode.NOT_ORIGINAL_HOST, 'Only the room creator can start number selection');
      if (ctx.participantCount !== PARTICIPANTS_PER_ROOM) {
        return fail(ErrorCode.NOT_ENOUGH_PARTICIPANTS, `Need exactly ${PARTICIPANTS_PER_ROOM} participants, have ${ctx.participantCount}`);
      }
      return ok(to);
    case 'allocated':
      if (ctx.actor !== 'system') return fail(ErrorCode.INVALID_TRANSITION, 'Franchises are allocated automatically');
      if (ctx.numbersSelected !== PARTICIPANTS_PER_ROOM) {
        return fail(ErrorCode.NUMBERS_INCOMPLETE, `${ctx.numbersSelected} of ${PARTICIPANTS_PER_ROOM} numbers selected`);
      }
      return ok(to);
    case 'auction':
      if (ctx.actor !== 'original-host' && ctx.actor !== 'temporary-host') return fail(ErrorCode.NOT_HOST, 'Only the host can start the auction');
      return ok(to);
    case 'completed':
      if (ctx.actor !== 'system') return fail(ErrorCode.INVALID_TRANSITION, 'The auction completes automatically');
      if (!ctx.allPlayersResolved) return fail(ErrorCode.AUCTION_INCOMPLETE, 'Players are still left to auction');
      return ok(to);
    case 'waiting':
      return fail(ErrorCode.INVALID_TRANSITION, 'A room cannot return to the waiting stage');
  }
}
