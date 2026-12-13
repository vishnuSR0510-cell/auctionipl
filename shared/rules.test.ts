import { describe, expect, it } from 'vitest';
import { AuctionError, ErrorCode } from './errors';
import {
  applyPurchase, bidIncrementLakh, checkOverseasEligibility, checkPurseEligibility, checkSquadEligibility, checkTeamCanBuy,
  isOverseasCountry, maxBidLakh, MAX_OVERSEAS, MAX_SQUAD, MIN_SQUAD, nextBidLakh, reserveAfterPurchaseLakh, standingProblems,
  validateBid, type LotState, type TeamStanding,
} from './rules';
import { openingState } from './catalog';

const team = (purseLakh: number, squadCount: number, overseasCount = 0): TeamStanding => ({ purseLakh, squadCount, overseasCount });
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? 'OK' : r.error!.code);

// ======================================================================== bid increments
describe('bidIncrementLakh — every boundary', () => {
  it.each([
    [30, 5], [35, 5], [95, 5], [99, 5], // ₹30 L – below ₹1 Cr
    [100, 10], [110, 10], [190, 10], [199, 10], // ₹1 Cr – below ₹2 Cr
    [200, 20], [220, 20], [1980, 20], [2000, 20], // ₹2 Cr – ₹20 Cr inclusive
    [2001, 25], [2020, 25], [2045, 25], [5000, 25], // above ₹20 Cr
  ])('at ₹%i L the increment is ₹%i L', (current, inc) => {
    expect(bidIncrementLakh(current)).toBe(inc);
  });

  it('₹20 Cr exactly uses ₹20 L, not ₹25 L', () => {
    expect(bidIncrementLakh(2000)).toBe(20);
  });

  it.each([29, 0, -5, 30.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects invalid amount %s', (v) => {
    expect(() => bidIncrementLakh(v)).toThrow(AuctionError);
  });
});

describe('nextBidLakh — the ladder', () => {
  it('₹95 L → ₹1 Cr', () => expect(nextBidLakh(95, 30)).toBe(100));
  it('₹1 Cr → ₹1.10 Cr', () => expect(nextBidLakh(100, 30)).toBe(110));
  it('₹1.90 Cr → ₹2 Cr', () => expect(nextBidLakh(190, 30)).toBe(200));
  it('₹2 Cr → ₹2.20 Cr', () => expect(nextBidLakh(200, 30)).toBe(220));
  it('₹19.80 Cr → ₹20 Cr', () => expect(nextBidLakh(1980, 200)).toBe(2000));
  it('₹20 Cr → ₹20.20 Cr', () => expect(nextBidLakh(2000, 200)).toBe(2020));
  it('₹20.20 Cr → ₹20.45 Cr → ₹20.70 Cr (₹25 L steps above ₹20 Cr)', () => {
    expect(nextBidLakh(2020, 200)).toBe(2045);
    expect(nextBidLakh(2045, 200)).toBe(2070);
    expect(nextBidLakh(2070, 200)).toBe(2095);
  });

  it.each([30, 40, 50, 75, 100, 125, 150, 200])('first bid equals the base price (₹%i L)', (base) => {
    expect(nextBidLakh(null, base)).toBe(base);
  });

  it('off-ladder base prices continue with the increment for their band', () => {
    expect(nextBidLakh(75, 75)).toBe(80);
    expect(nextBidLakh(125, 125)).toBe(135);
    expect(nextBidLakh(40, 40)).toBe(45);
  });

  it('walking the whole ladder from ₹30 L to ₹30 Cr matches the published bands', () => {
    const seen: number[] = [];
    let bid: number | null = null;
    while (bid === null || bid < 3000) {
      const prev = bid;
      bid = nextBidLakh(bid, 30);
      if (prev !== null) {
        const step = bid - prev;
        const expected = prev < 100 ? 5 : prev < 200 ? 10 : prev <= 2000 ? 20 : 25;
        expect(step, `step from ${prev}`).toBe(expected);
      }
      expect(Number.isSafeInteger(bid)).toBe(true);
      seen.push(bid);
    }
    for (const landmark of [30, 95, 100, 190, 200, 1980, 2000, 2020, 2045]) expect(seen).toContain(landmark);
    expect(seen).not.toContain(2025); // ₹20 Cr + ₹25 L would be wrong
  });

  it('rejects a current bid below the base price and a base price below ₹30 L', () => {
    expect(() => nextBidLakh(50, 75)).toThrow(AuctionError);
    expect(() => nextBidLakh(null, 25)).toThrow(AuctionError);
  });
});

