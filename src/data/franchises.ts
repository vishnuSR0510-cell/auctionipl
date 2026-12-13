// AUTO-GENERATED from data-source/franchises-2027.json by scripts/build_retention_data.py.
// Official figures copied from iplt20.com with source + retrieval date. Money is INR lakh.
// Do not hand-edit: edit the JSON and re-run the script (see README).
import type { DataDefinition, DataDiscrepancy, DataSource, FranchiseRecord, ManualReviewItem, SourceKey } from '../types';

export const franchiseSeason = 2027;

export const dataSources: Record<SourceKey, DataSource> = {
 "retentionPdf": {
  "label": "TATA IPL 2027 – Retained Player List (official PDF)",
  "url": "https://www.iplt20.com/cms/files/jot2qw8s50z1/1YiPT45UgZ1olwgjsAjlG4/923c2a85f32a8e6b054a4b553ed98fe0/TATA_IPL_2027_-_Retained_Player_List.pdf",
  "publishedOn": null,
  "retrievedOn": "2026-12-04",
  "note": "Linked from the retention announcement. Saved as data-source/TATA_IPL_2027_Retained_Player_List.pdf."
 },
 "retentionArticle": {
  "label": "TATA IPL 2027 Player Retentions announced (iplt20.com)",
  "url": "https://www.iplt20.com/news/article/tata-ipl-2027-player-retentions-announced",
  "publishedOn": "2026-11-18",
  "retrievedOn": "2026-12-04",
  "note": null
 },
 "auctionOverview": {
  "label": "IPL 2027 Auction overview (iplt20.com/auction/2027)",
  "url": "https://www.iplt20.com/auction/2027",
  "publishedOn": null,
  "retrievedOn": "2026-12-04",
  "note": "Live page; team purse cards read on the retrieval date. The page's player table did not finish loading at retrieval."
 },
 "auctionListArticle": {
  "label": "TATA IPL 2027 Player Auction List announced (iplt20.com)",
  "url": "https://www.iplt20.com/news/article/tata-ipl-2027-player-auction-list-announced",
  "publishedOn": "2026-12-03",
  "retrievedOn": "2026-12-04",
  "note": "States 66 available slots including 25 for overseas players."
 },
 "auctionListPdf": {
  "label": "TATA IPL 2027 Auction List – 3rd December (official PDF)",
  "url": "https://www.iplt20.com/cms/files/jot2qw8s50z1/1C2rzkzPKzoAooxX6DUxJ2/98f575a1549feb25c4834476e1cfd4cb/TATA_IPL_2027_Auction_List_3rd_December.pdf",
  "publishedOn": "2026-12-03",
  "retrievedOn": "2026-12-04",
  "note": "Byte-identical to data-source/TATA_IPL_2027_Auction_List_3rd_December.pdf (SHA-256 50dfb5ba…6e37fb8)."
 }
};

