// Auction rules. Pure functions, no I/O: the room Durable Object calls these to decide every bid.
// ALL MONEY IS AN INTEGER NUMBER OF LAKH (₹1 crore = 100 lakh). Never use floating-point rupees or crores.

import { AuctionError, ErrorCode, fail, ok, type Result } from './errors';

// ---------------------------------------------------------------- constants

export const PARTICIPANTS_PER_ROOM = 10;
export const FRANCHISE_COUNT = 10;
export const MAX_SQUAD = 25;
export const MIN_SQUAD = 18;
export const MAX_OVERSEAS = 8;
/** Lowest base price in the auction; used as the per-slot reserve for completing the minimum squad. */
export const MIN_BASE_PRICE_LAKH = 30;
/** Seconds on the clock when a lot opens and after every accepted bid. */
export const BID_TIMER_SECONDS = 20;
/** Seconds a sold/unsold result stays on screen before the next player comes up (the host can skip it). */
export const RESULT_PAUSE_SECONDS = 4;
/**
 * The clock stops while nobody in the room is connected. When someone reconnects, the lot continues with the
 * time that was left, but never less than this many seconds, so it cannot close the instant people return.
 */
export const RESUME_GRACE_SECONDS = 5;

/** The country value that counts as domestic. Every other country (associate nations included) is overseas. */
export const DOMESTIC_COUNTRY = 'India';
export const isOverseasCountry = (country: string): boolean => country.trim() !== DOMESTIC_COUNTRY;

// ---------------------------------------------------------------- money guards

export const isLakh = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

function assertLakh(n: number, what: string): void {
  if (!isLakh(n)) throw new AuctionError(ErrorCode.INVALID_AMOUNT, `${what} must be a non-negative whole number of lakh, got ${String(n)}`);
}

// ---------------------------------------------------------------- bid ladder

/**
 * Increment that applies on top of the current highest bid.
 *   ₹30 L  – below ₹1 Cr   (30–99)      → ₹5 L
 *   ₹1 Cr  – below ₹2 Cr   (100–199)    → ₹10 L
 *   ₹2 Cr  – ₹20 Cr incl.  (200–2000)   → ₹20 L
 *   above ₹20 Cr           (2001+)      → ₹25 L
 */
export function bidIncrementLakh(currentLakh: number): number {
  assertLakh(currentLakh, 'Current bid');
  if (currentLakh < MIN_BASE_PRICE_LAKH) {
    throw new AuctionError(ErrorCode.INVALID_AMOUNT, `Bids start at ₹${MIN_BASE_PRICE_LAKH} L, got ${currentLakh}`);
  }
  if (currentLakh < 100) return 5;
  if (currentLakh < 200) return 10;
  if (currentLakh <= 2000) return 20;
  return 25;
}

/** The only amount the next bid may be: the base price if nobody has bid, otherwise current + increment. */
export function nextBidLakh(currentHighestLakh: number | null, basePriceLakh: number): number {
  assertLakh(basePriceLakh, 'Base price');
  if (basePriceLakh < MIN_BASE_PRICE_LAKH) {
    throw new AuctionError(ErrorCode.INVALID_AMOUNT, `Base price below ₹${MIN_BASE_PRICE_LAKH} L: ${basePriceLakh}`);
  }
  if (currentHighestLakh === null) return basePriceLakh;
  assertLakh(currentHighestLakh, 'Current bid');
  if (currentHighestLakh < basePriceLakh) {
    throw new AuctionError(ErrorCode.INVALID_AMOUNT, `Current bid ${currentHighestLakh} is below the base price ${basePriceLakh}`);
  }
  return currentHighestLakh + bidIncrementLakh(currentHighestLakh);
}

// ---------------------------------------------------------------- team eligibility

/** What the rules need to know about a team. Retained players are already included in both counts. */
export interface TeamStanding {
  purseLakh: number;
  squadCount: number;
  overseasCount: number;
}

export const remainingSlots = (t: TeamStanding) => Math.max(0, MAX_SQUAD - t.squadCount);
export const remainingOverseasSlots = (t: TeamStanding) => Math.max(0, MAX_OVERSEAS - t.overseasCount);

/**
 * Money a team must keep back AFTER buying a player so it can still reach MIN_SQUAD,
 * at ₹30 L for every slot still missing once this player is counted.
 */
export function reserveAfterPurchaseLakh(squadCountBeforePurchase: number): number {
  const missing = MIN_SQUAD - (squadCountBeforePurchase + 1);
  return Math.max(0, missing) * MIN_BASE_PRICE_LAKH;
}

/** Highest amount this team may bid on one player (purse minus the minimum-squad reserve). Can be < 0 for a broken state. */
export function maxBidLakh(t: TeamStanding): number {
  return t.purseLakh - reserveAfterPurchaseLakh(t.squadCount);
}

export function checkSquadEligibility(t: TeamStanding): Result<true> {
  if (t.squadCount >= MAX_SQUAD) return fail(ErrorCode.SQUAD_FULL, `Squad already has ${t.squadCount} of ${MAX_SQUAD} players`);
  return ok(true);
}

