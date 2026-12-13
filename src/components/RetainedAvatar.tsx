import { useState } from 'react';
import type { RetainedPlayer } from '../types';
import { TEAMS } from '../lib/format';
import { photoUrl, retainedPhotoFor } from '../lib/photos';

function initials(name: string): string {
  const parts = name.replace(/\./g, ' ').split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Verified photo for a retained player if one exists in src/data/retainedPhotos.json;
 * otherwise a clean default avatar (silhouette + initials on the franchise colour). Never a guessed image.
 */
export default function RetainedAvatar({ player, className = 'h-9 w-9', rounded = 'rounded-xl', textSize = 'text-[11px]' }: {
  player: RetainedPlayer; className?: string; rounded?: string; textSize?: string;
}) {
  const photo = retainedPhotoFor(player.id);
  const [failed, setFailed] = useState(false);
  const color = TEAMS[player.franchise]?.color ?? '#334155';
  const ink = TEAMS[player.franchise]?.text ?? '#ffffff'; // franchise's own readable text colour
  if (photo?.file && !failed) {
    return (
      <div className={`relative shrink-0 overflow-hidden bg-slate-100 ring-1 ring-slate-200 ${rounded} ${className}`}
        title={photo.source === 'owner-supplied' ? 'Photo supplied by the site owner' : `Photo: ${photo.author || 'unknown author'} · ${photo.license || 'licence not recorded'} · Wikimedia Commons`}>
        <img src={photoUrl(photo.file)} alt={player.name} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover object-top" />
      </div>
    );
  }
  return (
    <div className={`relative grid shrink-0 place-items-center overflow-hidden ${rounded} ${className}`} role="img" aria-label={`${player.name} (no verified photo)`}
      style={{ background: `linear-gradient(135deg, ${color}, ${color}bf)` }}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full opacity-15" aria-hidden preserveAspectRatio="xMidYMax meet">
        <circle cx="50" cy="38" r="17" fill={ink} />
        <path d="M18 100 C18 72 32 60 50 60 C68 60 82 72 82 100 Z" fill={ink} />
      </svg>
      <span className={`relative font-display font-extrabold tracking-wider ${textSize}`} style={{ color: ink }}>{initials(player.name)}</span>
    </div>
  );
}
