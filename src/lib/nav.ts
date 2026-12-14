import { Gavel, Home, Users, Swords, Shuffle, Hand, Zap, RotateCw, Award, CircleDashed, Globe, Star, Layers, IndianRupee, BarChart3, GitCompareArrows, Heart, ClipboardCheck, Target, Shield, UserCheck, Trophy } from 'lucide-react';
import type { Player } from '../types';
import { players } from '../data/players';
import { retainedPlayers } from '../data/retentions';
import { franchises } from '../data/franchises';

export interface Category { path: string; title: string; subtitle: string; icon: typeof Home; filter: (p: Player) => boolean }

/** Player-list pages. Role pages use the PDF "Specialism" field; pace/spin use the PDF bowling style. */
export const CATEGORIES: Category[] = [
  { path: '/players', title: 'All Players', subtitle: 'Every registered player in the 3 December auction list', icon: Users, filter: () => true },
  { path: '/batters', title: 'Batters', subtitle: 'Specialism: BATTER', icon: Swords, filter: (p) => p.specialism === 'BATTER' },
  { path: '/all-rounders', title: 'All-Rounders', subtitle: 'Specialism: ALL-ROUNDER', icon: Shuffle, filter: (p) => p.specialism === 'ALL-ROUNDER' },
  { path: '/wicketkeepers', title: 'Wicketkeepers', subtitle: 'Specialism: WICKETKEEPER', icon: Hand, filter: (p) => p.specialism === 'WICKETKEEPER' },
  { path: '/bowlers', title: 'All Bowlers', subtitle: 'Specialism: BOWLER — use the pace / spin filters', icon: Target, filter: (p) => p.specialism === 'BOWLER' },
  { path: '/fast-bowlers', title: 'Fast Bowlers', subtitle: 'Specialism BOWLER with a pace bowling style', icon: Zap, filter: (p) => p.specialism === 'BOWLER' && p.bowlingType === 'Pace' },
  { path: '/spin-bowlers', title: 'Spin Bowlers', subtitle: 'Specialism BOWLER with a spin bowling style', icon: RotateCw, filter: (p) => p.specialism === 'BOWLER' && p.bowlingType === 'Spin' },
  { path: '/capped', title: 'Capped Players', subtitle: 'C/U/A column: Capped', icon: Award, filter: (p) => p.status === 'Capped' },
  { path: '/uncapped', title: 'Uncapped Players', subtitle: 'C/U/A column: Uncapped', icon: CircleDashed, filter: (p) => p.status === 'Uncapped' },
  { path: '/associate', title: 'Associate Players', subtitle: 'C/U/A column: Associate', icon: Globe, filter: (p) => p.status === 'Associate' },
];

export const countFor = (c: Category) => players.filter(c.filter).length;

export interface NavItem { path: string; label: string; icon: typeof Home; count?: number }
export const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  { title: 'Overview', items: [{ path: '/', label: 'Dashboard', icon: Home }, { path: '/analytics', label: 'Cricket Analytics', icon: BarChart3 }] },
  { title: 'Play', items: [{ path: '/multiplayer', label: 'Multiplayer Mini Auction', icon: Gavel }] },
  { title: 'Players', items: CATEGORIES.map((c) => ({ path: c.path, label: c.title, icon: c.icon, count: countFor(c) })) },
  { title: 'Auction', items: [
    { path: '/featured', label: 'Marquee / Featured', icon: Star },
    { path: '/sets', label: 'Auction Sets', icon: Layers },
    { path: '/prices', label: 'Base Price Analysis', icon: IndianRupee },
  ] },
  { title: 'Retentions 2027', items: [
    { path: '/franchises', label: 'Franchises & Purses', icon: Shield, count: franchises.length },
    { path: '/retained', label: 'Retained Players', icon: UserCheck, count: retainedPlayers.length },
  ] },
  { title: 'My Tools', items: [
    { path: '/dream-xi', label: 'Dream Playing XI', icon: Trophy },
    { path: '/compare', label: 'Player Comparison', icon: GitCompareArrows },
    { path: '/shortlist', label: 'My Shortlist', icon: Heart },
    { path: '/data-report', label: 'Data Validation', icon: ClipboardCheck },
  ] },
];