export function checkOverseasEligibility(t: TeamStanding, playerIsOverseas: boolean): Result<true> {
  if (playerIsOverseas && t.overseasCount >= MAX_OVERSEAS) {
    return fail(ErrorCode.OVERSEAS_LIMIT, `Squad already has ${t.overseasCount} of ${MAX_OVERSEAS} overseas players`);
  }
  return ok(true);
}

export function checkPurseEligibility(t: TeamStanding, amountLakh: number): Result<true> {
  if (!isLakh(amountLakh)) return fail(ErrorCode.INVALID_AMOUNT, 'Bid must be a whole number of lakh');
  if (amountLakh > t.purseLakh) {
    return fail(ErrorCode.INSUFFICIENT_PURSE, `Bid ₹${amountLakh} L exceeds the remaining purse of ₹${t.purseLakh} L`);
  }
  const reserve = reserveAfterPurchaseLakh(t.squadCount);
  if (t.purseLakh - amountLakh < reserve) {
    return fail(ErrorCode.RESERVE_VIOLATION,
      `Bid ₹${amountLakh} L would leave ₹${t.purseLakh - amountLakh} L; ₹${reserve} L must stay in reserve to reach ${MIN_SQUAD} players`);
  }
  return ok(true);
}

/** Every team-side rule for buying one player at one price. Squad, then overseas, then money. */
export function checkTeamCanBuy(t: TeamStanding, playerIsOverseas: boolean, amountLakh: number): Result<true> {
  const squad = checkSquadEligibility(t);
  if (!squad.ok) return squad;
  const overseas = checkOverseasEligibility(t, playerIsOverseas);
  if (!overseas.ok) return overseas;
  return checkPurseEligibility(t, amountLakh);
}

// ---------------------------------------------------------------- one bid on the current lot

export interface LotState<TeamId extends string = string> {
  basePriceLakh: number;
  playerIsOverseas: boolean;
  highestBidLakh: number | null;
  highestBidder: TeamId | null;
}

/**
 * Full server-side validation of a bid. `offeredLakh` is the amount the client saw and clicked; it must equal
 * the server's next bid exactly, so a stale click after someone else bid is rejected instead of over-paying.
 */
export function validateBid<TeamId extends string>(
  lot: LotState<TeamId>,
  bidder: TeamId,
  team: TeamStanding,
  offeredLakh: number,
): Result<{ amountLakh: number }> {
  if (!isLakh(offeredLakh)) return fail(ErrorCode.INVALID_AMOUNT, 'Bid must be a whole number of lakh');
  if (lot.highestBidder !== null && lot.highestBidder === bidder) {
    return fail(ErrorCode.ALREADY_HIGHEST_BIDDER, 'You already hold the highest bid');
  }
  const expected = nextBidLakh(lot.highestBidLakh, lot.basePriceLakh);
  if (offeredLakh !== expected) {
    return fail(ErrorCode.BID_AMOUNT_MISMATCH, `The next bid is ₹${expected} L, not ₹${offeredLakh} L`);
  }
  const teamCheck = checkTeamCanBuy(team, lot.playerIsOverseas, expected);
  if (!teamCheck.ok) return teamCheck;
  return ok({ amountLakh: expected });
}

/** New standing after winning a player. Throws if the purchase would break an invariant (callers validate first). */
export function applyPurchase(t: TeamStanding, playerIsOverseas: boolean, amountLakh: number): TeamStanding {
  const check = checkTeamCanBuy(t, playerIsOverseas, amountLakh);
  if (!check.ok) throw new AuctionError(check.error.code, check.error.message);
  return {
    purseLakh: t.purseLakh - amountLakh,
    squadCount: t.squadCount + 1,
    overseasCount: t.overseasCount + (playerIsOverseas ? 1 : 0),
  };
}

/** Invariants every team must satisfy at all times (including the opening state). Returns the list of problems. */
export function standingProblems(t: TeamStanding): string[] {
  const p: string[] = [];
  if (!isLakh(t.purseLakh)) p.push(`purse ${t.purseLakh} is not a non-negative whole number of lakh`);
  if (!Number.isInteger(t.squadCount) || t.squadCount < 0) p.push(`squad count ${t.squadCount} is invalid`);
  if (!Number.isInteger(t.overseasCount) || t.overseasCount < 0) p.push(`overseas count ${t.overseasCount} is invalid`);
  if (t.squadCount > MAX_SQUAD) p.push(`squad ${t.squadCount} exceeds ${MAX_SQUAD}`);
  if (t.overseasCount > MAX_OVERSEAS) p.push(`overseas ${t.overseasCount} exceeds ${MAX_OVERSEAS}`);
  if (t.overseasCount > t.squadCount) p.push('more overseas players than players');
  const reserve = Math.max(0, MIN_SQUAD - t.squadCount) * MIN_BASE_PRICE_LAKH;
  if (t.purseLakh < reserve) p.push(`purse ₹${t.purseLakh} L cannot fund the ${MIN_SQUAD}-player minimum (needs ₹${reserve} L)`);
  return p;
}