export const franchises: FranchiseRecord[] = [
 {
  "code": "CSK",
  "name": "Chennai Super Kings",
  "retentionAnnouncement": {
   "retainedPlayers": 19,
   "overseasPlayers": 6,
   "totalMoneySpentLakh": 10195,
   "salaryCapAvailableLakh": 2805,
   "availableSlots": 6,
   "availableOverseasSlots": 2
  },
  "auctionOverview": {
   "purseLakh": 2805,
   "players": 19,
   "overseasPlayers": 6
  },
  "activePurse": {
   "purseLakh": 2805,
   "source": "auctionOverview"
  }
 },
 {
  "code": "DC",
  "name": "Delhi Capitals",
  "retentionAnnouncement": {
   "retainedPlayers": 16,
   "overseasPlayers": 4,
   "totalMoneySpentLakh": 9050,
   "salaryCapAvailableLakh": 3950,
   "availableSlots": 9,
   "availableOverseasSlots": 4
  },
  "auctionOverview": {
   "purseLakh": 3950,
   "players": 16,
   "overseasPlayers": 4
  },
  "activePurse": {
   "purseLakh": 3950,
   "source": "auctionOverview"
  }
 },
 {
  "code": "GT",
  "name": "Gujarat Titans",
  "retentionAnnouncement": {
   "retainedPlayers": 22,
   "overseasPlayers": 6,
   "totalMoneySpentLakh": 12125,
   "salaryCapAvailableLakh": 875,
   "availableSlots": 3,
   "availableOverseasSlots": 2
  },
  "auctionOverview": {
   "purseLakh": 875,
   "players": 22,
   "overseasPlayers": 6
  },
  "activePurse": {
   "purseLakh": 875,
   "source": "auctionOverview"
  }
 },
 {
  "code": "KKR",
  "name": "Kolkata Knight Riders",
  "retentionAnnouncement": {
   "retainedPlayers": 17,
   "overseasPlayers": 5,
   "totalMoneySpentLakh": 8835,
   "salaryCapAvailableLakh": 4165,
   "availableSlots": 8,
   "availableOverseasSlots": 3
  },
  "auctionOverview": {
   "purseLakh": 4165,
   "players": 17,
   "overseasPlayers": 5
  },
  "activePurse": {
   "purseLakh": 4165,
   "source": "auctionOverview"
  }
 },
 {
  "code": "LSG",
  "name": "Lucknow Super Giants",
  "retentionAnnouncement": {
   "retainedPlayers": 18,
   "overseasPlayers": 5,
   "totalMoneySpentLakh": 8255,
   "salaryCapAvailableLakh": 4745,
   "availableSlots": 7,
   "availableOverseasSlots": 3
  },
  "auctionOverview": {
   "purseLakh": 4745,
   "players": 18,
   "overseasPlayers": 5
  },
  "activePurse": {
   "purseLakh": 4745,
   "source": "auctionOverview"
  }
 },
 {
  "code": "MI",
  "name": "Mumbai Indians",
  "retentionAnnouncement": {
   "retainedPlayers": 16,
   "overseasPlayers": 6,
   "totalMoneySpentLakh": 9740,
   "salaryCapAvailableLakh": 3260,
   "availableSlots": 9,
   "availableOverseasSlots": 2
  },
  "auctionOverview": {
   "purseLakh": 3025,
   "players": 16,
   "overseasPlayers": 6
  },
  "activePurse": {
   "purseLakh": 3025,
   "source": "auctionOverview"
  }
 },
 {
  "code": "PBKS",
  "name": "Punjab Kings",
  "retentionAnnouncement": {
   "retainedPlayers": 19,
   "overseasPlayers": 6,
   "totalMoneySpentLakh": 11140,
   "salaryCapAvailableLakh": 1860,
   "availableSlots": 6,
   "availableOverseasSlots": 2
  },
  "auctionOverview": {
   "purseLakh": 1860,
   "players": 19,
   "overseasPlayers": 6
  },
  "activePurse": {
   "purseLakh": 1860,
   "source": "auctionOverview"
  }
 },
 {
  "code": "RR",
  "name": "Rajasthan Royals",
  "retentionAnnouncement": {
   "retainedPlayers": 19,
   "overseasPlayers": 5,
   "totalMoneySpentLakh": 10295,
   "salaryCapAvailableLakh": 2705,
   "availableSlots": 6,
   "availableOverseasSlots": 3
  },
  "auctionOverview": {
   "purseLakh": 2705,
   "players": 19,
   "overseasPlayers": 5
  },
  "activePurse": {
   "purseLakh": 2705,
   "source": "auctionOverview"
  }
 },
 {
  "code": "RCB",
  "name": "Royal Challengers Bengaluru",
  "retentionAnnouncement": {
   "retainedPlayers": 20,
   "overseasPlayers": 7,
   "totalMoneySpentLakh": 11585,
   "salaryCapAvailableLakh": 1415,
   "availableSlots": 5,
   "availableOverseasSlots": 1
  },
  "auctionOverview": {
   "purseLakh": 1415,
   "players": 20,
   "overseasPlayers": 7
  },
  "activePurse": {
   "purseLakh": 1415,
   "source": "auctionOverview"
  }
 },
 {
  "code": "SRH",
  "name": "Sunrisers Hyderabad",
  "retentionAnnouncement": {
   "retainedPlayers": 18,
   "overseasPlayers": 5,
   "totalMoneySpentLakh": 8985,
   "salaryCapAvailableLakh": 4015,
   "availableSlots": 7,
   "availableOverseasSlots": 3
  },
  "auctionOverview": {
   "purseLakh": 4015,
   "players": 18,
   "overseasPlayers": 5
  },
  "activePurse": {
   "purseLakh": 4015,
   "source": "auctionOverview"
  }
 }
];

export const dataDiscrepancies: DataDiscrepancy[] = [
 {
  "id": "mi-purse-2027",
  "franchise": "MI",
  "title": "Mumbai Indians remaining purse differs between official sources",
  "activeValueLakh": 3025,
  "activeSource": "auctionOverview",
  "conflictingValueLakh": 3260,
  "conflictingSources": [
   "retentionPdf",
   "retentionArticle"
  ],
  "status": "resolved-by-owner",
  "decidedOn": "2026-12-04",
  "resolution": "Project owner confirmed the auction overview page (₹30.25 Cr) as the active MI purse. The ₹32.60 Cr retention-list figure is kept here as a conflicting official figure.",
  "note": "MI's retained count (16) and overseas count (6) are identical in both sources. No official explanation for the ₹2.35 Cr difference was found. Because of it, the ten active purses total ₹2.35 Cr less than the retention announcement's combined purse; no other team is adjusted to compensate."
 }
];

export const dataDefinitions: DataDefinition[] = [
 {
  "id": "total-money-spent",
  "title": "\"Total money spent\" means different things in the PDF and the article",
  "note": "Retention PDF \"Total money spent\" = sum of player salaries only. Retention article \"Total Money Spent\" = player salaries + Retention Deduction. They differ for CSK (₹2 Cr), DC (₹5.5 Cr) and KKR (₹6 Cr). This project stores player salaries, retention deduction and remaining purse as separate fields. The PDF does not say what the deduction is for."
 }
];

export const manualReviews: ManualReviewItem[] = [
 {
  "id": "kuldeep-yadav-vs-kuldip-yadav",
  "retainedPlayerId": "ret27-lsg-kuldeep-yadav",
  "auctionPlayerId": "168-kuldip-yadav",
  "decision": "kept-separate",
  "decidedOn": "2026-12-04",
  "reason": "Different spellings. The auction-list player (#168, India, CAM, DOB 15/10/1996, left-arm medium-fast, ₹30 L reserve) does not match a ₹13.25 Cr traded retention. Kept as two separate records unless an authoritative source proves they are the same person."
 }
];
