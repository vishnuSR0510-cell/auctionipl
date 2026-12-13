import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileDown } from 'lucide-react';
import { toJpeg } from 'html-to-image';
import type { FranchiseCode } from '../../types';
import { SLOTS, TAG_LABEL, poolByKey, type Lineup, type LineupSlot, type PoolPlayer } from '../../lib/dreamXi';
import { TEAMS } from '../../lib/format';
import { photoFor, photoUrl, retainedPhotoFor } from '../../lib/photos';
import { jpegToPdf } from '../../lib/pdf';

/** Poster colours per franchise: background gradient, text, and the name-strip colours. */
const THEME: Record<FranchiseCode, { from: string; to: string; ink: string; strip: string; stripInk: string }> = {
  CSK: { from: '#FFD84D', to: '#F2A900', ink: '#13294B', strip: '#13294B', stripInk: '#FFD84D' },
  MI: { from: '#0B5CAD', to: '#03284F', ink: '#FFFFFF', strip: '#D1AB3E', stripInk: '#03284F' },
  RCB: { from: '#D11D26', to: '#2A090B', ink: '#FFFFFF', strip: '#C9A13B', stripInk: '#1A0607' },
  KKR: { from: '#4B2A7B', to: '#1E0F36', ink: '#F2C65C', strip: '#F2C65C', stripInk: '#1E0F36' },
  DC: { from: '#2257C0', to: '#0B1F4D', ink: '#FFFFFF', strip: '#E2272E', stripInk: '#FFFFFF' },
  SRH: { from: '#FF7A2E', to: '#B3360B', ink: '#FFFFFF', strip: '#111111', stripInk: '#FF8A3D' },
  RR: { from: '#EA1A85', to: '#254AA5', ink: '#FFFFFF', strip: '#FFFFFF', stripInk: '#C2116D' },
  PBKS: { from: '#ED1B24', to: '#8E0C14', ink: '#FFFFFF', strip: '#FFFFFF', stripInk: '#C1121B' },
  GT: { from: '#27304A', to: '#0B1020', ink: '#D4AF6A', strip: '#D4AF6A', stripInk: '#0B1020' },
  LSG: { from: '#2AB0E5', to: '#0B3A75', ink: '#FFFFFF', strip: '#F28B00', stripInk: '#FFFFFF' },
};

/** Poster size in CSS pixels: the A4 landscape ratio (842 × 595), so it fills the PDF page exactly. */
const W = 1684, H = 1190;

function photoOf(p: PoolPlayer): string | null {
  if (p.auction) return photoFor(p.auction.id);
  const r = p.retained ? retainedPhotoFor(p.retained.id) : null;
  return r?.file ? photoUrl(r.file) : null;
}

const initials = (name: string) => {
  const parts = name.replace(/\./g, ' ').split(/\s+/).filter(Boolean);
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

function Photo({ p, height, ink }: { p: PoolPlayer; height: number; ink: string }) {
  const src = photoOf(p);
  return (
    <div style={{ height, background: 'rgba(255,255,255,0.18)' }} className="relative w-full overflow-hidden">
      {src
        ? <img src={src} alt="" loading="eager" decoding="sync" className="h-full w-full object-cover object-top" />
        : (
          <div className="grid h-full w-full place-items-center">
            <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full opacity-20" preserveAspectRatio="xMidYMax meet" aria-hidden>
              <circle cx="50" cy="38" r="17" fill={ink} /><path d="M18 100 C18 72 32 60 50 60 C68 60 82 72 82 100 Z" fill={ink} />
            </svg>
            <span className="relative font-display text-[54px] font-extrabold" style={{ color: ink }}>{initials(p.name)}</span>
          </div>
        )}
    </div>
  );
}

function roleOf(slot: LineupSlot) {
  return slot.tag ? TAG_LABEL[slot.tag] : 'Role not set';
}

function PlayerTile({ index, slot, lineup, code }: { index: number; slot: LineupSlot | null; lineup: Lineup; code: FranchiseCode }) {
  const t = THEME[code];
  const p = slot ? poolByKey.get(slot.key) : undefined;
  if (!slot || !p) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[22px] border-[3px] border-dashed" style={{ width: 240, height: 392, borderColor: `${t.ink}66`, color: t.ink }}>
        <div className="font-display text-[44px] font-extrabold opacity-60">{index + 1}</div>
        <div className="mt-1 text-[17px] font-semibold opacity-60">{SLOTS[index].label}</div>
      </div>
    );
  }
  const leader = slot.key === lineup.captain ? 'C' : slot.key === lineup.viceCaptain ? 'VC' : null;
  return (
    <div className="relative overflow-hidden rounded-[22px] shadow-[0_12px_30px_rgba(0,0,0,0.28)]" style={{ width: 240, height: 392, background: 'rgba(255,255,255,0.12)', outline: `2px solid ${t.ink}33` }}>
      <Photo p={p} height={292} ink={t.ink} />
      <div className="absolute left-3 top-3 grid h-9 w-9 place-items-center rounded-full font-display text-[18px] font-extrabold" style={{ background: t.strip, color: t.stripInk }}>{index + 1}</div>
      {leader && <div className="absolute right-3 top-3 grid h-11 min-w-11 place-items-center rounded-full bg-white px-2 font-display text-[18px] font-black text-slate-900 shadow-md ring-2 ring-amber-400">{leader}</div>}
      <div className="flex h-[98px] flex-col items-center justify-center px-2 text-center" style={{ background: t.strip, color: t.stripInk }}>
        <div className="line-clamp-2 font-display text-[23px] font-extrabold leading-[1.08]">{p.name}{leader && ` (${leader})`}</div>
        <div className="mt-1 text-[15px] font-semibold opacity-85">{roleOf(slot)}{p.overseas ? ' · Overseas' : ''}</div>
      </div>
    </div>
  );
}

