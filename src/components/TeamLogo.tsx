import { useState } from 'react';
import type { FranchiseCode } from '../types';
import { TEAMS } from '../lib/format';
import { photoUrl } from '../lib/photos';

/** Logos supplied by the site owner (public/images/teams). RR's logo is white-only, so it sits on the team colour. */
const NEEDS_BACKDROP = new Set<FranchiseCode>(['RR']);

export default function TeamLogo({ code, className = 'h-10 w-10' }: { code: FranchiseCode; className?: string }) {
  const [failed, setFailed] = useState(false);
  const t = TEAMS[code];
  if (failed) {
    return <span className={`grid shrink-0 place-items-center rounded-full text-[11px] font-extrabold ${className}`} style={{ background: t.color, color: t.text }}>{code}</span>;
  }
  const backdrop = NEEDS_BACKDROP.has(code);
  return (
    <span className={`flex shrink-0 items-center justify-center ${backdrop ? 'rounded-full' : ''} ${className}`} style={backdrop ? { background: t.color } : undefined}>
      {/* size the image relative to this box (not padding, which % resolves against the parent's width) */}
      <img src={photoUrl(`/images/teams/${code}.webp`)} alt={`${t.name} logo`} loading="lazy" decoding="async" onError={() => setFailed(true)}
        className={`block min-w-0 object-contain ${backdrop ? 'h-[76%] w-[76%]' : 'h-full w-full'}`} />
    </span>
  );
}
