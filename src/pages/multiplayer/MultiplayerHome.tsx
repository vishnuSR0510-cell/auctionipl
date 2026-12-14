import { useState } from 'react';
import { Link } from 'react-router-dom';
import { DoorOpen, Gavel, LogIn, Plus, Trash2, Users } from 'lucide-react';
import { PARTICIPANTS_PER_ROOM } from '../../../shared/rules';
import { useMultiplayer } from './services';
import { Card } from './ui';

export default function MultiplayerHome() {
  const { sessions, confirm } = useMultiplayer();
  const [saved, setSaved] = useState(() => sessions.list());

  const forget = (roomId: string) => {
    if (!confirm(`Remove your saved seat for room ${roomId} from this device? You will not be able to return to that room.`)) return;
    sessions.forget(roomId);
    setSaved(sessions.list());
  };

  return (
    <div className="space-y-8">
      <header>
        <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.18em] text-blue-600">Multiplayer</div>
        <h1 className="flex items-center gap-3 font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          <Gavel className="h-8 w-8 text-blue-600" aria-hidden />IPL 2027 Mini Auction Hub
        </h1>
        <p className="mt-2 max-w-3xl text-[14.5px] text-slate-500">
          Run the IPL 2027 mini auction with {PARTICIPANTS_PER_ROOM} friends. One person creates a room and shares its ID;
          everyone joins with just a name — no sign-up. Once all {PARTICIPANTS_PER_ROOM} seats are filled, the host starts the auction.
        </p>
      </header>

      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-blue-50 text-blue-600"><Plus className="h-5 w-5" aria-hidden /></div>
          <h2 className="font-display text-xl font-bold text-slate-900">Create an auction room</h2>
          <p className="mt-1 text-[14px] text-slate-500">Name your auction, take seat 1 as host and invite the other {PARTICIPANTS_PER_ROOM - 1} participants.</p>
          <Link to="/multiplayer/create" className="btn-primary mt-5">Create Auction Room</Link>
        </Card>
        <Card>
          <div className="mb-3 grid h-11 w-11 place-items-center rounded-xl bg-sky-50 text-sky-600"><LogIn className="h-5 w-5" aria-hidden /></div>
          <h2 className="font-display text-xl font-bold text-slate-900">Join an auction room</h2>
          <p className="mt-1 text-[14px] text-slate-500">Enter the room ID the host shared with you and pick a name the others will recognise.</p>
          <Link to="/multiplayer/join" className="btn-secondary mt-5">Join Auction Room</Link>
        </Card>
      </div>

      {saved.length > 0 && (
        <Card>
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-slate-900"><Users className="h-5 w-5 text-blue-600" aria-hidden />Your rooms on this device</h2>
          <p className="mt-1 text-[13px] text-slate-500">This device keeps your seat, so you can return after closing the tab.</p>
          <ul className="mt-4 divide-y divide-slate-100">
            {saved.map((s) => (
              <li key={s.roomId} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="font-semibold text-slate-900">{s.auctionName || 'Auction room'}</div>
                  <div className="text-[13px] text-slate-500">Room <span className="font-mono font-semibold text-slate-700">{s.roomId}</span> · Seat {s.seat} as {s.participantName}</div>
                </div>
                <div className="flex gap-2">
                  <Link to={`/multiplayer/room/${s.roomId}`} className="btn-primary"><DoorOpen className="h-4 w-4" aria-hidden />Return to lobby</Link>
                  <button type="button" onClick={() => forget(s.roomId)} className="btn-ghost" aria-label={`Forget room ${s.roomId}`}><Trash2 className="h-4 w-4" aria-hidden />Forget</button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