/** The landscape poster that becomes the PDF page. Rendered off-screen only while exporting. */
function XIPoster({ lineup, title }: { lineup: Lineup; title: string }) {
  const code = lineup.franchise;
  const t = THEME[code];
  const logo = photoUrl(`/images/teams/${code}.webp`);
  const impact = lineup.impact ? poolByKey.get(lineup.impact.key) : undefined;
  const tile = (i: number) => <PlayerTile key={i} index={i} slot={lineup.slots[i]} lineup={lineup} code={code} />;
  return (
    <div style={{ width: W, height: H, color: t.ink, background: `radial-gradient(ellipse at 30% 20%, ${t.from} 0%, ${t.to} 85%)` }} className="relative overflow-hidden font-sans">
      {/* decoration: diagonal light streaks and a faded logo watermark */}
      <div aria-hidden className="absolute inset-0" style={{ background: 'repeating-linear-gradient(115deg, rgba(255,255,255,0.07) 0 2px, transparent 2px 46px)' }} />
      <img src={logo} alt="" aria-hidden className="absolute -right-24 top-24 h-[760px] w-[760px] object-contain opacity-[0.08]" />

      <div className="relative flex h-full flex-col px-[60px] pb-8 pt-9">
        {/* header */}
        <div className="flex items-center gap-6">
          <img src={logo} alt="" className="h-[120px] w-[120px] object-contain drop-shadow-lg" />
          <div className="min-w-0 flex-1">
            <div className="text-[22px] font-bold uppercase tracking-[0.3em] opacity-80">IPL 2027 · My Dream XI</div>
            <div className="font-display text-[64px] font-black uppercase leading-none tracking-wide">{TEAMS[code].name}</div>
          </div>
          <div className="-skew-x-12 rounded-xl px-8 py-3 font-display text-[46px] font-black uppercase italic tracking-wider shadow-lg" style={{ background: t.strip, color: t.stripInk }}>
            <span className="inline-block skew-x-12">Playing XI</span>
          </div>
        </div>

        {/* XI: batting order 1–6 on top, 7–11 below */}
        <div className="mt-8 flex justify-center gap-6">{[0, 1, 2, 3, 4, 5].map(tile)}</div>
        <div className="mt-6 flex justify-center gap-6">{[6, 7, 8, 9, 10].map(tile)}</div>

        {/* footer: impact player + title */}
        <div className="mt-auto flex items-end justify-between gap-6">
          <div className="flex items-center gap-5 rounded-2xl px-5 py-3.5" style={{ background: 'rgba(0,0,0,0.22)' }}>
            <div className="h-[112px] w-[112px] overflow-hidden rounded-xl">
              {impact ? <Photo p={impact} height={112} ink={t.ink} /> : <div className="h-full w-full rounded-xl border-[3px] border-dashed" style={{ borderColor: `${t.ink}66` }} />}
            </div>
            <div>
              <div className="text-[16px] font-bold uppercase tracking-[0.25em] opacity-80">Impact Player</div>
              <div className="font-display text-[40px] font-extrabold leading-tight">{impact ? impact.name : 'Not selected'}</div>
              {impact && lineup.impact && <div className="text-[16px] font-semibold opacity-85">{roleOf(lineup.impact)}{impact.overseas ? ' · Overseas' : ''}</div>}
            </div>
          </div>
          <div className="text-right text-[15px] opacity-80">
            <div className="font-display text-[24px] font-extrabold opacity-100">{title}</div>
            <div>Fan-made line-up from the IPL 2027 Auction Hub · not an official team announcement</div>
          </div>
        </div>
      </div>
    </div>
  );
}

const fileSafe = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'playing-xi';

/** "Export PDF" button: works with any number of players picked; empty positions stay blank on the poster. */
export default function ExportXIPdf({ lineup, title }: { lineup: Lineup; title: string }) {
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (el: HTMLDivElement) => {
    try {
      await document.fonts?.ready;
      await Promise.all([...el.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined)));
      const scale = 1.5; // 2526 × 1785 px image: sharp on screen and in print
      const jpeg = await toJpeg(el, { width: W, height: H, pixelRatio: scale, quality: 0.93, backgroundColor: THEME[lineup.franchise].to });
      const blob = jpegToPdf(jpeg, Math.round(W * scale), Math.round(H * scale));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `${fileSafe(title)}-${lineup.franchise.toLowerCase()}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch {
      setError('Could not create the PDF. Please try again.');
    } finally {
      setBusy(false); started.current = false;
    }
  };

  return (
    <>
      <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setError(null); setBusy(true); }}
        title="Download your Playing XI and Impact Player as a landscape PDF. Empty positions are left blank.">
        <FileDown className="h-4 w-4" />{busy ? 'Creating PDF…' : 'Export PDF'}
      </button>
      {error && <span role="alert" className="text-[12px] font-semibold text-rose-600">{error}</span>}
      {busy && createPortal(
        <div aria-hidden style={{ position: 'fixed', left: -100000, top: 0, pointerEvents: 'none' }}>
          <div ref={(el) => { if (el && !started.current) { started.current = true; void run(el); } }}>
            <XIPoster lineup={lineup} title={title} />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