// ======================================================================== purse and reserve
describe('purse eligibility and minimum-squad reserve', () => {
  it('reserve is ₹30 L for each slot still missing after this purchase', () => {
    expect(reserveAfterPurchaseLakh(0)).toBe(17 * 30);
    expect(reserveAfterPurchaseLakh(16)).toBe(30);
    expect(reserveAfterPurchaseLakh(17)).toBe(0);
    expect(reserveAfterPurchaseLakh(18)).toBe(0);
    expect(reserveAfterPurchaseLakh(24)).toBe(0);
  });

  it('rejects a bid above the remaining purse', () => {
    expect(code(checkPurseEligibility(team(50, 20), 55))).toBe(ErrorCode.INSUFFICIENT_PURSE);
  });

  it('allows spending the whole purse once the minimum squad is secured, leaving exactly ₹0', () => {
    expect(code(checkPurseEligibility(team(500, 17), 500))).toBe('OK');
    expect(applyPurchase(team(500, 17), false, 500).purseLakh).toBe(0);
  });

  it('keeps ₹30 L back for each slot still needed to reach 18', () => {
    // 16 players → after buying, 17 → one more needed → keep ₹30 L.
    expect(maxBidLakh(team(1000, 16))).toBe(970);
    expect(code(checkPurseEligibility(team(1000, 16), 970))).toBe('OK');
    expect(code(checkPurseEligibility(team(1000, 16), 975))).toBe(ErrorCode.RESERVE_VIOLATION);
    // 10 players → after buying, 11 → seven more needed → keep ₹210 L.
    expect(maxBidLakh(team(1000, 10))).toBe(790);
    expect(code(checkPurseEligibility(team(1000, 10), 795))).toBe(ErrorCode.RESERVE_VIOLATION);
  });

  it('rejects non-integer or negative amounts', () => {
    expect(code(checkPurseEligibility(team(1000, 20), 50.5))).toBe(ErrorCode.INVALID_AMOUNT);
    expect(code(checkPurseEligibility(team(1000, 20), -5))).toBe(ErrorCode.INVALID_AMOUNT);
  });

  it('a long random sequence of approved purchases never makes a purse negative or breaks the reserve', () => {
    let seed = 12345;
    const rand = (n: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n);
    for (let run = 0; run < 200; run++) {
      let t = team(30 + rand(5000), rand(18), 0);
      t = { ...t, overseasCount: Math.min(rand(9), t.squadCount) };
      if (standingProblems(t).length) continue;
      for (let i = 0; i < 40; i++) {
        const overseas = rand(3) === 0;
        const amount = 30 + rand(60) * 5;
        if (checkTeamCanBuy(t, overseas, amount).ok) t = applyPurchase(t, overseas, amount);
        expect(standingProblems(t)).toEqual([]);
      }
    }
  });
});

// ======================================================================== squad and overseas limits
describe('squad maximum of 25 and overseas maximum of 8', () => {
  it('24 players may buy one more; 25 may not', () => {
    expect(code(checkSquadEligibility(team(1000, 24)))).toBe('OK');
    expect(code(checkSquadEligibility(team(1000, MAX_SQUAD)))).toBe(ErrorCode.SQUAD_FULL);
    expect(code(checkTeamCanBuy(team(1000, 25), false, 30))).toBe(ErrorCode.SQUAD_FULL);
  });

  it('7 overseas may buy an overseas player; 8 may not, but may still buy Indian players', () => {
    expect(code(checkOverseasEligibility(team(1000, 20, 7), true))).toBe('OK');
    expect(code(checkOverseasEligibility(team(1000, 20, MAX_OVERSEAS), true))).toBe(ErrorCode.OVERSEAS_LIMIT);
    expect(code(checkTeamCanBuy(team(1000, 20, 8), false, 30))).toBe('OK');
  });

  it('applyPurchase refuses to break a limit even if called without validation', () => {
    expect(() => applyPurchase(team(1000, 25), false, 30)).toThrow(AuctionError);
    expect(() => applyPurchase(team(1000, 20, 8), true, 30)).toThrow(AuctionError);
    expect(() => applyPurchase(team(20, 20), false, 30)).toThrow(AuctionError);
  });

  it('every country other than India is overseas, including associate nations', () => {
    expect(isOverseasCountry('India')).toBe(false);
    for (const c of ['Australia', 'England', 'USA', 'Zimbabwe', 'Netherlands', 'Afghanistan']) expect(isOverseasCountry(c)).toBe(true);
  });
});

