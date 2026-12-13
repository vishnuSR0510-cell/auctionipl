import { describe, expect, it } from 'vitest';
import { ErrorCode } from './errors';
import { isJoinable, ROOM_STAGES, validateTransition, type Actor, type RoomStage, type TransitionContext } from './lifecycle';

const ready: TransitionContext = { actor: 'system', participantCount: 10, numbersSelected: 10, allPlayersResolved: true };
const ctx = (actor: Actor, over: Partial<TransitionContext> = {}): TransitionContext => ({ ...ready, actor, ...over });
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? 'OK' : r.error!.code);

describe('room lifecycle', () => {
  it('the happy path is accepted with the right actor at each step', () => {
    expect(code(validateTransition('waiting', 'selecting', ctx('original-host')))).toBe('OK');
    expect(code(validateTransition('selecting', 'allocated', ctx('system')))).toBe('OK');
    expect(code(validateTransition('allocated', 'auction', ctx('original-host')))).toBe('OK');
    expect(code(validateTransition('allocated', 'auction', ctx('temporary-host')))).toBe('OK');
    expect(code(validateTransition('auction', 'completed', ctx('system')))).toBe('OK');
  });

  const valid = new Set(['waiting>selecting', 'selecting>allocated', 'allocated>auction', 'auction>completed']);
  const invalidPairs: [RoomStage, RoomStage][] = ROOM_STAGES.flatMap((from) =>
    ROOM_STAGES.filter((to) => !valid.has(`${from}>${to}`)).map((to): [RoomStage, RoomStage] => [from, to]));

  it('covers all 21 invalid stage pairs', () => expect(invalidPairs).toHaveLength(21));

  it.each(invalidPairs)('rejects %s → %s for every actor', (from, to) => {
    for (const actor of ['original-host', 'temporary-host', 'participant', 'system'] as Actor[]) {
      expect(code(validateTransition(from, to, ctx(actor)))).toBe(ErrorCode.INVALID_TRANSITION);
    }
  });

  it('rejects unknown stage names', () => {
    expect(code(validateTransition('waiting', 'paused' as RoomStage, ctx('system')))).toBe(ErrorCode.INVALID_TRANSITION);
  });

  it('only the original host can start selection, and only with exactly 10 participants', () => {
    expect(code(validateTransition('waiting', 'selecting', ctx('temporary-host')))).toBe(ErrorCode.NOT_ORIGINAL_HOST);
    expect(code(validateTransition('waiting', 'selecting', ctx('participant')))).toBe(ErrorCode.NOT_ORIGINAL_HOST);
    expect(code(validateTransition('waiting', 'selecting', ctx('system')))).toBe(ErrorCode.NOT_ORIGINAL_HOST);
    expect(code(validateTransition('waiting', 'selecting', ctx('original-host', { participantCount: 9 })))).toBe(ErrorCode.NOT_ENOUGH_PARTICIPANTS);
    expect(code(validateTransition('waiting', 'selecting', ctx('original-host', { participantCount: 11 })))).toBe(ErrorCode.NOT_ENOUGH_PARTICIPANTS);
  });

  it('allocation happens only automatically and only after all ten numbers are chosen', () => {
    expect(code(validateTransition('selecting', 'allocated', ctx('original-host')))).toBe(ErrorCode.INVALID_TRANSITION);
    expect(code(validateTransition('selecting', 'allocated', ctx('system', { numbersSelected: 9 })))).toBe(ErrorCode.NUMBERS_INCOMPLETE);
  });

  it('a non-host participant cannot start the auction', () => {
    expect(code(validateTransition('allocated', 'auction', ctx('participant')))).toBe(ErrorCode.NOT_HOST);
  });

  it('completion is automatic and requires every player to be resolved', () => {
    expect(code(validateTransition('auction', 'completed', ctx('original-host')))).toBe(ErrorCode.INVALID_TRANSITION);
    expect(code(validateTransition('auction', 'completed', ctx('system', { allPlayersResolved: false })))).toBe(ErrorCode.AUCTION_INCOMPLETE);
  });

  it('only the waiting stage accepts new participants', () => {
    expect(ROOM_STAGES.filter(isJoinable)).toEqual(['waiting']);
  });
});
