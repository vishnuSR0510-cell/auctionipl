import type { DataDiscrepancy, DataSource, FranchiseRecord, RetainedPlayer, RosterChange } from '../types';
import { purseAdjustmentsLakh, retainedPlayers, retentionPdfFooters, rosterChanges } from '../data/retentions';
import { dataDiscrepancies, dataSources, franchises } from '../data/franchises';

/** Everything the UI shows for one franchise. Counts and salary totals are computed from the player rows. */
export interface FranchiseSummary {
  code: FranchiseRecord['code'];
  name: string;
  record: FranchiseRecord;
  players: RetainedPlayer[];
  retainedCount: number;
  overseasCount: number;
  tradedCount: number;
  playerSalaryLakh: number; // sum of individual player salaries
  retentionDeductionLakh: number; // separate line in the PDF footer, not part of any salary
  totalRetentionSpendLakh: number; // salaries + deduction (the article's "Total Money Spent")
  purseLakh: number; // active remaining purse, after roster changes
  officialPurseLakh: number; // purse as published, before roster changes
  purseAdjustmentLakh: number; // money back (+) or spent (−) through trades / retirements
  purseSource: DataSource;
  availableSlots: number;
  availableOverseasSlots: number;
  discrepancies: DataDiscrepancy[];
  rosterChanges: RosterChange[];
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export const franchiseSummaries: FranchiseSummary[] = franchises.map((f) => {
  const players = retainedPlayers.filter((p) => p.franchise === f.code);
  const playerSalaryLakh = sum(players.map((p) => p.salaryLakh));
  const retentionDeductionLakh = retentionPdfFooters[f.code].retentionDeductionLakh;
  return {
    code: f.code,
    name: f.name,
    record: f,
    players,
    retainedCount: players.length,
    overseasCount: players.filter((p) => p.isOverseas).length,
    tradedCount: players.filter((p) => p.isTraded).length,
    playerSalaryLakh,
    retentionDeductionLakh,
    totalRetentionSpendLakh: playerSalaryLakh + retentionDeductionLakh,
    purseLakh: f.activePurse.purseLakh + purseAdjustmentsLakh[f.code],
    officialPurseLakh: f.activePurse.purseLakh,
    purseAdjustmentLakh: purseAdjustmentsLakh[f.code],
    purseSource: dataSources[f.activePurse.source],
    // Squad limits: 25 players, 8 overseas. Matches the announcement until a roster change moves the counts.
    availableSlots: 25 - players.length,
    availableOverseasSlots: 8 - players.filter((p) => p.isOverseas).length,
    discrepancies: dataDiscrepancies.filter((d) => d.franchise === f.code),
    rosterChanges: rosterChanges.filter((c) => c.type === 'retirement' ? c.franchise === f.code : c.moves.some((m) => m.from === f.code || m.to === f.code)),
  };
});

export const franchiseByCode = (code: string) => franchiseSummaries.find((f) => f.code.toLowerCase() === code.toLowerCase());

/** League-wide totals, recalculated from the franchise summaries (never hardcoded). */
export const retentionTotals = (() => {
  const s = franchiseSummaries;
  const activePurseLakh = sum(s.map((f) => f.purseLakh));
  const announcedPurseLakh = sum(franchises.map((f) => f.retentionAnnouncement.salaryCapAvailableLakh));
  const rosterAdjustmentLakh = sum(s.map((f) => f.purseAdjustmentLakh));
  return {
    retained: sum(s.map((f) => f.retainedCount)),
    overseas: sum(s.map((f) => f.overseasCount)),
    traded: sum(s.map((f) => f.tradedCount)),
    playerSalaryLakh: sum(s.map((f) => f.playerSalaryLakh)),
    retentionDeductionLakh: sum(s.map((f) => f.retentionDeductionLakh)),
    totalRetentionSpendLakh: sum(s.map((f) => f.totalRetentionSpendLakh)),
    activePurseLakh,
    announcedPurseLakh,
    rosterAdjustmentLakh,
    // Gap between the announcement and the active purses, not counting roster changes (= documented discrepancies).
    purseGapLakh: announcedPurseLakh + rosterAdjustmentLakh - activePurseLakh,
    availableSlots: sum(s.map((f) => f.availableSlots)),
    availableOverseasSlots: sum(s.map((f) => f.availableOverseasSlots)),
  };
})();
