import { useState } from 'react';
import type { Player } from '../types';
import { initials } from '../lib/format';
import { photoFor } from '../lib/photos';

const GRADS: Record<Player['specialism'], string> = {
  BATTER: 'from-sky-500 to-blue-600',
  'ALL-ROUNDER': 'from-violet-500 to-indigo-600',
  WICKETKEEPER: 'from-teal-500 to-emerald-600',
  BOWLER: 'from-amber-500 to-orange-600',
};

/** Verified photo if one exists in the manifest; otherwise a clean initials placeholder. Never a guessed image. */
export default function PlayerAvatar({ player, className = 'h-24 w-24', rounded = 'rounded-xl', textSize = 'text-3xl' }: {
  player: Player; className?: string; rounded?: string; textSize?: string;
}) {
  const src = photoFor(player.id);
  const [failed, setFailed] = useState(false);
  if (src && !failed) {
    return (
      <div className={`relative overflow-hidden bg-slate-100 ring-1 ring-slate-200 ${rounded} ${className}`}>
        <img src={src} alt={player.fullName} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover object-top" />
      </div>
    );
  }
  return (
    <div className={`relative grid place-items-center overflow-hidden bg-gradient-to-br ${GRADS[player.specialism]} ${rounded} ${className}`} role="img" aria-label={`${player.fullName} (no verified photo)`}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full opacity-15" aria-hidden preserveAspectRatio="xMidYMax meet">
        <circle cx="50" cy="38" r="17" fill="#fff" />
        <path d="M18 100 C18 72 32 60 50 60 C68 60 82 72 82 100 Z" fill="#fff" />
      </svg>
      <span className={`relative font-display font-extrabold tracking-wider text-white drop-shadow ${textSize}`}>{initials(player)}</span>
    </div>
  );
}