describe('retained players count towards the limits', () => {
  it('RCB opens with 20 retained (7 overseas): one more overseas allowed, then the 8-limit applies', () => {
    let rcb: TeamStanding = openingState('RCB')!;
    expect(rcb.squadCount).toBe(20);
    expect(rcb.overseasCount).toBe(7);
    rcb = applyPurchase(rcb, true, 200);
    expect(rcb.overseasCount).toBe(MAX_OVERSEAS);
    expect(code(checkTeamCanBuy(rcb, true, 30))).toBe(ErrorCode.OVERSEAS_LIMIT);
    expect(code(checkTeamCanBuy(rcb, false, 30))).toBe('OK');
  });

  it('GT opens with 22 retained: exactly three more players, then the squad is full', () => {
    let gt: TeamStanding = openingState('GT')!;
    expect(gt.squadCount).toBe(22);
    for (let i = 0; i < 3; i++) gt = applyPurchase(gt, false, 30);
    expect(gt.squadCount).toBe(MAX_SQUAD);
    expect(code(checkTeamCanBuy(gt, false, 30))).toBe(ErrorCode.SQUAD_FULL);
  });

  it('DC opens with 16 retained, so its reserve covers one more slot after a purchase', () => {
    const dc = openingState('DC')!;
    expect(dc.squadCount).toBe(16);
    expect(maxBidLakh(dc)).toBe(dc.purseLakh - 30);
    expect(MIN_SQUAD - dc.squadCount).toBe(2);
  });
});

// ======================================================================== full bid validation
describe('validateBid (server-side)', () => {
  const lot = (over: Partial<LotState>): LotState => ({ basePriceLakh: 75, playerIsOverseas: false, highestBidLakh: null, highestBidder: null, ...over });

  it('the first bid must be exactly the base price', () => {
    expect(validateBid(lot({}), 'CSK', team(1000, 20), 75)).toEqual({ ok: true, value: { amountLakh: 75 } });
    expect(code(validateBid(lot({}), 'CSK', team(1000, 20), 80))).toBe(ErrorCode.BID_AMOUNT_MISMATCH);
    expect(code(validateBid(lot({}), 'CSK', team(1000, 20), 70))).toBe(ErrorCode.BID_AMOUNT_MISMATCH);
  });

  it('each later bid must be exactly current + increment (stale or skipped amounts are rejected)', () => {
    const l = lot({ highestBidLakh: 95, highestBidder: 'MI' });
    expect(validateBid(l, 'CSK', team(1000, 20), 100)).toEqual({ ok: true, value: { amountLakh: 100 } });
    expect(code(validateBid(l, 'CSK', team(1000, 20), 95))).toBe(ErrorCode.BID_AMOUNT_MISMATCH);
    expect(code(validateBid(l, 'CSK', team(1000, 20), 110))).toBe(ErrorCode.BID_AMOUNT_MISMATCH);
  });

  it('a team cannot raise its own highest bid', () => {
    expect(code(validateBid(lot({ highestBidLakh: 75, highestBidder: 'CSK' }), 'CSK', team(1000, 20), 80))).toBe(ErrorCode.ALREADY_HIGHEST_BIDDER);
  });

  it('applies the team rules to the bid amount', () => {
    expect(code(validateBid(lot({ highestBidLakh: 95, highestBidder: 'MI' }), 'CSK', team(90, 20), 100))).toBe(ErrorCode.INSUFFICIENT_PURSE);
    expect(code(validateBid(lot({ playerIsOverseas: true }), 'CSK', team(1000, 20, 8), 75))).toBe(ErrorCode.OVERSEAS_LIMIT);
    expect(code(validateBid(lot({}), 'CSK', team(1000, 25), 75))).toBe(ErrorCode.SQUAD_FULL);
    expect(code(validateBid(lot({}), 'CSK', team(100, 16), 75))).toBe(ErrorCode.RESERVE_VIOLATION);
  });

  it('rejects non-integer offers before anything else', () => {
    expect(code(validateBid(lot({}), 'CSK', team(1000, 20), 75.5))).toBe(ErrorCode.INVALID_AMOUNT);
  });
});
