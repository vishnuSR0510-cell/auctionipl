export type Specialism = 'BATTER' | 'ALL-ROUNDER' | 'WICKETKEEPER' | 'BOWLER';
export type PlayerStatus = 'Capped' | 'Uncapped' | 'Associate';
export type BowlingCategory =
  | 'Right-arm Fast' | 'Left-arm Fast' | 'Fast Medium' | 'Medium Fast'
  | 'Leg Spin' | 'Off Spin' | 'Left-arm Orthodox' | 'Left-arm Unorthodox';

/** One row of the PDF. `null` = the PDF cell was blank (unavailable), never zero. */
export interface Player {
  id: string;
  sr: number;
  setNo: number;
  setCode: string;
  firstName: string;
  surname: string;
  fullName: string;
  country: string;
  stateAssociation: string | null;
  dob: string; // DD/MM/YYYY as printed
  dobISO: string;
  age: number; // as printed in the PDF
  specialism: Specialism;
  battingStyle: 'RHB' | 'LHB';
  bowlingStyle: string | null; // exact PDF text
  bowlingCategory: BowlingCategory | null; // derived from bowlingStyle
  bowlingType: 'Pace' | 'Spin' | null; // derived from bowlingStyle
  testCaps: number | null;
  odiCaps: number | null;
  t20iCaps: number | null;
  iplAppearances: number | null;
  ipl2026Team: string | null;
  ipl2026Matches: number | null;
  status: PlayerStatus;
  basePriceLakh: number;
  pdfPage: number;
}

/* ---------- 2027 retentions & franchises (kept separate from the 282 auction-listed players) ---------- */

export type FranchiseCode = 'CSK' | 'DC' | 'GT' | 'KKR' | 'LSG' | 'MI' | 'PBKS' | 'RR' | 'RCB' | 'SRH';
export type SourceKey = 'retentionPdf' | 'retentionArticle' | 'auctionOverview' | 'auctionListArticle' | 'auctionListPdf';

export interface DataSource {
  label: string;
  url: string;
  publishedOn: string | null; // ISO date, null when the source shows none
  retrievedOn: string; // ISO date we read it
  note: string | null;
}

/** One row of the official Retained Player List PDF. Only what the PDF prints — no DOB, role or country. */
export interface RetainedPlayer {
  id: string; // e.g. "ret27-csk-ruturaj-gaikwad" — never collides with auction ids ("001-…")
  season: number;
  franchise: FranchiseCode;
  name: string; // exactly as printed
  isOverseas: boolean; // "*" in the PDF
  isTraded: boolean; // "(T)" in the PDF; the previous franchise is not printed
  salaryLakh: number; // player salary, INR lakh
  retentionStatus: 'Retained';
  pdfOrder: number; // position within the franchise column
  source: SourceKey;
  rosterChangeId?: string; // set only on a player moved by a post-retention trade (see RosterChange)
}

/** A squad change after the retention list: data-source/roster-changes-2027.json. Money is INR lakh. */
interface RosterChangeBase {
  id: string;
  title: string;
  effectiveOn: string | null;
  recordedOn: string;
  evidence: string;
  note: string;
}
export interface RetirementChange extends RosterChangeBase {
  type: 'retirement';
  playerId: string;
  name: string;
  franchise: FranchiseCode;
  salaryLakh: number;
}
export interface TradeChange extends RosterChangeBase {
  type: 'trade';
  moves: { playerId: string; name: string; from: FranchiseCode; to: FranchiseCode; oldSalaryLakh: number; newSalaryLakh: number }[];
}
export type RosterChange = RetirementChange | TradeChange;

/** The footer printed under each franchise column of the retention PDF (INR lakh). */
export interface RetentionPdfFooter {
  retainedPlayers: number;
  overseasPlayers: number;
  totalMoneySpentLakh: number; // PDF meaning: player salaries only
  retentionDeductionLakh: number;
  salaryCapAvailableLakh: number;
}

export interface FranchiseRecord {
  code: FranchiseCode;
  name: string;
  /** Per-team table of the retention announcement, as published (crore → lakh). */
  retentionAnnouncement: {
    retainedPlayers: number;
    overseasPlayers: number;
    totalMoneySpentLakh: number; // article meaning: player salaries + retention deduction
    salaryCapAvailableLakh: number;
    availableSlots: number;
    availableOverseasSlots: number;
  };
  /** Team card on iplt20.com/auction/2027, as published. */
  auctionOverview: { purseLakh: number; players: number; overseasPlayers: number };
  /** The purse this project displays as current. */
  activePurse: { purseLakh: number; source: SourceKey };
}

export interface DataDiscrepancy {
  id: string;
  franchise: FranchiseCode;
  title: string;
  activeValueLakh: number;
  activeSource: SourceKey;
  conflictingValueLakh: number;
  conflictingSources: SourceKey[];
  status: string;
  decidedOn: string;
  resolution: string;
  note: string;
}

export interface DataDefinition { id: string; title: string; note: string }

export interface ManualReviewItem {
  id: string;
  retainedPlayerId: string;
  auctionPlayerId: string;
  decision: 'kept-separate' | 'same-person';
  decidedOn: string;
  reason: string;
}

export interface PhotoRecord {
  verified: boolean;
  file?: string;
  reason?: string | null;
  wikipedia?: string;
  wikidata?: string;
  identity?: string;
  commonsFile?: string;
  sourcePage?: string;
  license?: string;
  author?: string;
  transparent?: boolean;
  /** 'owner-supplied' = image provided by the site owner (not Wikimedia Commons); absent = Wikimedia Commons via the fetch scripts. */
  source?: 'owner-supplied';
}

/** Photo record for a retained player (src/data/retainedPhotos.json, written by scripts/fetch-retained-photos.py). */
export interface RetainedPhotoRecord extends PhotoRecord {
  name: string;
  franchise: FranchiseCode;
  identityFranchise?: 'same' | 'other-ipl';
  reusedFromAuctionPhoto?: boolean;
}
