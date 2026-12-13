import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { X, Heart, GitCompareArrows, FileText, Globe2, ExternalLink, Maximize2 } from 'lucide-react';
import type { Player } from '../types';
import { players } from '../data/players';
import PlayerAvatar from './PlayerAvatar';
import Flag from './Flag';
import { StatusBadge, SetBadge, TeamBadge, FeaturedBadge } from './Badges';
import { battingLabel, bowlingLabel, priceCrore, priceLabel, roleLabel, STATE_ASSOC, TEAMS, ROLE_LABEL } from '../lib/format';
import { setByCode } from '../lib/sets';
import { featuredTier } from '../lib/marquee';
import { photoRecords } from '../lib/photos';
import { useStore } from '../lib/store';

function Field({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-0.5 text-[14.5px] font-semibold text-slate-900">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-slate-500">{hint}</div>}
    </div>
  );
}
const Blank = () => <span className="font-normal text-slate-500" title="Blank in the PDF — data unavailable">— <span className="text-[11px]">(blank in PDF)</span></span>;
const val = (v: number | string | null) => (v === null ? <Blank /> : v);

function Section({ title, icon, children, source = 'pdf' }: { title: string; icon?: ReactNode; children: ReactNode; source?: 'pdf' | 'research' | 'derived' }) {
  const tag = source === 'pdf' ? { t: 'Source: auction PDF', c: 'text-blue-600 bg-blue-50 ring-blue-200' }
    : source === 'derived' ? { t: 'Derived from PDF', c: 'text-violet-700 bg-violet-50 ring-violet-200' }
    : { t: 'Independent research', c: 'text-amber-700 bg-amber-50 ring-amber-200' };
  return (
    <section className="mt-5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-display text-[15px] font-bold text-slate-900">{icon}{title}</h3>
        <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${tag.c}`}>{tag.t}</span>
      </div>
      {children}
    </section>
  );
}

export function PlayerProfileBody({ player: p, asPage = false }: { player: Player; asPage?: boolean }) {
  const { shortlist, toggleShortlist, compare, toggleCompare, closeProfile } = useStore();
  const set = setByCode(p.setCode)!;
  const feat = featuredTier(p);
  const photo = photoRecords[p.id];
  const inList = shortlist.includes(p.id), inCmp = compare.includes(p.id);
  const HeadingTag = asPage ? 'h1' : 'h2';
  return (
    <div>
      <div className="flex flex-col gap-5 sm:flex-row">
        <PlayerAvatar player={p} className={asPage ? 'h-64 w-full sm:w-52' : 'h-56 w-full sm:h-52 sm:w-44'} textSize="text-6xl" rounded="rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {feat && <FeaturedBadge tier={feat.tier} />}<StatusBadge status={p.status} size="md" /><SetBadge code={p.setCode} />
            <span className="font-mono text-xs text-slate-500">PDF Sr. No. {p.sr} · page {p.pdfPage}</span>
          </div>
          <HeadingTag className="mt-2 font-display text-3xl font-extrabold leading-tight text-slate-900 sm:text-4xl">{p.fullName}</HeadingTag>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-slate-600"><Flag country={p.country} className="h-5 w-[30px]" /><span className="text-[15px]">{p.country}</span><span className="text-slate-400">|</span><span>{roleLabel(p)}</span><span className="text-slate-400">|</span><span>Age {p.age}</span></div>
          <div className="mt-4 flex flex-wrap items-end gap-6">
            <div>
              <div className="text-[11px] uppercase tracking-widest text-slate-500">Reserve (base) price</div>
              <div className="font-display text-4xl font-extrabold text-blue-700">{priceLabel(p.basePriceLakh, true)}</div>
              <div className="text-xs text-slate-500">{p.basePriceLakh} Lakh = {priceCrore(p.basePriceLakh)} · reserve price, not a sale price</div>
            </div>
            {p.ipl2026Team && <div><div className="text-[11px] uppercase tracking-widest text-slate-500">IPL 2026 team</div><div className="mt-1"><TeamBadge team={p.ipl2026Team} long /></div></div>}
          </div>
          <div className="mt-4 flex flex-wrap gap-2 no-print">
            <button type="button" onClick={() => toggleShortlist(p.id)} className={inList ? 'btn-primary bg-rose-600 hover:bg-rose-700' : 'btn-secondary'}><Heart className="h-4 w-4" fill={inList ? 'currentColor' : 'none'} />{inList ? 'Shortlisted' : 'Add to shortlist'}</button>
            <button type="button" onClick={() => toggleCompare(p.id)} className={inCmp ? 'btn-primary' : 'btn-secondary'}><GitCompareArrows className="h-4 w-4" />{inCmp ? 'In comparison' : 'Compare'}</button>
            {!asPage && <Link to={`/player/${p.id}`} onClick={closeProfile} className="btn-ghost"><Maximize2 className="h-4 w-4" /> Full page</Link>}
          </div>
        </div>
      </div>

      {feat && (
        <div className="mt-5 rounded-xl bg-amber-50 px-4 py-3 text-[13px] text-amber-800 ring-1 ring-amber-200">
          <b>Auction Hub featured selection</b> ({feat.tier === 1 ? 'Tier 1 · Headliner' : 'Tier 2 · Proven experience'}): {feat.reasons.join(' · ')}. Not an official IPL marquee designation — the PDF marks no marquee players.
        </div>
      )}

      <Section title="Player Information" icon={<FileText className="h-4 w-4 text-blue-600" />}>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
          <Field label="First name" value={p.firstName} />
          <Field label="Surname" value={p.surname} />
          <Field label="Country" value={<span className="inline-flex items-center gap-2"><Flag country={p.country} />{p.country}</span>} />
          <Field label="State association" value={p.stateAssociation ?? <Blank />} hint={p.stateAssociation ? STATE_ASSOC[p.stateAssociation] : undefined} />
          <Field label="Date of birth" value={p.dob} hint="DD/MM/YYYY" />
          <Field label="Age" value={p.age} hint="As printed in the PDF (matches age on 1 Apr 2027)" />
          <Field label="Specialism" value={ROLE_LABEL[p.specialism]} hint={`PDF: ${p.specialism}`} />
          <Field label="Batting style" value={battingLabel(p.battingStyle)} hint={p.battingStyle} />
          <Field label="Bowling style" value={p.bowlingStyle ? bowlingLabel(p.bowlingStyle) : <Blank />} hint={p.bowlingCategory ? `Category: ${p.bowlingCategory} (${p.bowlingType})` : undefined} />
        </div>
      </Section>

      <Section title="International Experience" icon={<Globe2 className="h-4 w-4 text-blue-600" />}>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Test caps" value={val(p.testCaps)} />
          <Field label="ODI caps" value={val(p.odiCaps)} />
          <Field label="T20I caps" value={val(p.t20iCaps)} />
        </div>
      </Section>

      <Section title="IPL Experience">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Field label="Total IPL appearances" value={val(p.iplAppearances)} hint="Career total, as listed in the PDF" />
          <Field label="IPL 2026 team" value={p.ipl2026Team ? `${p.ipl2026Team} — ${TEAMS[p.ipl2026Team]?.name ?? ''}` : <Blank />} />
          <Field label="IPL 2026 matches" value={val(p.ipl2026Matches)} hint="Matches in the 2026 season only" />
        </div>
        <p className="mt-2 text-[12px] text-slate-500">Previous IPL teams: not shown — they are not in the PDF and have not been independently verified for this build.</p>
      </Section>

      <Section title="Auction Information">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
          <Field label="Auction set code" value={<Link to={`/sets/${p.setCode}`} onClick={closeProfile} className="text-violet-700 underline decoration-violet-400/40 underline-offset-4 hover:text-slate-900">{p.setCode}</Link>} />
          <Field label="Set number" value={p.setNo} />
          <Field label="Set category" value={set.category} hint="Derived from the set code" />
          <Field label="Capped / Uncapped / Associate" value={p.status} />
          <Field label="Base price (Lakh)" value={`₹${p.basePriceLakh} Lakh`} />
          <Field label="Base price (Crore)" value={priceCrore(p.basePriceLakh)} />
        </div>
      </Section>

      <Section title="Photograph" source="research">
        {photo?.verified && photo.source === 'owner-supplied' ? (
          <p className="text-[13px] text-slate-600">Photo: {photo.identity}.{photo.wikipedia && <> <a className="inline-flex items-center gap-1 underline" href={photo.wikipedia} target="_blank" rel="noreferrer">Wikipedia <ExternalLink className="h-3 w-3" /></a></>}</p>
        ) : photo?.verified ? (
          <p className="text-[13px] text-slate-600">Photo: <a className="underline" href={photo.sourcePage} target="_blank" rel="noreferrer">{photo.commonsFile}</a> by {photo.author || 'unknown author'} ({photo.license}). Identity check: {photo.identity}. <a className="inline-flex items-center gap-1 underline" href={photo.wikipedia} target="_blank" rel="noreferrer">Wikipedia <ExternalLink className="h-3 w-3" /></a></p>
        ) : (
          <p className="text-[13px] text-slate-500">No verified photograph is bundled for this player, so an initials placeholder is shown instead of an unverified image.{photo?.reason ? ` (${photo.reason})` : ''}</p>
        )}
      </Section>
    </div>
  );
}

export default function PlayerProfileModal() {
  const { profileId, closeProfile } = useStore();
  const p = profileId ? players.find((x) => x.id === profileId) : undefined;
  useEffect(() => {
    if (!p) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && closeProfile();
    document.addEventListener('keydown', k);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = prev; };
  }, [p, closeProfile]);
  return (
    <AnimatePresence>
      {p && (
        <motion.div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/40 backdrop-blur-sm sm:items-center sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeProfile}>
          <motion.div role="dialog" aria-modal="true" aria-label={`${p.fullName} profile`}
            initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="relative max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-xl border border-slate-200 bg-white p-5 shadow-xl sm:rounded-xl sm:p-7">
            <button type="button" onClick={closeProfile} aria-label="Close profile" className="absolute right-4 top-4 z-10 grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-slate-900 hover:bg-slate-200"><X className="h-5 w-5" /></button>
            <PlayerProfileBody player={p} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
